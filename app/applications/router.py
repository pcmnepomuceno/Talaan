"""Job Application routes. Every route is scoped to the caller (`created_by`)."""

from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Body, Depends, Query, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import (
    Date,
    Integer,
    case,
    cast,
    exists,
    func,
    literal,
    select,
    type_coerce,
)
from sqlalchemy.orm import Session as DBSession

from app.applications import job_url
from app.applications.dependencies import get_owned_application
from app.applications.models import ApplicationStatus, JobApplication
from app.applications.schemas import (
    INT4_MAX,
    ApplicationCreate,
    ApplicationPage,
    ApplicationRead,
    ApplicationUpdate,
    FollowUpItem,
    FollowUpPage,
    LookupBody,
    LookupMatch,
    LookupResult,
)
from app.auth.dependencies import get_current_user
from app.config import MANILA
from app.database import get_db
from app.interviews.models import Interview
from app.users.models import User

router = APIRouter(prefix="/applications", tags=["applications"])


def _now() -> datetime:
    """The follow-up list's clock (a function so tests can pin it)."""
    return datetime.now(timezone.utc)


def _bad(name: str, msg: str, where: str = "query") -> RequestValidationError:
    return RequestValidationError(
        [{"type": "value_error", "loc": (where, name), "msg": msg, "input": None}]
    )


def _pht_day(col):
    return cast(func.timezone("Asia/Manila", col), Date)


def _follow_up(db: DBSession, user: User, days: int):
    """Applied rows with no upcoming interview whose last activity (apply date or latest past
    interview, in PHT days) is at least `days` days before today (PHT, computed here)."""
    now = _now()
    today = now.astimezone(MANILA).date()
    applied_day = func.coalesce(
        JobApplication.date_applied, _pht_day(JobApplication.created_at)
    )
    interview_day = (
        select(_pht_day(func.max(Interview.scheduled_at)))
        .where(
            Interview.job_application_id == JobApplication.id,
            Interview.scheduled_at < now,
        )
        .correlate(JobApplication)
        .scalar_subquery()
    )
    last_day = func.greatest(applied_day, interview_day)  # GREATEST ignores NULL
    idle = type_coerce(literal(today, Date) - last_day, Integer)
    upcoming = exists().where(
        Interview.job_application_id == JobApplication.id, Interview.scheduled_at >= now
    )
    q = db.query(
        JobApplication,
        idle,
        case((interview_day >= applied_day, "interview"), else_="applied"),
    ).filter(
        JobApplication.created_by == user.id,
        JobApplication.status == ApplicationStatus.APPLIED,
        ~upcoming,
        idle >= days,
    )
    return q, last_day


class SortKey(str, Enum):
    DATE_APPLIED = "date_applied"
    UPDATED_AT = "updated_at"
    COMPANY = "company"
    STATUS = "status"


# The client picks a key from this table, never a column name. Status sorts in pipeline order (the
# order of the Python enum), not alphabetically and not by the Postgres enum's implicit order.
_SORT = {
    SortKey.DATE_APPLIED: JobApplication.date_applied,
    SortKey.UPDATED_AT: JobApplication.updated_at,
    SortKey.COMPANY: func.lower(JobApplication.company),
    SortKey.STATUS: case(
        {s: i for i, s in enumerate(ApplicationStatus)}, value=JobApplication.status
    ),
}


def _order_by(sort: SortKey, order: str) -> list:
    """Rows without a date are last in both directions; id makes the order total, so paging is stable."""

    def way(col):
        return col.asc() if order == "asc" else col.desc()

    # Many rows share a company or a status: newest applied first inside each.
    grouped = sort in (SortKey.COMPANY, SortKey.STATUS)
    ties = [JobApplication.date_applied.desc().nulls_last()] if grouped else []
    return [way(_SORT[sort]).nulls_last(), *ties, way(JobApplication.id)]


def _fill_date(row: JobApplication) -> None:
    """Non-saved rows always have a date; a client-sent date wins over this default."""
    if row.status != ApplicationStatus.SAVED and row.date_applied is None:
        row.date_applied = datetime.now(MANILA).date()


def _to_columns(data: dict) -> dict:
    if data.get("contact_website") is not None:
        data["contact_website"] = str(data["contact_website"])
    if "job_url" in data:
        data["job_url_key"] = job_url.key(data["job_url"]) if data["job_url"] else None
    return data


def create_row(db: DBSession, user_id: int, body: ApplicationCreate) -> JobApplication:
    """Shared with the suggestions accept path; adds and flushes, the caller commits."""
    row = JobApplication(**_to_columns(body.model_dump()), created_by=user_id)
    _fill_date(row)
    db.add(row)
    db.flush()
    return row


def apply_update(row: JobApplication, body: ApplicationUpdate) -> None:
    """Shared with the suggestions accept path; the caller commits."""
    for field, value in _to_columns(body.model_dump(exclude_unset=True)).items():
        setattr(row, field, value)
    _fill_date(row)


@router.post("", response_model=ApplicationRead, status_code=status.HTTP_201_CREATED)
def create_application(
    body: ApplicationCreate,
    user: User = Depends(get_current_user),
    db: DBSession = Depends(get_db),
):
    row = create_row(db, user.id, body)
    db.commit()
    db.refresh(row)
    return row


@router.get("", response_model=ApplicationPage | FollowUpPage)
def list_applications(
    follow_up: bool = False,
    days: int | None = Query(None, ge=1, le=90),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0, le=INT4_MAX),
    status: ApplicationStatus | None = None,
    sort: SortKey | None = None,
    order: Literal["asc", "desc"] | None = None,
    user: User = Depends(get_current_user),
    db: DBSession = Depends(get_db),
):
    if follow_up:
        if status is not None:
            raise _bad("status", "status cannot be combined with follow_up")
        for name, value in (("sort", sort), ("order", order)):
            if value is not None:
                raise _bad(name, f"{name} cannot be combined with follow_up")
        q, last_day = _follow_up(db, user, 7 if days is None else days)
        total = q.with_entities(func.count(JobApplication.id)).scalar()
        rows = (
            q.order_by(last_day.asc(), JobApplication.id.asc())
            .limit(limit)
            .offset(offset)
            .all()
        )
        items = [
            FollowUpItem(
                **ApplicationRead.model_validate(r).model_dump(),
                idle_days=i,
                last_activity=a,
            )
            for r, i, a in rows
        ]
        return FollowUpPage(items=items, total=total, limit=limit, offset=offset)
    if days is not None:
        raise _bad("days", "days needs follow_up=true")
    q = db.query(JobApplication).filter(JobApplication.created_by == user.id)
    if status is not None:
        q = q.filter(JobApplication.status == status)
    total = q.with_entities(func.count(JobApplication.id)).scalar()
    items = (
        q.order_by(*_order_by(sort or SortKey.DATE_APPLIED, order or "desc"))
        .limit(limit)
        .offset(offset)
        .all()
    )
    return ApplicationPage(items=items, total=total, limit=limit, offset=offset)


# Order relative to /{application_id} does not matter: no other route takes POST on this path,
# and a GET /lookup reaches GET /{application_id} and answers 422.
# POST, not GET: a posting URL in a query string would reach access logs and proxies.
@router.post("/lookup", response_model=LookupResult)
def lookup_application(
    payload: Annotated[Any, Body()],
    user: User = Depends(get_current_user),
    db: DBSession = Depends(get_db),
):
    """The caller's newest application saved from this posting (normalized match), or null."""
    # Validated by hand so no error ever carries `input` (it could be the URL).
    try:
        body = LookupBody.model_validate(payload)
    except ValidationError as e:
        errs = e.errors(include_url=False, include_input=False, include_context=False)
        raise RequestValidationError(
            [{**x, "loc": ("body", *x["loc"]), "input": None} for x in errs]
        ) from None
    try:
        cleaned = job_url.clean(body.url)
    except ValueError as e:
        raise _bad("url", str(e), "body") from None
    if cleaned is None:
        raise _bad(
            "url", "Enter a full address starting with http:// or https://", "body"
        )
    q = db.query(JobApplication).filter(
        JobApplication.created_by == user.id,
        JobApplication.job_url_key == job_url.key(cleaned),
    )
    if body.exclude_id is not None:
        q = q.filter(JobApplication.id != body.exclude_id)
    row = q.order_by(JobApplication.created_at.desc(), JobApplication.id.desc()).first()
    return LookupResult(
        match=LookupMatch(id=row.id, job_name=row.job_name, company=row.company)
        if row
        else None
    )


@router.get("/{application_id}", response_model=ApplicationRead)
def read_application(row: JobApplication = Depends(get_owned_application)):
    return row


@router.patch("/{application_id}", response_model=ApplicationRead)
def update_application(
    body: ApplicationUpdate,
    row: JobApplication = Depends(get_owned_application),
    db: DBSession = Depends(get_db),
):
    apply_update(row, body)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/{application_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_application(
    row: JobApplication = Depends(get_owned_application),
    db: DBSession = Depends(get_db),
):
    db.delete(row)
    db.commit()

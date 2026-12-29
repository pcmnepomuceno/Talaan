"""POST /suggestions: a script pushes extracted job events with a `suggestions:write` token. Each
item is validated on its own and answered in input order (created, duplicate, already_tracked,
inbox_full or rejected). Nothing in POST touches job_applications; only an accept does.

The inbox routes (list, count, accept, dismiss) are cookie only through get_current_user, which
never reads Authorization, so a token alone is a 401 there.

Concurrency: the request locks the caller's user row FOR NO KEY UPDATE before counting, so two
POSTs for one user serialize and the cap of MAX_PENDING holds. That lock does not conflict with the
KEY SHARE an FK check or an accept takes; account delete, password reset and token create take
FOR UPDATE on the same row and simply queue."""

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError
from sqlalchemy import and_, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication
from app.applications.router import apply_update, create_row
from app.applications.schemas import INT4_MAX, ApplicationCreate, ApplicationUpdate
from app.auth import rate_limit
from app.auth.api_tokens import suggestion_writer, unauthorized
from app.auth.dependencies import get_current_user
from app.database import get_db
from app.suggestions.matching import (
    exact_match,
    match_application,
    near_index,
    near_match,
    tracked_application,
)
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.suggestions.schemas import (
    AcceptBody,
    AcceptRead,
    NearApplication,
    SuggestionApplication,
    SuggestionCount,
    SuggestionIn,
    SuggestionList,
    SuggestionRead,
)
from app.users.models import User

router = APIRouter(tags=["suggestions"])

MAX_BODY = 256 * 1024  # 50 items at the maximum field lengths are about 120 KiB
MAX_ITEMS = 50
MAX_PENDING = 200
LIST_LIMIT = 200
# frontend/src/lib/suggestions.ts mirrors these; tests/suggestions/test_contract.py keeps them equal.
SUGGESTION_GONE = "Suggestion not found."
APPLICATION_GONE = "Application not found."
_DIGITS = re.compile(r"[0-9]+")


def _too_large() -> HTTPException:
    return HTTPException(status_code=413, detail="Request body is too large.")


def _invalid(msg: str) -> RequestValidationError:
    return RequestValidationError(
        [{"type": "value_error", "loc": ("body",), "msg": msg, "input": None}]
    )


async def read_body(request: Request, max_bytes: int) -> bytearray:
    """The raw body, at most `max_bytes`: refused on a large Content-Length before reading, and
    again while streaming (the header can lie or be absent). Async is fine here: every call inside
    is non-blocking."""
    length = request.headers.get("content-length")
    if length is not None and not (
        _DIGITS.fullmatch(length) and int(length) <= max_bytes
    ):
        raise _too_large()
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > max_bytes:
            raise _too_large()
    return raw


async def read_items(request: Request, max_items: int) -> list:
    """The `items` list of a body of at most MAX_BODY bytes."""
    raw = await read_body(request, MAX_BODY)
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):  # bad JSON, bad UTF-8, too deeply nested
        raise _invalid("Body must be valid JSON.") from None
    if not (
        isinstance(data, dict)
        and data.keys() == {"items"}
        and isinstance(data["items"], list)
    ):
        raise _invalid('Body must be {"items": [...]}.')
    if len(data["items"]) > max_items:
        raise _invalid(f"At most {max_items} items per request.")
    return data["items"]


async def capped_json(request: Request) -> list:
    return await read_items(request, MAX_ITEMS)


def rejected_fields(e: ValidationError, model: type[BaseModel] = SuggestionIn) -> dict:
    errors = []
    for err in e.errors(include_url=False, include_input=False, include_context=False):
        last = err["loc"][-1] if err["loc"] else None
        # Only our own field names are echoed; an unknown key is the client's text.
        field = last if last in model.model_fields else None
        errors.append({"field": field, "reason": err["msg"]})
    return {"status": "rejected", "errors": errors}


def _pending_count(db: Session, user_id: int) -> int:
    return db.scalar(
        select(func.count())
        .select_from(Suggestion)
        .where(
            Suggestion.user_id == user_id, Suggestion.status == SuggestionStatus.PENDING
        )
    )


def _exists(db: Session, user_id: int, hashed: str) -> bool:
    return (
        db.scalar(
            select(Suggestion.id).where(
                Suggestion.user_id == user_id, Suggestion.source_key == hashed
            )
        )
        is not None
    )


@router.post("/suggestions")
def create_suggestions(
    # Auth first: an unauthenticated body is never read.
    user_id: int = Depends(suggestion_writer),
    items: list = Depends(capped_json),
    db: Session = Depends(get_db),
) -> dict:
    results: list[dict] = []
    valid: list[tuple[int, SuggestionIn]] = []
    for i, raw in enumerate(items):
        try:
            valid.append((i, SuggestionIn.model_validate(raw)))
            results.append({})
        except ValidationError as e:
            results.append(rejected_fields(e))

    # token_auth committed, so this is a fresh transaction.
    with rate_limit.fail_closed(db):
        locked = db.execute(
            text("SELECT id FROM users WHERE id = :id FOR NO KEY UPDATE"),
            {"id": user_id},
        ).first()
    if locked is None:  # the account was deleted after the token check
        db.rollback()
        raise unauthorized()
    pending = _pending_count(db, user_id)
    index = near_index(db, user_id)  # once per request, after the user lock

    seen: set[str] = set()
    for i, s in valid:
        hashed = hashlib.sha256(s.source_key.encode()).hexdigest()
        url_key = job_url.key(s.job_url) if s.job_url else None
        if hashed in seen or _exists(db, user_id, hashed):
            results[i] = {"status": "duplicate"}
            continue
        application_id = None
        if s.type is SuggestionType.STATUS_CHANGE:
            application_id = match_application(
                db, user_id, index, url_key, s.company, s.job_title
            )
        elif exact_match(index, url_key, s.company, s.job_title):
            results[i] = {"status": "already_tracked"}
            continue
        if pending >= MAX_PENDING:
            results[i] = {"status": "inbox_full"}
            continue
        new_id = db.scalar(
            insert(Suggestion)
            .values(
                user_id=user_id,
                type=s.type,
                company=s.company,
                job_title=s.job_title,
                proposed_status=s.proposed_status,
                event_date=s.event_date,
                job_url=s.job_url,
                job_url_key=url_key,
                source=s.source,
                source_key=hashed,
                rule_label=s.rule_label,
                from_domain=s.from_domain,
                application_id=application_id,
            )
            .on_conflict_do_nothing(index_elements=["user_id", "source_key"])
            .returning(Suggestion.id)
        )
        # Seen only once stored (or found stored): a second copy of an inbox_full or
        # already_tracked item gets the same answer again.
        seen.add(hashed)
        if new_id is None:
            results[i] = {"status": "duplicate"}
            continue
        results[i] = {"status": "created", "id": new_id}
        pending += 1
    db.commit()
    return {"results": [{"index": i, **r} for i, r in enumerate(results)]}


# --- inbox: list, count, accept, dismiss (cookie only) ------------------------------------------


def _now() -> datetime:
    """The decided_at clock (a function so tests can pin it)."""
    return datetime.now(timezone.utc)


def _in_int4(value: int) -> bool:
    return 0 < value <= INT4_MAX  # beyond int4 Postgres would raise -> 500


def _items(db: Session, user_id: int, *where, limit: int | None = None):
    """Suggestion items with the matched application as it is now. The join also filters by
    created_by, so another user's application never shows even if an id pointed at it."""
    q = (
        select(
            Suggestion,
            JobApplication.id,
            JobApplication.company,
            JobApplication.job_name,
            JobApplication.status,
        )
        .outerjoin(
            JobApplication,
            and_(
                JobApplication.id == Suggestion.application_id,
                JobApplication.created_by == user_id,
            ),
        )
        .where(Suggestion.user_id == user_id, *where)
        .order_by(Suggestion.created_at.desc(), Suggestion.id.desc())
        .limit(limit)
    )
    items = []
    for s, app_id, company, job_name, app_status in db.execute(q):
        fields = {
            f: getattr(s, f)
            for f in SuggestionRead.model_fields
            if f not in ("application", "near")
        }
        application = None
        if app_id is not None:
            application = SuggestionApplication(
                id=app_id, company=company, job_name=job_name, status=app_status
            )
        items.append(SuggestionRead(**fields, application=application))
    return items


def _item(db: Session, user_id: int, suggestion_id: int) -> SuggestionRead:
    return _items(db, user_id, Suggestion.id == suggestion_id)[0]


@router.get("/suggestions", response_model=SuggestionList)
def list_suggestions(
    status: SuggestionStatus = SuggestionStatus.PENDING,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = _items(db, user.id, Suggestion.status == status, limit=LIST_LIMIT)
    if status == SuggestionStatus.PENDING:
        index = near_index(db, user.id)  # once per request, not per item
        # The stored URL key is not in SuggestionRead, so read it here.
        keys = (
            dict(
                tuple(r)
                for r in db.execute(
                    select(Suggestion.id, Suggestion.job_url_key).where(
                        Suggestion.user_id == user.id,
                        Suggestion.id.in_([i.id for i in items]),
                    )
                )
            )
            if items
            else {}
        )
        for item in items:
            if item.type != SuggestionType.STATUS_CHANGE:
                args = (item.company, item.job_title)
                exact = exact_match(index, keys[item.id], *args)
                found = exact or near_match(index, *args)
                if found:
                    kind = "exact" if exact else "near"
                    item.near = NearApplication(**found, kind=kind)
    return SuggestionList(items=items, pending_count=_pending_count(db, user.id))


@router.get("/suggestions/count", response_model=SuggestionCount)
def count_suggestions(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return SuggestionCount(pending=_pending_count(db, user.id))


def _lock_user(db: Session, user_id: int, creating: bool = False) -> bool:
    """The caller's user row FOR KEY SHARE (FOR NO KEY UPDATE when `creating`); False when the
    account is gone."""
    lock = "NO KEY UPDATE" if creating else "KEY SHARE"
    with rate_limit.fail_closed(db):
        return (
            db.execute(
                text(f"SELECT id FROM users WHERE id = :id FOR {lock}"),
                {"id": user_id},
            ).first()
            is not None
        )


def _locked_suggestion(db: Session, user_id: int, suggestion_id: int):
    return (
        db.query(Suggestion)
        .filter(Suggestion.id == suggestion_id, Suggestion.user_id == user_id)
        .with_for_update()
        .populate_existing()
        .first()
    )


def _decided(db: Session, user_id: int, suggestion_id: int) -> SuggestionRead:
    """Read the answer while the locks are held, then commit. Read after the commit, a queued
    account delete could cascade the row away first and the read would find nothing."""
    db.flush()
    item = _item(db, user_id, suggestion_id)
    db.commit()
    return item


def _fail(db: Session, code: int, detail: str) -> HTTPException:
    db.rollback()
    return HTTPException(status_code=code, detail=detail)


@router.post("/suggestions/{suggestion_id}/accept", response_model=AcceptRead)
def accept_suggestion(
    suggestion_id: int,
    body: Annotated[AcceptBody | None, Body()] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Apply the suggestion to job_applications and mark it accepted, in one transaction.

    Lock order: the user row (FOR KEY SHARE for a status_change; FOR NO KEY UPDATE for the types
    that create, so two creating accepts of one user serialize and the second sees the first's
    application), then the target application FOR NO KEY UPDATE (status_change) or the already
    tracked application FOR KEY SHARE (creating types), then the suggestion FOR UPDATE. Account delete takes the user row first
    too, so accept and delete serialize there before either holds anything else; application delete
    locks the application row, then the suggestion rows (ON DELETE SET NULL), the same order as
    here. A creating accept that finds the user already has the job links to it and creates
    nothing (`already_tracked`). POST /suggestions holds the user row FOR NO KEY UPDATE (compatible only with a status_change
    accept's KEY SHARE; a creating accept queues behind a POST) and its
    matched applications FOR KEY SHARE (compatible with FOR NO KEY UPDATE). Purge uses SKIP LOCKED.
    The status re-check runs on the locked, fresh row, so two parallel accepts give one 200 and one
    409 and create one application."""
    user_id = user.id  # plain value: a rollback below expires `user`
    chosen = body.application_id if body is not None else None
    # 1. Plain columns only: no Suggestion entity is left in the session before the locks.
    found = None
    if _in_int4(suggestion_id):
        found = db.execute(
            select(
                Suggestion.type,
                Suggestion.application_id,
                Suggestion.company,
                Suggestion.job_title,
                Suggestion.job_url_key,
            ).where(Suggestion.id == suggestion_id, Suggestion.user_id == user_id)
        ).first()
    if found is None:
        raise _fail(db, 404, SUGGESTION_GONE)
    kind, matched_id, company, job_title, url_key = found
    creating = kind is not SuggestionType.STATUS_CHANGE

    # 2. The account may have been deleted since the cookie check.
    if not _lock_user(db, user_id, creating):
        raise _fail(db, 401, "Not authenticated")

    # 3. The status change's application, owned by the caller.
    app_row = None
    if kind is SuggestionType.STATUS_CHANGE:
        target = chosen if chosen is not None else matched_id
        if target is None:
            raise _fail(db, 422, "Choose an application.")
        if _in_int4(target):
            app_row = (
                db.query(JobApplication)
                .filter(
                    JobApplication.id == target, JobApplication.created_by == user_id
                )
                .with_for_update(key_share=True)  # FOR NO KEY UPDATE
                .populate_existing()
                .first()
            )
        if app_row is None:
            raise _fail(db, 404, APPLICATION_GONE)
    elif chosen is not None:
        raise _fail(db, 422, "Only a status change takes an application.")
    existing = (
        tracked_application(db, user_id, url_key, company, job_title)
        if creating
        else None
    )

    # 4. The suggestion, locked and fresh: the only status check that counts.
    s = _locked_suggestion(db, user_id, suggestion_id)
    if s is None:
        raise _fail(db, 404, SUGGESTION_GONE)
    if s.status != SuggestionStatus.PENDING:
        raise _fail(db, 409, "Already decided.")

    # 5. The same validators and date filling as POST and PATCH /applications.
    already_tracked = False
    try:
        if app_row is not None:
            update = {"status": s.proposed_status}
            if (
                app_row.date_applied is None
                and s.proposed_status is not ApplicationStatus.SAVED
                and s.event_date is not None
            ):
                update["date_applied"] = s.event_date
            apply_update(app_row, ApplicationUpdate(**update))
        elif existing is not None:
            app_row = db.get(JobApplication, existing, populate_existing=True)
            already_tracked = True
        else:
            status = (
                ApplicationStatus.SAVED
                if s.type is SuggestionType.DISCOVERED_JOB
                else s.proposed_status or ApplicationStatus.APPLIED
            )
            app_row = create_row(
                db,
                user_id,
                ApplicationCreate(
                    company=s.company,
                    job_name=s.job_title,
                    job_url=s.job_url,
                    status=status,
                    date_applied=None
                    if status is ApplicationStatus.SAVED
                    else s.event_date,
                ),
            )
    except ValidationError:
        raise _fail(db, 422, "This suggestion cannot be accepted.") from None

    # 6.
    s.status = SuggestionStatus.ACCEPTED
    s.decided_at = _now()
    s.accepted_application_id = s.application_id = app_row.id
    item = _decided(db, user_id, suggestion_id)
    return AcceptRead(**item.model_dump(), already_tracked=already_tracked)


@router.post("/suggestions/{suggestion_id}/dismiss", response_model=SuggestionRead)
def dismiss_suggestion(
    suggestion_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Pending becomes dismissed; dismissed again is a no-op (decided_at kept); accepted is 409."""
    user_id = user.id
    s = (
        _locked_suggestion(db, user_id, suggestion_id)
        if _in_int4(suggestion_id)
        else None
    )
    if s is None:
        raise _fail(db, 404, SUGGESTION_GONE)
    if s.status == SuggestionStatus.ACCEPTED:
        raise _fail(db, 409, "Already decided.")
    if s.status == SuggestionStatus.PENDING:
        s.status = SuggestionStatus.DISMISSED
        s.decided_at = _now()
    return _decided(db, user_id, suggestion_id)

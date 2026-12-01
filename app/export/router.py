"""POST /export: the caller's own applications and interviews, as Markdown or JSON.
POST although it only reads them: it writes a rate-limit event, and the Origin check
(app/security.py) covers POST, so another site cannot spend the budget or push a download.
Nothing here logs: every row holds the user's private text."""

from collections import defaultdict
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session as DBSession

from app import config
from app.applications.models import ACTIVE_STATUSES, JobApplication
from app.auth import rate_limit
from app.auth.dependencies import get_current_user
from app.config import MANILA
from app.database import get_db
from app.export import render
from app.interviews.models import Interview
from app.users.models import User

router = APIRouter(tags=["export"])

# Sized for the free-tier server's memory. Over either one the export is refused, never truncated.
APPLICATION_CAP = 2000
INTERVIEW_CAP = 5000


def _now() -> datetime:
    """The export's clock (a function so tests can pin it)."""
    return datetime.now(timezone.utc)


def _capped(query, cap: int) -> list:
    rows = query.limit(cap + 1).all()
    if len(rows) > cap:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Too many records to export. Email me and I'll send you a full copy.",
        )
    return rows


@router.post("/export")
def export(
    format: Literal["markdown", "json"] = Query(),
    active_only: bool = False,
    include_salary: bool = True,
    include_contacts: bool = True,
    user: User = Depends(get_current_user),
    db: DBSession = Depends(get_db),
):
    # read before enforce(): it commits, which expires `user`, and reloading it would open the
    # transaction before its isolation level is set
    user_id = user.id
    rate_limit.enforce(
        db,
        (
            f"export:user:{user_id}",
            config.EXPORT_USER_LIMIT,
            config.EXPORT_USER_WINDOW_SECONDS,
        ),
    )
    # one snapshot for both queries; the pool resets the level when the connection goes back
    if db.in_transaction():  # SQLAlchemy would only warn and ignore the level
        raise RuntimeError("export: open transaction, cannot set the isolation level")
    db.connection(execution_options={"isolation_level": "REPEATABLE READ"})

    owned = [JobApplication.created_by == user_id]
    if active_only:
        owned.append(JobApplication.status.in_(ACTIVE_STATUSES))
    apps = _capped(
        db.query(JobApplication)
        .filter(*owned)
        .order_by(JobApplication.created_at, JobApplication.id),
        APPLICATION_CAP,
    )
    interviews = defaultdict(list)
    for row in _capped(
        db.query(Interview)
        .join(JobApplication, Interview.job_application_id == JobApplication.id)
        .filter(*owned)
        .order_by(Interview.scheduled_at, Interview.id),
        INTERVIEW_CAP,
    ):
        interviews[row.job_application_id].append(row)

    now = _now()
    opts = {
        "active_only": active_only,
        "include_salary": include_salary,
        "include_contacts": include_contacts,
    }
    if format == "markdown":
        text = render.to_markdown(apps, interviews, exported_at=now, opts=opts)
        return Response(text, media_type="text/markdown; charset=utf-8")
    name = f"talaan-export-{now.astimezone(MANILA):%Y-%m-%d}.json"
    return JSONResponse(
        render.to_json(apps, interviews, exported_at=now, opts=opts),
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )

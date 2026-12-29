"""Import a pasted CSV: POST /import/preview flags what is already tracked, POST /import creates
the ticked rows. Session cookie only (get_current_user never reads Authorization).
Nothing here logs: every cell is the user's private text, and every message is fixed text.

Commit lock order: the rate limit (commits), then the caller's user row FOR NO KEY UPDATE (the lock
POST /suggestions and a creating accept take, so imports, suggestion POSTs and creating accepts of
one user serialize), then reads and inserts. The 2000 cap is checked under that lock, so two
imports cannot both pass it. Manual POST /applications takes no user lock and is not capped."""

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app import config
from app.applications import job_url
from app.applications.models import JobApplication
from app.applications.router import create_row
from app.applications.schemas import ApplicationCreate
from app.auth import rate_limit
from app.auth.dependencies import get_current_user
from app.database import get_db
from app.imports.schemas import ImportRow, PreviewRow
from app.suggestions.matching import (
    Index,
    exact_match,
    name_key,
    near_index,
    near_match,
)
from app.suggestions.router import read_items, rejected_fields
from app.users.models import User

router = APIRouter(tags=["import"])

MAX_ITEMS = 200
MAX_APPLICATIONS = 2000
CAP_MESSAGE = "You can have at most 2000 applications. Import fewer rows."


async def import_items(request: Request) -> list:
    items = await read_items(request, MAX_ITEMS)
    if not items:
        raise RequestValidationError(
            [
                {
                    "type": "value_error",
                    "loc": ("body", "items"),
                    "msg": "At least 1 item.",
                    "input": None,
                }
            ]
        )
    return items


def _classify(
    index: Index, rows: list[PreviewRow | None]
) -> list[tuple[bool, int | None]]:
    """(tracked, repeat_of) per row; None (an invalid row) answers (False, None). Tracked is
    exact_match against the caller's applications (`index`, read once); repeat_of is the index of
    the first earlier valid row with the same URL key, else the same company and job name (see
    name_key)."""
    by_key: dict[str, int] = {}
    by_name: dict[tuple[str, str], int] = {}
    out = []
    for i, r in enumerate(rows):
        if r is None:
            out.append((False, None))
            continue
        key = job_url.key(r.job_url) if r.job_url else None
        name = name_key(r.company, r.job_name)
        first = by_key.get(key) if key else None
        if first is None:
            first = by_name.get(name)
        if key:
            by_key.setdefault(key, i)
        by_name.setdefault(name, i)
        out.append((exact_match(index, key, r.company, r.job_name) is not None, first))
    return out


def _validate(model: type[BaseModel], raw: list) -> tuple[list, list[list[dict]]]:
    rows, errors = [], []
    for item in raw:
        try:
            rows.append(model.model_validate(item))
            errors.append([])
        except ValidationError as e:
            rows.append(None)
            errors.append(rejected_fields(e, model)["errors"])
    return rows, errors


def _limited(key: str, limit: str, window: str):
    """A dependency: the caller's id, after auth and after the per-user rate limit (every attempt
    counts, a malformed body too). enforce() commits, which frees the connection before the body is
    streamed. An unauthenticated request fails in get_current_user, so it is never counted and its
    body is never read."""

    def dependency(
        user: User = Depends(get_current_user), db: Session = Depends(get_db)
    ) -> int:
        user_id = user.id  # plain value: enforce() commits, which expires `user`
        rate_limit.enforce(
            db,
            (f"{key}:user:{user_id}", getattr(config, limit), getattr(config, window)),
        )
        return user_id

    return dependency


preview_user = _limited(
    "import-preview", "IMPORT_PREVIEW_USER_LIMIT", "IMPORT_PREVIEW_USER_WINDOW_SECONDS"
)
import_user = _limited("import", "IMPORT_USER_LIMIT", "IMPORT_USER_WINDOW_SECONDS")


def lock_user(db: Session, user_id: int) -> None:
    """Lock the caller's row until the commit, so this user's imports and restores serialize.
    enforce() committed, so this opens a fresh transaction."""
    with rate_limit.fail_closed(db):
        locked = db.execute(
            text("SELECT id FROM users WHERE id = :id FOR NO KEY UPDATE"),
            {"id": user_id},
        ).first()
    if locked is None:  # the account was deleted after the cookie check
        db.rollback()
        raise HTTPException(status_code=401, detail="Not authenticated")


@router.post("/import/preview")
def preview(
    # Auth, then the limit, then the body: declared in that order.
    user_id: int = Depends(preview_user),
    items: list = Depends(import_items),
    db: Session = Depends(get_db),
) -> dict:
    rows, errors = _validate(PreviewRow, items)
    index = near_index(db, user_id)  # once per request, not per row
    flags = _classify(index, rows)
    return {
        "results": [
            {
                "index": i,
                "tracked": t,
                "repeat_of": rep,
                "errors": errors[i],
                # A flag only; the commit never computes it, so it cannot block.
                "near": None
                if rows[i] is None or t or rep is not None
                else near_match(index, rows[i].company, rows[i].job_name),
            }
            for i, (t, rep) in enumerate(flags)
        ]
    }


@router.post("/import")
def commit(
    user_id: int = Depends(import_user),
    items: list = Depends(import_items),
    db: Session = Depends(get_db),
) -> dict:
    lock_user(db, user_id)

    rows, errors = _validate(ImportRow, items)
    if any(errors):
        db.rollback()
        # `field` is our own field name or omitted; the value and unknown keys are never echoed.
        raise RequestValidationError(
            [
                {
                    "type": "value_error",
                    "loc": ("body", "items", i, *([e["field"]] if e["field"] else [])),
                    "msg": e["reason"],
                    "input": None,
                }
                for i, errs in enumerate(errors)
                for e in errs
            ]
        )

    # Classified against the state taken under the lock, before any insert.
    flags = _classify(near_index(db, user_id), rows)
    results: list[dict] = []
    todo: list[tuple[int, ImportRow]] = []
    for i, (r, (tracked, repeat_of)) in enumerate(zip(rows, flags, strict=True)):
        if not r.allow_duplicate and (tracked or repeat_of is not None):
            results.append(
                {
                    "index": i,
                    "status": "skipped",
                    "reason": "tracked" if tracked else "repeat",
                }
            )
        else:
            results.append({})
            todo.append((i, r))

    existing = db.scalar(
        select(func.count())
        .select_from(JobApplication)
        .where(JobApplication.created_by == user_id)
    )
    if todo and existing + len(todo) > MAX_APPLICATIONS:
        db.rollback()
        raise HTTPException(status_code=409, detail=CAP_MESSAGE)

    for i, r in todo:
        created = create_row(
            db,
            user_id,
            ApplicationCreate(**r.model_dump(exclude={"allow_duplicate"})),
        )
        results[i] = {"index": i, "status": "created", "id": created.id}
    db.commit()
    return {"results": results, "created": len(todo)}

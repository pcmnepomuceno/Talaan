"""POST /suggestions: a script pushes extracted job events with a `suggestions:write` token. Each
item is validated on its own and answered in input order (created, duplicate, already_tracked,
inbox_full or rejected). Nothing here touches job_applications; only an accept does (later).

Concurrency: the request locks the caller's user row FOR NO KEY UPDATE before counting, so two
POSTs for one user serialize and the cap of MAX_PENDING holds. That lock does not conflict with the
KEY SHARE an FK check or an accept takes; account delete, password reset and token create take
FOR UPDATE on the same row and simply queue."""

import hashlib
import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.applications import job_url
from app.auth import rate_limit
from app.auth.api_tokens import suggestion_writer, unauthorized
from app.database import get_db
from app.suggestions.matching import is_tracked, match_application
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.suggestions.schemas import SuggestionIn

router = APIRouter(tags=["suggestions"])

MAX_BODY = 256 * 1024  # 50 items at the maximum field lengths are about 120 KiB
MAX_ITEMS = 50
MAX_PENDING = 200
_DIGITS = re.compile(r"[0-9]+")


def _too_large() -> HTTPException:
    return HTTPException(status_code=413, detail="Request body is too large.")


def _invalid(msg: str) -> RequestValidationError:
    return RequestValidationError(
        [{"type": "value_error", "loc": ("body",), "msg": msg, "input": None}]
    )


async def capped_json(request: Request) -> list:
    """The `items` list, read at most MAX_BODY bytes: refused on a large Content-Length before
    reading, and again while streaming (the header can lie or be absent). Async is fine here: every
    call inside is non-blocking."""
    length = request.headers.get("content-length")
    if length is not None and not (
        _DIGITS.fullmatch(length) and int(length) <= MAX_BODY
    ):
        raise _too_large()
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_BODY:
            raise _too_large()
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
    if len(data["items"]) > MAX_ITEMS:
        raise _invalid(f"At most {MAX_ITEMS} items per request.")
    return data["items"]


def _rejected(e: ValidationError) -> dict:
    errors = []
    for err in e.errors(include_url=False, include_input=False, include_context=False):
        last = err["loc"][-1] if err["loc"] else None
        # Only our own field names are echoed; an unknown key is the client's text.
        field = last if last in SuggestionIn.model_fields else None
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
            results.append(_rejected(e))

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
                db, user_id, url_key, s.company, s.job_title
            )
        elif is_tracked(db, user_id, url_key, s.company, s.job_title):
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

"""Personal API tokens (docs/AUTH.md).

A token is created in the account page with the current password, shown once and stored only as
its SHA-256. Bearer tokens are accepted by `token_auth` only, never by get_current_user, and
`token_auth` never reads the session cookie. Exactly three routes accept a token: GET /token/self,
POST /export (`export_user_id`, cookie fallback) and POST /suggestions (`suggestion_writer`, token
only). Never log a token, a token hash or an Authorization header, and never put one in an
exception message: this module has no logger on purpose.

Lock order: create takes the user's row (FOR UPDATE), then reads and inserts token rows. A password
reset and an account delete take the user row first too, so they queue behind or ahead of a create.
Token auth and revoke lock a single token row and never the user row afterwards, so no cycle exists.
"""

import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import config
from app.auth import rate_limit
from app.auth.dependencies import get_current_user, user_by_id
from app.auth.models import ApiToken
from app.auth.schemas import (
    ApiTokenCreate,
    ApiTokenCreated,
    ApiTokenItem,
    ApiTokenList,
    TokenSelf,
)
from app.auth.security import hash_session_token, verify_password
from app.database import get_db
from app.users.models import User

MAX_ACTIVE_TOKENS = 5
# "tlk_" + token_urlsafe(32) (43 characters). Case-sensitive scheme, one space, nothing else.
HEADER = re.compile(r"Bearer (tlk_[A-Za-z0-9_-]{43})")

FAILED_PREFIX = "token-auth:ip:"  # per-IP bucket for failed attempts only

router = APIRouter(tags=["tokens"])


def utcnow() -> datetime:
    """This module's clock. Tests patch it instead of sleeping."""
    return datetime.now(timezone.utc)


def generate() -> tuple[str, str, str]:
    """Return (token, hash, last4). 256 random bits; the token exists only in the caller's memory."""
    token = "tlk_" + secrets.token_urlsafe(32)
    return token, hash_session_token(token), token[-4:]


@dataclass
class TokenAuth:
    user_id: int
    name: str
    scopes: list[str]
    expires_at: datetime


def unauthorized() -> HTTPException:
    """The one response for every bad token: malformed, unknown, expired, revoked, user gone."""
    return HTTPException(
        status_code=401,
        detail="Invalid or missing token.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _fail(request: Request, db: Session) -> HTTPException:
    """Count a failed attempt for this IP (commits; 429 when over the limit), then return the 401."""
    rate_limit.enforce(
        db,
        (
            FAILED_PREFIX + rate_limit.client_ip(request),
            config.TOKEN_AUTH_IP_LIMIT,
            config.TOKEN_AUTH_IP_WINDOW_SECONDS,
        ),
    )
    return unauthorized()


def token_auth(request: Request, db: Session, scope: str | None) -> TokenAuth:
    """Authenticate a Bearer token; `scope` is the one it must carry (None: any token). Only failed
    attempts touch the per-IP bucket: on the direct API path the IP may be a platform proxy's, shared
    by everyone, so successes are counted per token instead. Ends with a commit, so the caller has no
    open transaction."""
    values = request.headers.getlist("authorization")
    match = HEADER.fullmatch(values[0]) if len(values) == 1 else None
    token = None
    if match:
        token = (
            db.query(ApiToken)
            .filter(ApiToken.token_hash == hash_session_token(match.group(1)))
            .first()
        )
    now = utcnow()
    if token is None or token.revoked_at is not None or token.expires_at <= now:
        raise _fail(request, db)
    if user_by_id(db, token.user_id) is None:
        raise _fail(request, db)

    # Plain values now: enforce() commits, which expires the ORM objects.
    token_id, user_id, name, scopes, expires_at = (
        token.id,
        token.user_id,
        token.name,
        list(token.scopes),
        token.expires_at,
    )
    rate_limit.enforce(
        db,
        (
            f"token:{token_id}",
            config.TOKEN_REQUEST_LIMIT,
            config.TOKEN_REQUEST_WINDOW_SECONDS,
        ),
    )
    if scope is not None and scope not in scopes:
        raise HTTPException(status_code=403, detail="This token can't do that.")
    # One statement, so concurrent requests write at most once an hour.
    db.execute(
        text(
            "UPDATE api_tokens SET last_used_at = :now WHERE id = :id "
            "AND (last_used_at IS NULL OR last_used_at <= :now - interval '1 hour')"
        ),
        {"now": now, "id": token_id},
    )
    db.commit()
    return TokenAuth(user_id=user_id, name=name, scopes=scopes, expires_at=expires_at)


def export_user_id(request: Request, db: Session = Depends(get_db)) -> int:
    """Who is calling POST /export: a plain user id (token_auth commits, which expires any ORM user).
    Any Authorization header at all, even an empty or doubled one, means token auth only and the
    session cookie is never read; with none, the cookie path is get_current_user, unchanged."""
    if request.headers.getlist("authorization"):
        return token_auth(request, db, "export:read").user_id
    return get_current_user(request, db).id  # no commit has happened yet


def suggestion_writer(request: Request, db: Session = Depends(get_db)) -> int:
    """Who is calling POST /suggestions: a plain user id. Token only, no cookie fallback: a request
    without an Authorization header gets token_auth's 401."""
    return token_auth(request, db, "suggestions:write").user_id


def _status(token: ApiToken, now: datetime) -> str:
    if token.revoked_at is not None:
        return "revoked"
    return "expired" if token.expires_at <= now else "active"


@router.post("/tokens", status_code=201, response_model=ApiTokenCreated)
def create_token(
    body: ApiTokenCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ApiTokenCreated:
    """Create a token. The plaintext is in this response only: never log it."""
    # Plain values now: enforce() commits, which expires `user`.
    user_id, password_hash = user.id, user.password_hash
    # Limits first, committed before bcrypt. Every attempt counts.
    rate_limit.enforce(
        db,
        (
            "token-create:ip:" + rate_limit.client_ip(request),
            config.TOKEN_CREATE_IP_LIMIT,
            config.TOKEN_CREATE_IP_WINDOW_SECONDS,
        ),
        (
            f"token-create:user:{user_id}",
            config.TOKEN_CREATE_USER_LIMIT,
            config.TOKEN_CREATE_USER_WINDOW_SECONDS,
        ),
    )
    # 403, not 401: the frontend treats 401 as "session expired" and would log the user out.
    if not verify_password(body.password, password_hash):
        raise HTTPException(status_code=403, detail="Incorrect password.")

    # Lock the user row: it serializes the count and the insert for this user, and queues with a
    # password reset or account delete. A reset that landed since the session was read changed the
    # hash (and ended the session): refuse, the password just verified is no longer the password.
    with rate_limit.fail_closed(db):
        current = db.execute(
            text("SELECT password_hash FROM users WHERE id = :id FOR UPDATE"),
            {"id": user_id},
        ).first()
    if current is None or current.password_hash != password_hash:
        db.rollback()
        raise HTTPException(status_code=401, detail="Not authenticated")

    now = utcnow()
    active = (
        db.query(ApiToken)
        .filter(
            ApiToken.user_id == user_id,
            ApiToken.revoked_at.is_(None),
            ApiToken.expires_at > now,
        )
        .count()
    )
    if active >= MAX_ACTIVE_TOKENS:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"You already have {MAX_ACTIVE_TOKENS} active tokens. Revoke one first.",
        )

    token, token_hash, last4 = generate()
    row = ApiToken(
        user_id=user_id,
        name=body.name,
        token_hash=token_hash,
        last4=last4,
        scopes=list(body.scopes),
        created_at=now,
        expires_at=now + timedelta(days=body.expires_in_days),
    )
    db.add(row)
    db.flush()
    result = ApiTokenCreated(
        id=row.id,
        name=row.name,
        last4=last4,
        scopes=list(body.scopes),
        created_at=now,
        expires_at=row.expires_at,
        last_used_at=None,
        revoked_at=None,
        status="active",
        token=token,
    )
    db.commit()
    return result


@router.get("/tokens", response_model=ApiTokenList)
def list_tokens(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ApiTokenList:
    """The caller's tokens, newest first. Never the secret or its hash."""
    # ponytail: unpaginated. Returns every token the user still has; revoked and expired ones are
    # kept for 30 days (purge), so the list is not bounded by the 5-active cap. See the ROADMAP
    # backlog before adding a limit.
    now = utcnow()
    rows = (
        db.query(ApiToken)
        .filter(ApiToken.user_id == user.id)
        .order_by(ApiToken.id.desc())
        .all()
    )
    return ApiTokenList(
        items=[
            ApiTokenItem(
                id=t.id,
                name=t.name,
                last4=t.last4,
                scopes=list(t.scopes),
                created_at=t.created_at,
                expires_at=t.expires_at,
                last_used_at=t.last_used_at,
                revoked_at=t.revoked_at,
                status=_status(t, now),
            )
            for t in rows
        ]
    )


@router.delete("/tokens/{token_id}", status_code=204)
def revoke_token(
    token_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> Response:
    """Revoke one of the caller's tokens. Idempotent: the first revoked_at is kept. 404 is the same
    for another user's id and a missing one."""
    row = db.execute(
        text(
            "UPDATE api_tokens SET revoked_at = COALESCE(revoked_at, :now) "
            "WHERE id = :id AND user_id = :uid RETURNING id"
        ),
        {"now": utcnow(), "id": token_id, "uid": user.id},
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Token not found.")
    db.commit()
    return Response(status_code=204)


@router.get("/token/self", response_model=TokenSelf)
def token_self(request: Request, db: Session = Depends(get_db)) -> TokenSelf:
    """What the presented token is. Bearer only: a cookie-only request is a 401."""
    auth = token_auth(request, db, None)
    return TokenSelf(name=auth.name, scopes=auth.scopes, expires_at=auth.expires_at)

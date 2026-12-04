"""Shared helpers for the suggestions tests (POST now; list, accept and dismiss reuse them)."""

from datetime import datetime, timedelta, timezone

from app.auth import api_tokens
from app.auth.models import ApiToken

URL = "/api/v1/suggestions"
PRIVATE_KEYS = {"user_id", "source_key", "job_url_key", "token_hash", "password_hash"}


def add_token(db, user_id, scopes=("suggestions:write",), revoked=False):
    """Insert a token straight into the DB; return the plaintext."""
    token, token_hash, last4 = api_tokens.generate()
    now = datetime.now(timezone.utc)
    db.add(
        ApiToken(
            user_id=user_id,
            name="script",
            token_hash=token_hash,
            last4=last4,
            scopes=list(scopes),
            created_at=now,
            expires_at=now + timedelta(days=30),
            revoked_at=now if revoked else None,
        )
    )
    db.commit()
    return token


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def keys(obj):
    """Every key of a parsed JSON document, at any depth."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from keys(v)


def assert_no_private_keys(body):
    assert PRIVATE_KEYS.isdisjoint(keys(body)), body

"""Real concurrency for API tokens: threads with their own clients and connections, committing to
the test DB for real. Create locks the user row, so it serializes with other creates (the cap of 5)
and with a password reset (which revokes the account's tokens under the same lock)."""

import threading
import uuid
from datetime import datetime, timedelta, timezone
from functools import partial

import pytest
from fastapi.testclient import TestClient

from app import config
from app.auth import api_tokens, password_resets
from app.auth.models import ApiToken, PasswordResetToken
from app.auth.models import Session as SessionModel
from app.auth.security import hash_password, hash_session_token
from app.database import SessionLocal
from app.main import app
from app.users.models import User
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.conftest import USER_PASSWORD

CREATE = "/api/v1/tokens"
RESET = "/api/v1/auth/reset-password"
SELF = "/api/v1/token/self"
NEW_PASSWORD = "N3w!Passw0rd"
SESSIONS = 4


@pytest.fixture
def account(monkeypatch):
    """A committed account with a real password and SESSIONS live sessions; returns (user id, cookies)."""
    for name in (
        "TOKEN_CREATE_IP_LIMIT",
        "TOKEN_CREATE_USER_LIMIT",
        "RESET_PASSWORD_IP_LIMIT",
    ):
        monkeypatch.setattr(config, name, 10_000)
    setup = SessionLocal()
    user = User(
        email=f"tokrace-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=hash_password(USER_PASSWORD),
        account_name="Race",
    )
    setup.add(user)
    setup.commit()
    user_id = user.id
    now = datetime.now(timezone.utc)
    cookies = [f"race-{uuid.uuid4().hex}" for _ in range(SESSIONS)]
    for cookie in cookies:
        setup.add(
            SessionModel(
                token_hash=hash_session_token(cookie),
                user_id=user_id,
                created_at=now,
                expires_at=now + timedelta(days=1),
            )
        )
    setup.commit()
    setup.close()
    yield user_id, cookies
    purge(
        (
            "DELETE FROM users WHERE id = :id",
            {"id": user_id},
        ),  # sessions and tokens cascade
        # both key families: token-create:* / token-auth:* and the per-token token:<id>
        ("DELETE FROM rate_limit_events WHERE key LIKE 'token-%' OR key LIKE 'token:%'", {}),
        (
            "DELETE FROM rate_limit_events WHERE key = ANY(:keys)",
            {
                "keys": [
                    "token-create:ip:unknown",
                    "reset-password:ip:unknown",
                    "token-auth:ip:unknown",
                    f"token-create:user:{user_id}",
                ]
            },
        ),
    )


def add_tokens(user_id, n):
    db = SessionLocal()
    try:
        now = datetime.now(timezone.utc)
        for _ in range(n):
            _, token_hash, last4 = api_tokens.generate()
            db.add(
                ApiToken(
                    user_id=user_id,
                    name="seed",
                    token_hash=token_hash,
                    last4=last4,
                    scopes=["export:read"],
                    created_at=now,
                    expires_at=now + timedelta(days=30),
                )
            )
        db.commit()
    finally:
        db.close()


def committed_tokens(user_id) -> list[ApiToken]:
    db = SessionLocal()
    try:
        rows = db.query(ApiToken).filter_by(user_id=user_id).order_by(ApiToken.id).all()
        db.expunge_all()
        return rows
    finally:
        db.close()


def reset_token(user_id) -> str:
    token, token_hash = password_resets.generate()
    db = SessionLocal()
    try:
        now = password_resets.utcnow()
        db.add(
            PasswordResetToken(
                user_id=user_id,
                token_hash=token_hash,
                created_at=now,
                expires_at=now + timedelta(hours=1),
            )
        )
        db.commit()
    finally:
        db.close()
    return token


def create_body():
    return {"name": "race", "scopes": ["export:read"], "password": USER_PASSWORD}


def send(results, errors, key, cookie, method="post", url=CREATE, **kw):
    """One request in its own client (and cookie jar); record the status, or what it raised."""
    try:
        with TestClient(app) as c:
            if cookie:
                c.cookies.set("session_token", cookie)
            results[key] = getattr(c, method)(url, **kw).status_code
    except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted by the caller
        errors.append(f"{key}: {type(e).__name__}")


def go(*args, **kw):
    return spawn(partial(send, *args, **kw))


def test_parallel_creates_with_four_active_tokens_give_one_201_and_three_409(
    account, monkeypatch
):
    user_id, cookies = account
    add_tokens(user_id, 4)
    # Every request is past the password check before any reaches the count: without the user-row
    # lock all four would count 4 and insert.
    together = threading.Barrier(SESSIONS)
    real_verify = api_tokens.verify_password

    def verify_together(password, password_hash):
        ok = real_verify(password, password_hash)
        together.wait(timeout=10)
        return ok

    monkeypatch.setattr(api_tokens, "verify_password", verify_together)
    results, errors = {}, []
    join_all(
        [go(results, errors, i, c, json=create_body()) for i, c in enumerate(cookies)],
        timeout=60,
    )
    assert not errors, errors
    assert sorted(results.values()) == [201, 409, 409, 409], results
    assert len([t for t in committed_tokens(user_id) if t.revoked_at is None]) == 5


def test_a_create_waiting_behind_a_reset_gets_401_and_creates_nothing(
    account, monkeypatch
):
    user_id, cookies = account
    add_tokens(user_id, 1)
    link = reset_token(user_id)
    # The real reset, held after it has locked the user row and consumed its link.
    holding, release = threading.Event(), threading.Event()
    real_consume = password_resets.consume

    def consume_then_hold(db, token_hash):
        row = real_consume(db, token_hash)
        holding.set()
        assert release.wait(timeout=15)
        return row

    monkeypatch.setattr(password_resets, "consume", consume_then_hold)
    results, errors = {}, []
    create_done = threading.Event()

    def create():
        try:
            send(results, errors, "create", cookies[0], json=create_body())
        finally:
            create_done.set()

    threads = [
        go(
            results,
            errors,
            "reset",
            None,
            url=RESET,
            json={"token": link, "new_password": NEW_PASSWORD},
        )
    ]
    try:
        assert holding.wait(timeout=10)
        threads.append(spawn(create))
        wait_for_lock_waiter(done=create_done)
        assert (
            not create_done.is_set()
        )  # queued behind the reset's user-row lock, not past it
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    assert results == {"reset": 204, "create": 401}
    tokens = committed_tokens(user_id)
    assert (
        len(tokens) == 1 and tokens[0].revoked_at is not None
    )  # nothing new; the old one revoked


def test_a_create_that_commits_before_a_reset_is_revoked_by_it(account):
    user_id, cookies = account
    results, errors = {}, []
    create_response = {}

    with TestClient(app) as c:
        c.cookies.set("session_token", cookies[0])
        r = c.post(CREATE, json=create_body())
        assert r.status_code == 201
        create_response["token"] = r.json()["token"]
    assert [t.revoked_at for t in committed_tokens(user_id)] == [None]

    link = reset_token(user_id)
    join_all(
        [
            go(
                results,
                errors,
                "reset",
                None,
                url=RESET,
                json={"token": link, "new_password": NEW_PASSWORD},
            )
        ],
        timeout=60,
    )
    assert not errors, errors
    assert results == {"reset": 204}
    (token,) = committed_tokens(user_id)
    assert token.revoked_at is not None
    with TestClient(app) as c:
        r = c.get(SELF, headers={"Authorization": f"Bearer {create_response['token']}"})
        assert r.status_code == 401
        c.cookies.set("session_token", cookies[0])
        assert (
            c.get("/api/v1/me").status_code == 401
        )  # the old session ended with the reset

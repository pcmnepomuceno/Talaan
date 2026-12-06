"""Real threads: two imports of one user serialize on the user row (FOR NO KEY UPDATE), so the same
rows are created once and the 2000 cap holds."""

import threading
import uuid
from datetime import datetime, timedelta, timezone
from functools import partial

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select

from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.auth.models import Session as SessionModel
from app.auth.security import hash_session_token
from app.database import SessionLocal
from app.imports import router as imports_router
from app.main import app
from app.users.models import User
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.imports.helpers import COMMIT, row


def make_account(existing):
    setup = SessionLocal()
    try:
        user = User(
            email=f"imprace-{uuid.uuid4().hex[:8]}@example.com",
            password_hash="x",
            account_name="Race",
        )
        setup.add(user)
        setup.commit()
        user_id = user.id
        token = f"tok-{uuid.uuid4().hex}"
        now = datetime.now(timezone.utc)
        setup.add(
            SessionModel(
                token_hash=hash_session_token(token),
                user_id=user_id,
                created_at=now,
                expires_at=now + timedelta(days=1),
            )
        )
        if existing:
            setup.execute(
                insert(JobApplication),
                [
                    {
                        "company": "Seed Co",
                        "job_name": f"Seed {i}",
                        "status": ApplicationStatus.APPLIED,
                        "mode_of_work": ModeOfWork.REMOTE,
                        "created_by": user_id,
                    }
                    for i in range(existing)
                ],
            )
        setup.commit()
    finally:
        setup.close()
    return user_id, token


def drop(user_id):
    purge(
        # sessions and applications cascade
        ("DELETE FROM users WHERE id = :id", {"id": user_id}),
        ("DELETE FROM rate_limit_events WHERE key LIKE 'import:%'", {}),
    )


@pytest.fixture
def empty_account():
    user_id, token = make_account(0)
    try:
        yield user_id, token
    finally:
        drop(user_id)


@pytest.fixture
def near_cap_account():
    user_id, token = make_account(1990)
    try:
        yield user_id, token
    finally:
        drop(user_id)


def total(user_id):
    db = SessionLocal()
    try:
        return db.scalar(
            select(func.count())
            .select_from(JobApplication)
            .where(JobApplication.created_by == user_id)
        )
    finally:
        db.close()


def send(out, errors, key, token, items, done=None):
    try:
        with TestClient(app) as c:
            c.cookies.set("session_token", token)
            r = c.post(COMMIT, json={"items": items})
            body = r.json()
            out[key] = (
                r.status_code,
                [x["status"] for x in body["results"]]
                if r.status_code == 200
                else body["detail"],
            )
    except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted below
        errors.append(f"{key}: {type(e).__name__}")
    finally:
        if done is not None:
            done.set()


def race(monkeypatch, token, first_items, second_items):
    """Hold the first import after it locked and classified; the second must queue on the lock."""
    holding, release = threading.Event(), threading.Event()
    real = imports_router._classify
    calls = []

    def classify_then_hold(*args):
        found = real(*args)
        calls.append(1)
        if len(calls) == 1:
            holding.set()
            assert release.wait(timeout=10)
        return found

    monkeypatch.setattr(imports_router, "_classify", classify_then_hold)
    out, errors = {}, []
    second_done = threading.Event()
    threads = [spawn(partial(send, out, errors, "a", token, first_items))]
    try:
        assert holding.wait(timeout=10)
        threads.append(
            spawn(partial(send, out, errors, "b", token, second_items, second_done))
        )
        wait_for_lock_waiter(done=second_done)
        assert not second_done.is_set()  # queued on the user row, not past it
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    return out


def test_the_same_rows_twice_are_created_once(empty_account, monkeypatch):
    user_id, token = empty_account
    items = [row(i) for i in range(5)]
    out = race(monkeypatch, token, items, items)
    assert out["a"] == (200, ["created"] * 5)
    assert out["b"] == (200, ["skipped"] * 5)
    assert total(user_id) == 5


def test_two_imports_never_exceed_2000(near_cap_account, monkeypatch):
    user_id, token = near_cap_account
    out = race(
        monkeypatch,
        token,
        [row(i) for i in range(10)],
        [
            row(i, job_name=f"Other {i}", job_url=f"https://jobs.example.test/o{i}")
            for i in range(10)
        ],
    )
    assert out["a"] == (200, ["created"] * 10)
    assert out["b"] == (
        409,
        "You can have at most 2000 applications. Import fewer rows.",
    )
    assert total(user_id) == 2000

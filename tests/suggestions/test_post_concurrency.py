"""Real threads: two POSTs for one user serialize on the user row (FOR NO KEY UPDATE), so the cap of
200 pending suggestions holds, and an application delete waits for a POST that matched it."""

import threading
import uuid
from functools import partial

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.database import SessionLocal
from app.main import app
from app.suggestions import router as suggestions_router
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.users.models import User
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.suggestions.helpers import URL, add_token, bearer


@pytest.fixture
def account():
    """A committed user with 195 pending suggestions and a suggestions:write token."""
    setup = SessionLocal()
    try:
        user = User(
            email=f"sugrace-{uuid.uuid4().hex[:8]}@example.com",
            password_hash="x",
            account_name="Race",
        )
        setup.add(user)
        setup.commit()
        user_id = user.id
        for i in range(195):
            setup.add(
                Suggestion(
                    user_id=user_id,
                    type=SuggestionType.NEW_APPLICATION,
                    company="Seed",
                    job_title=f"Seed {i}",
                    source="api",
                    source_key=f"seed-{i}",
                )
            )
        setup.commit()
        token = add_token(setup, user_id)
    finally:
        setup.close()
    try:
        yield user_id, token
    finally:
        purge(
            # tokens and suggestions cascade
            ("DELETE FROM users WHERE id = :id", {"id": user_id}),
            ("DELETE FROM rate_limit_events WHERE key LIKE 'token:%'", {}),
        )


def batch(prefix):
    return {
        "items": [
            {
                "type": "new_application",
                "company": "Race",
                "job_title": f"{prefix} {i}",
                "source": "api",
                "source_key": f"{prefix}-{i}",
            }
            for i in range(10)
        ]
    }


def send(out, errors, key, token, done=None):
    try:
        with TestClient(app) as c:
            r = c.post(URL, json=batch(key), headers=bearer(token))
            out[key] = (
                r.status_code,
                [x["status"] for x in r.json().get("results", [])],
            )
    except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted below
        errors.append(f"{key}: {type(e).__name__}")
    finally:
        if done is not None:
            done.set()


def pending(user_id):
    db = SessionLocal()
    try:
        return (
            db.query(Suggestion)
            .filter_by(user_id=user_id, status=SuggestionStatus.PENDING)
            .count()
        )
    finally:
        db.close()


def test_two_concurrent_posts_never_exceed_200_pending(account, monkeypatch):
    user_id, token = account
    # Hold the first request after it has locked the user row and counted; the second must queue
    # on the lock. Without the lock both would count 195 and store 10 each.
    holding, release = threading.Event(), threading.Event()
    real_count = suggestions_router._pending_count
    calls = []

    def count_then_hold(db, uid):
        n = real_count(db, uid)
        calls.append(n)
        if len(calls) == 1:
            holding.set()
            assert release.wait(timeout=4)
        return n

    monkeypatch.setattr(suggestions_router, "_pending_count", count_then_hold)
    out, errors = {}, []
    second_done = threading.Event()
    threads = [spawn(partial(send, out, errors, "a", token))]
    try:
        assert holding.wait(timeout=10)
        threads.append(spawn(partial(send, out, errors, "b", token, second_done)))
        wait_for_lock_waiter(done=second_done)
        assert not second_done.is_set()  # queued on the user row, not past it
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    assert out["a"] == (200, ["created"] * 5 + ["inbox_full"] * 5)
    assert out["b"] == (200, ["inbox_full"] * 10)
    assert calls == [195, 200]
    assert pending(user_id) == 200


@pytest.fixture
def tracked():
    """A committed user with one application and a suggestions:write token."""
    setup = SessionLocal()
    try:
        user = User(
            email=f"sugdel-{uuid.uuid4().hex[:8]}@example.com",
            password_hash="x",
            account_name="Race",
        )
        setup.add(user)
        setup.commit()
        user_id = user.id
        application = JobApplication(
            company="Acme",
            job_name="Developer",
            status=ApplicationStatus.APPLIED,
            mode_of_work=ModeOfWork.REMOTE,
            created_by=user_id,
        )
        setup.add(application)
        setup.commit()
        app_id = application.id
        token = add_token(setup, user_id)
    finally:
        setup.close()
    try:
        yield user_id, app_id, token
    finally:
        purge(
            # applications, tokens and suggestions cascade
            ("DELETE FROM users WHERE id = :id", {"id": user_id}),
            ("DELETE FROM rate_limit_events WHERE key LIKE 'token:%'", {}),
        )


def test_application_delete_waits_for_a_status_change_post(tracked, monkeypatch):
    user_id, app_id, token = tracked
    # Hold the POST after it matched the application. The delete must queue on the KEY SHARE lock
    # the match took; without it the delete commits first and the INSERT's FK check fails (a 500).
    holding, release = threading.Event(), threading.Event()
    real_match = suggestions_router.match_application

    def match_then_hold(*args):
        found = real_match(*args)
        holding.set()
        assert release.wait(timeout=4)
        return found

    monkeypatch.setattr(suggestions_router, "match_application", match_then_hold)
    out, errors = {}, []
    deleted = threading.Event()

    def post_change():
        body = {
            "items": [
                {
                    "type": "status_change",
                    "proposed_status": "interviewing",
                    "company": "Acme",
                    "job_title": "Developer",
                    "source": "api",
                    "source_key": "change-1",
                }
            ]
        }
        try:
            with TestClient(app) as c:
                r = c.post(URL, json=body, headers=bearer(token))
                out["post"] = (r.status_code, r.json())
        except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted below
            errors.append(f"post: {type(e).__name__}")

    def delete_application():
        db = SessionLocal()
        try:
            db.execute(
                text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id}
            )
            db.commit()
        except Exception as e:  # noqa: BLE001 - asserted below
            errors.append(f"delete: {type(e).__name__}")
        finally:
            db.close()
            deleted.set()

    threads = [spawn(post_change)]
    try:
        assert holding.wait(timeout=10)
        threads.append(spawn(delete_application))
        wait_for_lock_waiter(done=deleted)
        delete_waited = not deleted.is_set()
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    status, body = out["post"]
    assert status == 200
    assert body["results"][0]["status"] == "created"
    assert delete_waited  # queued on the application row, not past it
    db = SessionLocal()
    try:
        (row,) = db.query(Suggestion).filter_by(user_id=user_id).all()
        # ON DELETE SET NULL ran after the POST committed.
        assert row.application_id is None
        assert db.get(JobApplication, app_id) is None
    finally:
        db.close()

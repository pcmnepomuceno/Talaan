"""Real threads for accept: a double accept creates one application; accept against account delete
and against an application delete never deadlocks and never answers 500, in either order."""

import threading
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.auth.models import Session as SessionModel
from app.auth.security import hash_password, hash_session_token
from app.database import SessionLocal
from app.main import app
from app.suggestions import router as suggestions_router
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.users.models import User
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.conftest import USER_PASSWORD
from tests.suggestions.helpers import URL


@pytest.fixture
def account():
    """A committed user with a session cookie, one application and two pending suggestions:
    (user_id, cookie, application_id, {"new": id, "change": id}). The change is matched to the
    application."""
    cookie = f"dec-{uuid.uuid4().hex}"
    now = datetime.now(timezone.utc)
    setup = SessionLocal()
    try:
        user = User(
            email=f"sugdec-{uuid.uuid4().hex[:8]}@example.com",
            password_hash=hash_password(USER_PASSWORD),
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
        setup.add_all(
            [
                SessionModel(
                    token_hash=hash_session_token(cookie),
                    user_id=user_id,
                    created_at=now,
                    expires_at=now + timedelta(days=1),
                ),
                application,
            ]
        )
        setup.commit()
        app_id = application.id
        new = Suggestion(
            user_id=user_id,
            type=SuggestionType.NEW_APPLICATION,
            company="Double",
            job_title="Accept",
            source="api",
            source_key="race-new",
        )
        moved = Suggestion(
            user_id=user_id,
            type=SuggestionType.STATUS_CHANGE,
            proposed_status=ApplicationStatus.INTERVIEWING,
            company="Acme",
            job_title="Developer",
            source="api",
            source_key="race-change",
            application_id=app_id,
        )
        setup.add_all([new, moved])
        setup.commit()
        ids = {"new": new.id, "change": moved.id}
    finally:
        setup.close()
    try:
        yield user_id, cookie, app_id, ids
    finally:
        purge(
            # sessions, applications and suggestions cascade
            ("DELETE FROM users WHERE id = :id", {"id": user_id}),
            (
                "DELETE FROM rate_limit_events WHERE key IN (:a, :b)",
                {
                    "a": "account-delete:ip:unknown",
                    "b": f"account-delete:user:{user_id}",
                },
            ),
        )


def request(out, errors, name, cookie, path, json=None, done=None):
    """One real request in its own client; the result lands in out[name]."""
    try:
        with TestClient(app) as c:
            c.cookies.set("session_token", cookie)
            r = c.post(path, json=json)
            out[name] = (r.status_code, r.json() if r.content else None)
    except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted below
        errors.append(f"{name}: {type(e).__name__}: {e}")
    finally:
        if done is not None:
            done.set()


def accept_path(sid):
    return f"{URL}/{sid}/accept"


def hold_after(monkeypatch, name):
    """Replace suggestions_router.<name> with a wrapper that runs it, then holds until released."""
    holding, release = threading.Event(), threading.Event()
    real = getattr(suggestions_router, name)

    def run_then_hold(*args):
        found = real(*args)
        holding.set()
        assert release.wait(timeout=4)
        return found

    monkeypatch.setattr(suggestions_router, name, run_then_hold)
    return holding, release


def fetch(model, key):
    db = SessionLocal()
    try:
        row = db.get(model, key)
        if row is not None:
            db.expunge(row)
        return row
    finally:
        db.close()


def count_apps(user_id, **filters):
    db = SessionLocal()
    try:
        return db.query(JobApplication).filter_by(created_by=user_id, **filters).count()
    finally:
        db.close()


def test_parallel_double_accept_creates_one_application(account, monkeypatch):
    user_id, cookie, _, ids = account
    # Both requests read the suggestion (step 1) before either takes a lock, so only the re-check
    # on the locked row can stop the second one.
    barrier = threading.Barrier(2)
    real = suggestions_router._lock_user

    def lock_after_both_read(db, uid, *rest):
        barrier.wait(timeout=10)
        return real(db, uid, *rest)

    monkeypatch.setattr(suggestions_router, "_lock_user", lock_after_both_read)
    out, errors = {}, []
    path = accept_path(ids["new"])
    join_all(
        [spawn(request, out, errors, n, cookie, path) for n in ("a", "b")], timeout=60
    )
    assert not errors, errors
    assert sorted(code for code, _ in out.values()) == [200, 409], out
    assert count_apps(user_id, company="Double", job_name="Accept") == 1
    assert fetch(Suggestion, ids["new"]).status == SuggestionStatus.ACCEPTED


def test_parallel_accepts_of_the_same_job_create_one_application(account, monkeypatch):
    user_id, cookie, _, _ = account
    url = "https://jobs.example.com/view/race"
    setup = SessionLocal()
    try:
        rows = [
            Suggestion(
                user_id=user_id,
                type=SuggestionType.NEW_APPLICATION,
                company="Same",
                job_title="Job",
                job_url=url,
                job_url_key=job_url.key(url),
                source="api",
                source_key=f"same-{n}",
            )
            for n in (1, 2)
        ]
        setup.add_all(rows)
        setup.commit()
        sids = [r.id for r in rows]
    finally:
        setup.close()
    # Both read their suggestion before either locks the user row, and both look for the job
    # before either commits, unless the user-row lock makes the second one wait first. A broken
    # barrier (the waiter never got there) is fine: that is the serialized, correct case.
    start, looked = threading.Barrier(2), threading.Barrier(2)
    real_lock = suggestions_router._lock_user
    real_tracked = suggestions_router.tracked_application

    def lock_after_both_read(db, uid, *rest):
        start.wait(timeout=10)
        return real_lock(db, uid, *rest)

    def look_then_wait(*args):
        found = real_tracked(*args)
        try:
            looked.wait(timeout=1)
        except threading.BrokenBarrierError:
            pass
        return found

    monkeypatch.setattr(suggestions_router, "_lock_user", lock_after_both_read)
    monkeypatch.setattr(suggestions_router, "tracked_application", look_then_wait)
    out, errors = {}, []
    join_all(
        [
            spawn(request, out, errors, str(i), cookie, accept_path(sid))
            for i, sid in enumerate(sids)
        ],
        timeout=60,
    )
    assert not errors, errors
    assert [code for code, _ in out.values()] == [200, 200], out
    assert count_apps(user_id, company="Same", job_name="Job") == 1
    assert sorted(body["already_tracked"] for _, body in out.values()) == [False, True]


def test_parallel_accepts_of_punctuation_variants_create_one_application(
    account, monkeypatch
):
    """Accepts of "X, Inc" and "X, Inc." (no URL): one job. Names are read after the user-row
    lock, so the second accept sees the first's card; read before the lock, both would create
    one."""
    user_id, cookie, _, _ = account
    setup = SessionLocal()
    try:
        rows = [
            Suggestion(
                user_id=user_id,
                type=SuggestionType.NEW_APPLICATION,
                company=company,
                job_title="Job",
                source="api",
                source_key=f"variant-{n}",
            )
            for n, company in enumerate(("X, Inc", "X, Inc."))
        ]
        setup.add_all(rows)
        setup.commit()
        sids = [r.id for r in rows]
    finally:
        setup.close()
    start, looked = threading.Barrier(2), threading.Barrier(2)
    real_lock = suggestions_router._lock_user
    real_tracked = suggestions_router.tracked_application

    def lock_after_both_read(db, uid, *rest):
        start.wait(timeout=10)
        return real_lock(db, uid, *rest)

    def look_then_wait(*args):
        found = real_tracked(*args)
        try:
            looked.wait(timeout=1)
        except threading.BrokenBarrierError:
            pass
        return found

    monkeypatch.setattr(suggestions_router, "_lock_user", lock_after_both_read)
    monkeypatch.setattr(suggestions_router, "tracked_application", look_then_wait)
    out, errors = {}, []
    join_all(
        [
            spawn(request, out, errors, str(i), cookie, accept_path(sid))
            for i, sid in enumerate(sids)
        ],
        timeout=60,
    )
    assert not errors, errors
    assert [code for code, _ in out.values()] == [200, 200], out
    db = SessionLocal()
    try:
        made = (
            db.query(JobApplication)
            .filter(
                JobApplication.created_by == user_id,
                JobApplication.company.in_(["X, Inc", "X, Inc."]),
            )
            .count()
        )
    finally:
        db.close()
    assert made == 1
    assert sorted(body["already_tracked"] for _, body in out.values()) == [False, True]


def test_account_delete_waits_for_an_accept_holding_the_user_row(account, monkeypatch):
    user_id, cookie, _, ids = account
    holding, release = hold_after(monkeypatch, "_lock_user")
    out, errors = {}, []
    deleted = threading.Event()
    threads = [spawn(request, out, errors, "accept", cookie, accept_path(ids["new"]))]
    try:
        assert holding.wait(timeout=10)
        threads.append(
            spawn(
                request,
                out,
                errors,
                "delete",
                cookie,
                "/api/v1/account/delete",
                {"password": USER_PASSWORD},
                deleted,
            )
        )
        wait_for_lock_waiter(done=deleted)
        delete_waited = not deleted.is_set()
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    assert out["accept"][0] == 200, out
    assert out["delete"][0] == 204, out
    assert delete_waited  # queued on the user row behind the accept's KEY SHARE
    assert fetch(User, user_id) is None
    assert count_apps(user_id) == 0


def test_accept_waiting_on_an_account_delete_is_401(account):
    """The delete holds the user row first (a side connection stands in for it), then deletes the
    account. The accept already read its suggestion; its user-row lock finds no row: 401."""
    user_id, cookie, _, ids = account
    out, errors = {}, []
    done = threading.Event()
    holder = SessionLocal()
    try:
        holder.execute(
            text("SELECT id FROM users WHERE id = :id FOR UPDATE"), {"id": user_id}
        )
        t = spawn(
            request, out, errors, "accept", cookie, accept_path(ids["new"]), None, done
        )
        wait_for_lock_waiter(done=done)
        blocked = not done.is_set()
        holder.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
        holder.commit()
    finally:
        holder.close()  # releases the lock even if an assert fails
    join_all([t], timeout=60)
    assert not errors, errors
    assert blocked
    assert out["accept"] == (401, {"detail": "Not authenticated"})


def delete_application(errors, app_id, done=None):
    db = SessionLocal()
    try:
        db.execute(text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id})
        db.commit()
    except Exception as e:  # noqa: BLE001 - asserted below
        errors.append(f"delete: {type(e).__name__}")
    finally:
        db.close()
        if done is not None:
            done.set()


def test_application_delete_first_then_accept_is_404(account):
    _, cookie, app_id, ids = account
    out, errors = {}, []
    done = threading.Event()
    holder = SessionLocal()
    try:
        # Uncommitted: the application row and (through SET NULL) the suggestion row are locked.
        holder.execute(
            text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id}
        )
        path = accept_path(ids["change"])
        t = spawn(request, out, errors, "accept", cookie, path, None, done)
        wait_for_lock_waiter(done=done)
        blocked = not done.is_set()
        holder.commit()
    finally:
        holder.close()
    join_all([t], timeout=60)
    assert not errors, errors
    assert blocked
    assert out["accept"] == (404, {"detail": "Application not found."})
    row = fetch(Suggestion, ids["change"])
    assert (row.status, row.application_id) == (SuggestionStatus.PENDING, None)


def test_application_delete_waits_for_an_accept_then_succeeds(account, monkeypatch):
    _, cookie, app_id, ids = account
    # Held inside step 5: the application (FOR NO KEY UPDATE) and the suggestion (FOR UPDATE) are
    # locked. The delete queues on the application row and never holds the suggestion first.
    holding, release = hold_after(monkeypatch, "apply_update")
    out, errors = {}, []
    deleted = threading.Event()
    threads = [
        spawn(request, out, errors, "accept", cookie, accept_path(ids["change"]))
    ]
    try:
        assert holding.wait(timeout=10)
        threads.append(spawn(delete_application, errors, app_id, deleted))
        wait_for_lock_waiter(done=deleted)
        delete_waited = not deleted.is_set()
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    assert out["accept"][0] == 200, out
    assert delete_waited
    assert fetch(JobApplication, app_id) is None
    row = fetch(Suggestion, ids["change"])
    # Accepted before the delete; SET NULL then cleared both links.
    assert row.status == SuggestionStatus.ACCEPTED
    assert (row.application_id, row.accepted_application_id) == (None, None)


def test_accept_reads_its_answer_before_a_queued_account_delete_runs(
    account, monkeypatch
):
    """The delete queues on the user row behind the accept. The accept reads the row it returns
    while it still holds the lock: if it committed first, the delete would cascade the suggestion
    away and the read would find nothing (a 500)."""
    user_id, cookie, _, ids = account
    holding, release = hold_after(monkeypatch, "_lock_user")
    deleted = threading.Event()
    real_item = suggestions_router._item

    def item_after_delete(*args):
        # Gives a delete that is no longer blocked the time to finish before the read.
        deleted.wait(timeout=1)
        return real_item(*args)

    monkeypatch.setattr(suggestions_router, "_item", item_after_delete)
    out, errors = {}, []
    threads = [spawn(request, out, errors, "accept", cookie, accept_path(ids["new"]))]
    try:
        assert holding.wait(timeout=10)
        threads.append(
            spawn(
                request,
                out,
                errors,
                "delete",
                cookie,
                "/api/v1/account/delete",
                {"password": USER_PASSWORD},
                deleted,
            )
        )
        wait_for_lock_waiter(done=deleted)
    finally:
        release.set()
    join_all(threads, timeout=60)
    assert not errors, errors
    assert out["accept"][0] == 200, out
    assert out["accept"][1]["status"] == "accepted"
    assert out["delete"][0] == 204, out
    assert fetch(User, user_id) is None

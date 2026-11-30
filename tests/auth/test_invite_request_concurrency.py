"""Invite request races on real connections: committed rows, cleaned up in `purge`.
Secrets are wrapped and checks on them reduced to booleans, as in test_invite_requests.py.
Status takes no lock to read; these tests pin that it never waits on an approve and never answers
expired during one."""

import threading
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import config
from app.auth import invites
from app.auth.models import InviteCode, InviteRequest
from app.auth.models import Session as SessionModel
from app.auth.security import hash_password, hash_session_token
from app.database import SessionLocal
from app.main import app
from app.users.models import User
from tests.auth.test_invite_requests import (
    ADMIN,
    STATUS,
    Secret,
    make_request,
    state_of,
)
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.conftest import USER_PASSWORD

LOCK_ROW = text("SELECT id FROM invite_requests WHERE id = :id FOR UPDATE")


@pytest.fixture
def committed(monkeypatch):
    """A committed admin with a session, and cleanup of everything these tests commit."""
    for name in ("ADMIN_INVITE_IP_LIMIT", "ADMIN_INVITE_USER_LIMIT", "INVITE_REQUEST_STATUS_IP_LIMIT"):
        monkeypatch.setattr(config, name, 10_000)
    email = f"admin-{uuid.uuid4().hex[:8]}@example.com"
    monkeypatch.setattr(config, "ADMIN_EMAILS", frozenset({email}))
    token = uuid.uuid4().hex
    db = SessionLocal()
    now = datetime.now(timezone.utc)
    user = User(email=email, password_hash=hash_password(USER_PASSWORD), account_name="A")
    db.add(user)
    db.commit()
    user_id = user.id
    db.add(SessionModel(token_hash=hash_session_token(token), user_id=user_id, created_at=now,
                        expires_at=now + timedelta(days=1)))
    db.commit()
    db.close()
    yield token
    purge(
        ("DELETE FROM invite_requests", {}),
        ("DELETE FROM invite_codes", {}),
        ("DELETE FROM users WHERE id = :id", {"id": user_id}),
        (("DELETE FROM rate_limit_events WHERE key IN ('admin-invite:ip:unknown', "
          "'invite-request-status:ip:unknown', :k)"), {"k": f"admin-invite:user:{user_id}"}),
    )


def committed_request(status="pending") -> tuple[int, Secret, Secret | None]:
    db = SessionLocal()
    try:
        row, token, code = make_request(db, status)
        return row.id, token, code
    finally:
        db.close()


def totals() -> tuple[list, int]:
    """([(status, has an invite)], number of invites)."""
    db = SessionLocal()
    try:
        rows = [(r.status.value, r.invite_id is not None) for r in db.query(InviteRequest)]
        return rows, db.query(InviteCode).count()
    finally:
        db.close()


def send(results, errors, name, admin_token, method, url, body=None):
    try:
        with TestClient(app) as c:
            if admin_token:
                c.cookies.set("session_token", admin_token)
            results[name] = c.request(method, url, json=body)
    except Exception as e:  # noqa: BLE001 - a thread would swallow it; asserted by the caller
        errors.append(type(e).__name__)  # the name only: a message could carry parameters


def test_two_concurrent_status_calls_both_get_the_code(committed):
    request_id, token, code = committed_request("approved")
    holder = SessionLocal()
    results, errors = {}, []
    try:
        holder.execute(LOCK_ROW, {"id": request_id})
        body = {"token": str(token)}
        threads = [spawn(send, results, errors, n, None, "POST", STATUS, body) for n in ("a", "b")]
        wait_for_lock_waiter()  # both wait at the conditional revealed_at UPDATE
        holder.rollback()
        join_all(threads, timeout=15)
        assert not errors, errors
        states = [state_of(r) for r in results.values()]
        assert states == [(200, "approved", True)] * 2
        right_code = [r.json().get("code") == code for r in results.values()]
        assert right_code == [True, True]
        with SessionLocal() as db:
            row = db.get(InviteRequest, request_id)
            kept, first_view = row.code_plain is not None, row.revealed_at is not None
        assert kept and first_view
    finally:
        holder.rollback()
        holder.close()


def test_status_during_an_uncommitted_approve_answers_pending_without_waiting_then_the_code(committed):
    request_id, token, _ = committed_request("pending")
    holder = SessionLocal()
    results, errors = {}, []
    body = {"token": str(token)}
    try:
        holder.execute(LOCK_ROW, {"id": request_id})
        invite, display = invites.create(holder, f"Request #{request_id}", timedelta(days=14), commit=False)
        code = Secret(display)
        holder.execute(
            text("UPDATE invite_requests SET status = 'approved', invite_id = :i, code_plain = :c WHERE id = :id"),
            {"i": invite.id, "c": code, "id": request_id},
        )
        t = spawn(send, results, errors, "during", None, "POST", STATUS, body)
        join_all([t], timeout=3)  # it must not wait on the lock
        assert not errors, errors
        assert state_of(results["during"]) == (200, "pending", False)
        holder.commit()
        send(results, errors, "after", None, "POST", STATUS, body)
        send(results, errors, "again", None, "POST", STATUS, body)
        assert not errors, errors
        for name in ("after", "again"):
            assert state_of(results[name]) == (200, "approved", True)
            right_code = results[name].json()["code"] == code
            assert right_code
    finally:
        holder.rollback()
        holder.close()


def test_status_racing_a_real_approve_answers_pending_or_the_code(committed):
    request_id, token, _ = committed_request("pending")
    results, errors = {}, []
    seen: dict[str, list] = {}
    done = threading.Event()
    body = {"token": str(token)}

    def approver():
        try:
            send(results, errors, "approve", committed, "POST", f"{ADMIN}/{request_id}/approve",
                 {"password": USER_PASSWORD})
        finally:
            done.set()

    def poller(name):
        try:
            with TestClient(app) as c:
                for _ in range(500):
                    finished = done.is_set()
                    r = c.post(STATUS, json=body)
                    seen.setdefault(name, []).append((state_of(r), r.json().get("code")))
                    if finished:
                        break
        except Exception as e:  # noqa: BLE001
            errors.append(type(e).__name__)

    threads = [spawn(approver)] + [spawn(poller, n) for n in ("p1", "p2", "p3")]
    join_all(threads, timeout=60)
    assert not errors, errors
    assert results["approve"].status_code == 201
    approve_code = results["approve"].json()["code"]
    assert totals() == ([("approved", True)], 1)
    allowed = {(200, "pending", False), (200, "approved", True)}
    assert all(state in allowed for calls in seen.values() for state, _ in calls)
    assert all(code == approve_code for calls in seen.values() for state, code in calls if state[2])
    assert all(calls[-1][0] == (200, "approved", True) for calls in seen.values())


def test_two_concurrent_approves_make_one_invite(committed):
    request_id, _, _ = committed_request()
    holder = SessionLocal()
    results, errors = {}, []
    try:
        holder.execute(LOCK_ROW, {"id": request_id})
        url = f"{ADMIN}/{request_id}/approve"
        threads = [
            spawn(send, results, errors, n, committed, "POST", url, {"password": USER_PASSWORD})
            for n in ("a", "b")
        ]
        wait_for_lock_waiter()
        holder.rollback()
        join_all(threads, timeout=30)
        assert not errors, errors
        assert sorted(r.status_code for r in results.values()) == [201, 409]
        assert totals() == ([("approved", True)], 1)
    finally:
        holder.rollback()
        holder.close()


@pytest.mark.parametrize("first", ["approve", "delete"])
def test_approve_against_delete_leaves_no_orphan(committed, first):
    request_id, _, _ = committed_request()
    holder = SessionLocal()
    results, errors = {}, []
    calls = {
        "approve": ("POST", f"{ADMIN}/{request_id}/approve", {"password": USER_PASSWORD}),
        "delete": ("DELETE", f"{ADMIN}/{request_id}"),
    }
    second = "delete" if first == "approve" else "approve"
    try:
        holder.execute(LOCK_ROW, {"id": request_id})
        a = spawn(send, results, errors, first, committed, *calls[first])
        wait_for_lock_waiter()  # `first` is queued on the row before `second` starts
        b = spawn(send, results, errors, second, committed, *calls[second])
        b.join(1.0)
        holder.rollback()
        join_all([a, b], timeout=30)
        assert not errors, errors
        assert results["delete"].status_code == 204
        approved = results["approve"].status_code
        rows, invite_count = totals()
        assert rows == []
        assert (approved, invite_count) in ((201, 1), (404, 0))
    finally:
        holder.rollback()
        holder.close()

import hashlib
import re
import unicodedata
from datetime import timedelta

import pytest

from app import admin
from app.auth import invites
from app.auth.models import InviteCode
from app.users.models import User
from app.users.schemas import UserLogin
from tests.conftest import create_invite

CODE_RE = r"TLN-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}"


def code_from(out):
    found = re.findall(CODE_RE, out)
    assert len(found) == 1, out  # printed exactly once
    return found[0]


def test_create_prints_one_code_and_stores_only_its_hash(db, capsys):
    assert admin.run(db, ["create-invite", "--note", "for Ana"]) == 0
    out = capsys.readouterr().out
    code = code_from(out)
    row = db.query(InviteCode).one()
    assert row.code_hash == invites.hash_code(invites.normalize(code))
    assert row.note == "for Ana"
    assert row.used_at is None
    assert code not in str(row.__dict__)
    assert timedelta(days=13, hours=23) < row.expires_at - row.created_at <= timedelta(days=14)


def test_create_respects_expires_in(db, capsys):
    assert admin.run(db, ["create-invite", "--expires-in", "2h"]) == 0
    row = db.query(InviteCode).one()
    assert row.expires_at - row.created_at == timedelta(hours=2)


def test_list_shows_status_and_no_secrets(db, user, capsys):
    unused = create_invite(db, note="n-unused")
    used = create_invite(db, note="n-used", used_by=user)
    expired = create_invite(db, expires_in=timedelta(seconds=-1), note="n-expired")
    assert admin.run(db, ["list-invites"]) == 0
    out = capsys.readouterr().out
    lines = {line.split("\t")[-1]: line.split("\t")[1] for line in out.splitlines()[1:]}
    assert lines == {"n-unused": "unused", "n-used": "used", "n-expired": "expired"}
    for code in (unused, used, expired):
        assert code not in out and invites.normalize(code) not in out
    for row in db.query(InviteCode):
        assert row.code_hash not in out


def _rows(capsys):
    lines = capsys.readouterr().out.splitlines()
    return lines[0], [line.split("\t") for line in lines[1:]]


def test_list_header_is_exact(db, capsys):
    assert admin.run(db, ["list-invites"]) == 0
    header, rows = _rows(capsys)
    assert header == "id\tstatus\tcreated\texpires\tused\taccount\tnote"
    assert rows == []


def test_list_used_invite_shows_when_and_who_with_empty_note(db, user, capsys):
    create_invite(db, used_by=user)
    admin.run(db, ["list-invites"])
    _, [row] = _rows(capsys)
    assert row[1] == "used"
    assert datetime.fromisoformat(row[4]) == db.query(InviteCode).one().used_at
    assert row[5] == "Test User"
    assert row[6] == ""


def test_list_shows_deleted_for_a_deleted_account(db, users, capsys):
    create_invite(db, used_by=users[1])
    db.delete(users[1])
    db.commit()
    admin.run(db, ["list-invites"])
    _, [row] = _rows(capsys)
    assert row[4] != ""
    assert row[5] == "(deleted)"


def test_list_unused_invite_has_empty_used_and_account(db, capsys):
    create_invite(db, note="n")
    admin.run(db, ["list-invites"])
    _, [row] = _rows(capsys)
    assert row[4] == "" and row[5] == "" and row[6] == "n"


def test_list_never_prints_email_or_code_material(db, user, capsys):
    code = create_invite(db, used_by=user)
    admin.run(db, ["list-invites"])
    out = capsys.readouterr().out
    assert user.email not in out
    assert code not in out and invites.normalize(code) not in out
    assert db.query(InviteCode).one().code_hash not in out


def test_revoke_deletes_unused(db, capsys):
    create_invite(db)
    row = db.query(InviteCode).one()
    assert admin.run(db, ["revoke-invite", str(row.id)]) == 0
    assert db.query(InviteCode).count() == 0


def test_revoke_refuses_used(db, user, capsys):
    create_invite(db, used_by=user)
    row = db.query(InviteCode).one()
    assert admin.run(db, ["revoke-invite", str(row.id)]) == 1
    assert "refusing" in capsys.readouterr().err
    assert db.query(InviteCode).count() == 1


def test_revoke_unknown_id_fails(db, capsys):
    assert admin.run(db, ["revoke-invite", "999999"]) == 1
    assert "no invite" in capsys.readouterr().err


@pytest.mark.parametrize("value", ["0d", "0h", "-1d", "5m", "abc", "", "366d", "9000h", "99999999999999d"])
def test_bad_expires_in_fails_cleanly(db, capsys, value):
    with pytest.raises(SystemExit) as exc:
        admin.run(db, ["create-invite", "--expires-in", value])
    assert exc.value.code == 2
    assert capsys.readouterr().err.strip()
    assert db.query(InviteCode).count() == 0


@pytest.mark.parametrize("value", ["1h", "365d", "8760h"])
def test_expires_in_bounds_accepted(value):
    assert admin.parse_expires_in(value) <= timedelta(days=365)


def test_cli_runs_as_a_real_process_and_creates_a_code(db):
    """Unlike run(), a fresh interpreter imports only what app.admin imports: a missing
    model import (the FK to users) only shows up here."""
    import os
    import subprocess
    import sys

    from app.database import SessionLocal

    env = {**os.environ}
    note = "subprocess-test"
    row = None
    revoked = None
    try:
        out = subprocess.run(
            [sys.executable, "-m", "app.admin", "create-invite", "--note", note],
            capture_output=True, text=True, env=env, check=False,
        )
        assert out.returncode == 0, out.stderr
        code = code_from(out.stdout)
        db.expire_all()
        row = db.query(InviteCode).filter_by(note=note).one()
        assert row.code_hash == invites.hash_code(invites.normalize(code))
    finally:
        if row is not None:
            revoked = subprocess.run(
                [sys.executable, "-m", "app.admin", "revoke-invite", str(row.id)],
                capture_output=True, text=True, env=env, check=False,
            )
        # The subprocess committed for real, outside the test's rolled-back transaction.
        # Remove anything left (failed revoke, or a failure before row was set) so later
        # tests that expect an empty invite_codes table are not broken.
        cleanup = SessionLocal()
        try:
            cleanup.query(InviteCode).filter_by(note=note).delete()
            cleanup.commit()
        finally:
            cleanup.close()
    # Outside finally, so a failure above is reported instead of masked.
    assert revoked.returncode == 0, revoked.stderr


# --- purge: old rate_limit_events and expired sessions ---

from datetime import datetime, timezone

from sqlalchemy import text

from app import config
from app.auth import rate_limit
from app.auth.models import (
    ApiToken,
    InviteRequest,
    InviteRequestStatus,
    PasswordResetToken,
    RateLimitEvent,
)
from app.auth.models import Session as SessionModel

NOW = datetime(2026, 11, 9, 12, 0, tzinfo=timezone.utc)
LONGEST = config.MAX_WINDOW_SECONDS  # the fixed purge cutoff (7 days), not the env windows


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(rate_limit, "utcnow", lambda: NOW)
    return NOW


def add_events(db, *ages_seconds):
    for age in ages_seconds:
        db.add(RateLimitEvent(key="k", created_at=NOW - timedelta(seconds=age)))
    db.commit()


def event_ages(db):
    return sorted(int((NOW - r.created_at).total_seconds()) for r in db.query(RateLimitEvent))


def test_purge_on_empty_tables(db, clock, capsys):
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip() == (
        "Purged 0 rate_limit_events, 0 sessions, 0 password_reset_tokens, 0 invite_requests, 0 api_tokens, 0 suggestions"
    )


def test_purge_removes_events_older_than_the_longest_window_only(db, clock, capsys):
    # LONGEST is exactly the edge: the limiter's own prune uses <=, so purge does too.
    add_events(db, 10, LONGEST - 1, LONGEST, LONGEST + 1, LONGEST * 2)
    assert admin.run(db, ["purge"]) == 0
    assert "Purged 3 rate_limit_events" in capsys.readouterr().out
    assert event_ages(db) == [10, LONGEST - 1]


def test_purge_keeps_six_days_deletes_older_than_seven(db, clock):
    day = 24 * 3600
    add_events(db, 6 * day, 7 * day, 7 * day + 1)
    admin.run(db, ["purge"])
    assert event_ages(db) == [6 * day]


def test_purge_ignores_the_env_windows(db, clock, monkeypatch):
    # The purge workflow does not see the API's env; its cutoff must not depend on it.
    monkeypatch.setattr(config, "LOGIN_EMAIL_WINDOW_SECONDS", 7200)
    add_events(db, 7201)
    admin.run(db, ["purge"])
    assert event_ages(db) == [7201]


def test_purge_removes_old_events_of_every_token_key_family_and_keeps_recent_ones(db, clock, capsys):
    # The purge goes by age only, never by key prefix: token keys need no purge code of their own.
    def families(n):
        return [f"token-create:user:{n}", f"token-create:ip:203.0.113.{n}", f"token:{n}", f"token-auth:ip:203.0.113.{n}",
                f"export:user:{n}"]

    old, recent = timedelta(seconds=LONGEST + 1), timedelta(days=6)
    db.add_all(
        [RateLimitEvent(key=k, created_at=NOW - old) for k in families(1)]
        + [RateLimitEvent(key=k, created_at=NOW - recent) for k in families(2)]
    )
    db.commit()
    assert admin.run(db, ["purge"]) == 0
    assert "Purged 5 rate_limit_events" in capsys.readouterr().out
    assert sorted(r.key for r in db.query(RateLimitEvent)) == sorted(families(2))


def test_purge_removes_expired_sessions_only(db, clock, user, capsys):
    for token, delta in [("live", timedelta(days=1)), ("edge", timedelta(0)),
                         ("dead-1", timedelta(seconds=-1)), ("dead-2", timedelta(days=-30))]:
        db.add(SessionModel(token_hash=token, user_id=user.id, created_at=NOW - timedelta(days=31), expires_at=NOW + delta))
    db.commit()
    assert admin.run(db, ["purge"]) == 0
    # expires_at <= now is expired, as get_current_user treats it
    assert "Purged 0 rate_limit_events, 3 sessions" in capsys.readouterr().out
    assert [r.token_hash for r in db.query(SessionModel)] == ["live"]


def test_purge_larger_than_one_batch_commits_per_batch(db, clock, monkeypatch, capsys):
    monkeypatch.setattr(admin, "BATCH_SIZE", 2)
    add_events(db, *([LONGEST + 5] * 5), 10)
    commits = []
    real_commit = db.commit
    monkeypatch.setattr(db, "commit", lambda: (commits.append(1), real_commit())[1])
    assert admin.run(db, ["purge"]) == 0
    assert "Purged 5 rate_limit_events" in capsys.readouterr().out
    assert event_ages(db) == [10]
    assert len(commits) >= 3  # 2 + 2 + 1, not one big transaction


def test_purge_exact_multiple_of_batch_size_terminates(db, clock, monkeypatch, capsys):
    monkeypatch.setattr(admin, "BATCH_SIZE", 2)
    add_events(db, LONGEST + 5, LONGEST + 5, LONGEST + 5, LONGEST + 5)
    assert admin.run(db, ["purge"]) == 0
    assert "Purged 4 rate_limit_events" in capsys.readouterr().out


def test_purge_skips_a_row_another_transaction_holds_and_does_not_wait(monkeypatch, capsys):
    """Real connections: a locked row is left for the next run; purge never blocks on it."""
    from app.database import SessionLocal, engine

    monkeypatch.setattr(rate_limit, "utcnow", lambda: datetime.now(timezone.utc))
    holder = engine.connect()
    cleanup = SessionLocal()
    try:
        old = datetime.now(timezone.utc) - timedelta(seconds=LONGEST + 60)
        cleanup.add_all([RateLimitEvent(key="purge-lock-test", created_at=old) for _ in range(3)])
        cleanup.commit()
        tx = holder.begin()
        holder.execute(text(
            "SELECT id FROM rate_limit_events WHERE key = 'purge-lock-test' ORDER BY id LIMIT 1 FOR UPDATE"
        ))
        worker = SessionLocal()
        try:
            assert admin.run(worker, ["purge"]) == 0  # conftest sets a 5s lock_timeout: a wait would raise
        finally:
            worker.close()
        assert "Purged 2 rate_limit_events" in capsys.readouterr().out
        tx.rollback()
        left = cleanup.query(RateLimitEvent).filter_by(key="purge-lock-test").count()
        assert left == 1
    finally:
        holder.close()
        cleanup.rollback()
        cleanup.query(RateLimitEvent).filter_by(key="purge-lock-test").delete()
        cleanup.commit()
        cleanup.close()


def test_purge_runs_as_a_real_process():
    import os
    import subprocess
    import sys

    from app.database import SessionLocal

    cleanup = SessionLocal()
    try:
        old = datetime.now(timezone.utc) - timedelta(seconds=LONGEST + 60)
        cleanup.add(RateLimitEvent(key="purge-proc-test", created_at=old))
        cleanup.commit()
        out = subprocess.run(
            [sys.executable, "-m", "app.admin", "purge"], capture_output=True, text=True, env={**os.environ}, check=False,
        )
        assert out.returncode == 0, out.stderr
        assert re.fullmatch(r"Purged \d+ rate_limit_events, \d+ sessions, \d+ password_reset_tokens, \d+ invite_requests, \d+ api_tokens, \d+ suggestions", out.stdout.strip()), out.stdout
        assert cleanup.query(RateLimitEvent).filter_by(key="purge-proc-test").count() == 0
    finally:
        cleanup.rollback()
        cleanup.query(RateLimitEvent).filter_by(key="purge-proc-test").delete()
        cleanup.commit()
        cleanup.close()


# --- purge: old password_reset_tokens ---

def add_reset_token(db, user_id, name, age, expires_in, used=False):
    created = NOW - age
    db.add(PasswordResetToken(user_id=user_id, token_hash=name, created_at=created,
                              expires_at=NOW + expires_in, used_at=created if used else None))
    db.commit()


def test_purge_removes_used_and_expired_reset_tokens_older_than_seven_days(db, clock, user, capsys):
    week, second, day = timedelta(days=7), timedelta(seconds=1), timedelta(days=1)
    add_reset_token(db, user.id, "used-old", week, -day, used=True)
    add_reset_token(db, user.id, "expired-old", week + second, -day)
    add_reset_token(db, user.id, "live-old", week * 2, day)  # unused and unexpired: kept
    add_reset_token(db, user.id, "used-recent", week - second, -day, used=True)
    add_reset_token(db, user.id, "expired-recent", day * 2, -day)
    assert admin.run(db, ["purge"]) == 0
    out = capsys.readouterr().out
    assert "0 sessions, 2 password_reset_tokens" in out
    left = {r.token_hash for r in db.query(PasswordResetToken)}
    assert left == {"live-old", "used-recent", "expired-recent"}


# --- create-reset-link ---

LINK_RE = r"/reset#([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])"


def run_reset_cli(db, capsys, email):
    """Run the command and consume its output at once, so a failing assert cannot re-print it."""
    code = admin.run(db, ["create-reset-link", email])
    captured = capsys.readouterr()
    return code, captured.out, captured.err


@pytest.mark.parametrize("is_admin", [False, True])
def test_create_reset_link_prints_the_path_once_and_stores_only_the_hash(db, user, capsys, monkeypatch, is_admin):
    monkeypatch.setattr(config, "ADMIN_EMAILS", frozenset({user.email} if is_admin else ()))
    code, out, err = run_reset_cli(db, capsys, f"  {user.email.upper()} ")
    assert code == 0 and not err
    found = re.findall(LINK_RE, out)
    count = len(found)
    assert count == 1
    row = db.query(PasswordResetToken).one()
    stored_hash = row.token_hash == hashlib.sha256(found[0].encode()).hexdigest()
    assert stored_hash
    times_shown = out.count(found[0])
    assert times_shown == 1
    assert (row.user_id, row.created_by, row.used_at) == (user.id, None, None)
    assert row.expires_at - row.created_at == timedelta(hours=24)
    header = out.splitlines()[0] == f"Reset link for 'Test User' expires {row.expires_at.isoformat()}"
    assert header
    labelled = out.splitlines()[1].startswith("Path (shown once, not stored): /reset#")
    assert labelled


def test_create_reset_link_unknown_email_exits_1(db, capsys):
    code, out, err = run_reset_cli(db, capsys, "nobody@example.com")
    assert code == 1 and not out
    assert "no account" in err
    assert db.query(PasswordResetToken).count() == 0


def test_create_reset_link_prints_an_account_name_with_escape_codes_escaped(db, user, capsys):
    user.account_name = "Evil\x1b[2J\x1b]0;pwn\x07"
    db.commit()
    code, out, _ = run_reset_cli(db, capsys, user.email)
    assert code == 0
    assert "\x1b" not in out and "\x07" not in out  # the raw control bytes
    assert "'Evil\\x1b[2J\\x1b]0;pwn\\x07'" in out  # their escaped text


def test_create_reset_link_finds_an_internationalized_email_in_any_unicode_form(db, capsys):
    stored = UserLogin(email="josé@exämple.ph", password="x").email  # what signup would store
    assert unicodedata.is_normalized("NFC", stored)
    db.add(User(email=stored, password_hash="x", account_name="José"))
    db.commit()
    decomposed_upper = unicodedata.normalize("NFD", "  JOSÉ@EXÄMPLE.PH ")
    assert decomposed_upper != stored.upper()
    code, _, err = run_reset_cli(db, capsys, decomposed_upper)
    assert code == 0 and not err
    assert db.query(PasswordResetToken).count() == 1


@pytest.mark.parametrize("email", ["not-an-email", "", "   ", "a@b@c"])
def test_create_reset_link_rejects_an_invalid_email(db, capsys, email):
    code, out, err = run_reset_cli(db, capsys, email)
    assert code == 1 and not out
    assert err.strip() == "invalid email"
    assert db.query(PasswordResetToken).count() == 0


# --- purge: invite requests ---

def add_request(db, name, age, status="pending", code=None, expires_in=None, used=False):
    """`expires_in` (from NOW) makes an invite; `code` without it is a revoked one (no invite)."""
    invite_id = None
    if expires_in is not None:
        invite = InviteCode(code_hash=f"hash-{name}", created_at=NOW - age, expires_at=NOW + expires_in,
                            used_at=NOW - age if used else None)
        db.add(invite)
        db.flush()
        invite_id = invite.id
    db.add(InviteRequest(contact=name, note="n", status=InviteRequestStatus(status), status_token_hash=name,
                         created_at=NOW - age, invite_id=invite_id, code_plain=code))
    db.commit()


def test_purge_clears_dead_codes_and_deletes_requests_older_than_thirty_days(db, clock, capsys):
    month, second, day = timedelta(days=30), timedelta(seconds=1), timedelta(days=1)
    add_request(db, "pending-old", month)
    add_request(db, "pending-recent", month - second)
    add_request(db, "rejected-old", month + second, status="rejected")
    add_request(db, "revealed-old", month, status="approved", expires_in=day)  # no code: deleted
    add_request(db, "expired-old", month, status="approved", code="c", expires_in=timedelta(0))
    add_request(db, "revoked-old", month, status="approved", code="c")
    add_request(db, "live-old", month * 2, status="approved", code="c", expires_in=second)  # kept
    add_request(db, "expired-recent", day, status="approved", code="c", expires_in=-second)
    add_request(db, "revoked-recent", day, status="approved", code="c")
    add_request(db, "live-recent", day, status="approved", code="c", expires_in=day)
    add_request(db, "used-old", month, status="approved", code="c", expires_in=day, used=True)  # cleared, then deleted
    add_request(db, "used-recent", day, status="approved", code="c", expires_in=day, used=True)  # kept, code cleared
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip().endswith("0 password_reset_tokens, 6 invite_requests, 0 api_tokens, 0 suggestions")
    left = {r.contact: r.code_plain is not None for r in db.query(InviteRequest)}
    assert left == {
        "pending-recent": False, "live-old": True,
        "expired-recent": False, "revoked-recent": False, "live-recent": True, "used-recent": False,
    }
    assert db.query(InviteCode).filter(InviteCode.code_hash == "hash-expired-old").count() == 1


# --- purge: api tokens ---

def add_api_token(db, user_id, name, *, expired_ago=None, revoked_ago=None, expires_in=timedelta(days=60)):
    """`expired_ago` / `revoked_ago` are ages from NOW; otherwise the token expires in `expires_in`."""
    expires = NOW - expired_ago if expired_ago is not None else NOW + expires_in
    db.add(ApiToken(user_id=user_id, name=name, token_hash=f"hash-{name}", last4="abcd",
                    scopes=["export:read"], created_at=NOW - timedelta(days=400), expires_at=expires,
                    revoked_at=NOW - revoked_ago if revoked_ago is not None else None))
    db.commit()


def test_purge_removes_api_tokens_expired_or_revoked_over_thirty_days_ago(db, clock, user, capsys):
    month, second, day = timedelta(days=30), timedelta(seconds=1), timedelta(days=1)
    add_api_token(db, user.id, "expired-old", expired_ago=month)  # exactly 30 days: <= cutoff, deleted
    add_api_token(db, user.id, "expired-older", expired_ago=month + day)
    add_api_token(db, user.id, "revoked-old", revoked_ago=month)
    add_api_token(db, user.id, "revoked-older-far-expiry", revoked_ago=month + second, expires_in=timedelta(days=300))
    add_api_token(db, user.id, "expired-recent", expired_ago=month - second)
    add_api_token(db, user.id, "revoked-recent", revoked_ago=month - second)
    add_api_token(db, user.id, "revoked-29-days-far-expiry", revoked_ago=day * 29, expires_in=timedelta(days=300))
    add_api_token(db, user.id, "active")
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip().endswith("0 invite_requests, 4 api_tokens, 0 suggestions")
    assert {r.name for r in db.query(ApiToken)} == {
        "expired-recent", "revoked-recent", "revoked-29-days-far-expiry", "active",
    }


def test_purge_api_tokens_larger_than_one_batch(db, clock, user, monkeypatch, capsys):
    monkeypatch.setattr(admin, "BATCH_SIZE", 2)
    for i in range(5):
        add_api_token(db, user.id, f"old-{i}", expired_ago=timedelta(days=40))
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip().endswith("5 api_tokens, 0 suggestions")
    assert db.query(ApiToken).count() == 0


# --- purge: suggestions ---

from app.suggestions.models import Suggestion


def add_suggestion(db, user_id, key, status, *, created_ago, decided_ago=None):
    db.add(Suggestion(user_id=user_id, type="new_application", status=status, company="Acme", job_title="Dev",
                      source="api", source_key=key, created_at=NOW - created_ago,
                      decided_at=NOW - decided_ago if decided_ago is not None else None))
    db.commit()


def suggestion_keys(db):
    return {r.source_key for r in db.query(Suggestion)}


@pytest.mark.parametrize(
    ("status", "days", "column"),
    [("dismissed", 90, "decided"), ("accepted", 30, "decided"), ("pending", 60, "created")],
)
def test_purge_removes_suggestions_at_their_cutoff_and_keeps_one_second_newer(db, clock, user, capsys, status, days, column):
    cutoff, second, old = timedelta(days=days), timedelta(seconds=1), timedelta(days=400)
    for key, age in [("edge", cutoff), ("inside", cutoff - second)]:
        if column == "decided":  # created long ago: only decided_at decides
            add_suggestion(db, user.id, key, status, created_ago=old, decided_ago=age)
        else:
            add_suggestion(db, user.id, key, status, created_ago=age)
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip().endswith("0 api_tokens, 1 suggestions")
    assert suggestion_keys(db) == {"inside"}


def test_purge_keeps_a_recent_pending_suggestion_without_decided_at(db, clock, user):
    add_suggestion(db, user.id, "recent-pending", "pending", created_ago=timedelta(days=1))
    admin.run(db, ["purge"])
    assert suggestion_keys(db) == {"recent-pending"}


def test_purge_removes_an_accepted_suggestion_at_31_days_but_keeps_a_dismissed_one(db, clock, user, capsys):
    old, age = timedelta(days=400), timedelta(days=31)
    add_suggestion(db, user.id, "accepted", "accepted", created_ago=old, decided_ago=age)
    add_suggestion(db, user.id, "dismissed", "dismissed", created_ago=old, decided_ago=age)
    assert admin.run(db, ["purge"]) == 0
    assert capsys.readouterr().out.strip().endswith(", 1 suggestions")
    assert suggestion_keys(db) == {"dismissed"}

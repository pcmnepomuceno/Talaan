"""Test fixtures: isolated _test database, migrations once, rollback per test."""

import os
from datetime import datetime, timedelta, timezone

import pytest
from dotenv import load_dotenv
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError

load_dotenv()


def _parse_url(url, source: str) -> URL:
    try:
        return make_url(url)
    except (ArgumentError, ValueError):
        pass  # refused below, outside this block, so the error (it may echo the URL) is never chained
    pytest.exit(f"Refusing to run: {source} is empty or not a database URL", 2)


def _name(n) -> str:
    # make_url can put password text in the database name (`u:pa@SE/CRET@h/db`): hide odd-looking names.
    ok = isinstance(n, str) and n.isprintable() and not any(c in n for c in "@/:?")
    return repr(n) if ok else "'<hidden>'"


def _shown(u: URL) -> str:
    return f"driver {u.drivername}, database {_name(u.database)}"  # never user, password, host, port or query


def require_test_db(url, source: str) -> URL:
    """Abort the run unless the driver would get a database ending in _test (case-sensitive)."""
    parsed = _parse_url(url, source)
    try:
        # What the driver is really given: a ?dbname= query parameter overrides url.database.
        name = parsed.get_dialect()().create_connect_args(parsed)[1].get("dbname")
    except Exception:  # noqa: BLE001 - refused below, outside this block, so the error (it may echo the URL) is never chained
        name = None
    if not (isinstance(name, str) and name.isprintable() and name.endswith("_test")):
        pytest.exit(f"Refusing to run: {source} database {_name(name)} must end in _test ({parsed.drivername})", 2)
    return parsed


_source = "TEST_DATABASE_URL" if os.getenv("TEST_DATABASE_URL") else "DATABASE_URL"
_url = _parse_url(os.getenv(_source, ""), _source)
if not os.getenv("TEST_DATABASE_URL") and _url.database:
    _url = _url.set(database=f"{_url.database}_test")
require_test_db(_url, _source)

# Must be set before any `app` import: app.config reads it at import time, and
# app.database.engine / alembic/env.py both use it.
# A child pytest re-runs this file with this environment; it then uses TEST_DATABASE_URL as is
# instead of appending _test again.
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"] = _url.render_as_string(hide_password=False)
# Minimum bcrypt cost keeps the suite fast; also read by app.config at import.
os.environ["BCRYPT_ROUNDS"] = "4"
# TestClient is plain http: a Secure cookie would never be sent back. Cookie tests patch it.
# Every test connection (app, alembic, helpers) fails fast on a lock wait instead of hanging:
# libpq reads PGOPTIONS at connect. A real-thread test stuck on a row or advisory lock errors
# after 5 seconds.
os.environ["PGOPTIONS"] = "-c lock_timeout=5000 -c statement_timeout=30000"
os.environ["COOKIE_SECURE"] = "false"
os.environ["ALLOWED_ORIGINS"] = "http://localhost:3000"  # the default; a dev .env must not change test results

from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

import app.config as app_config
import app.database as app_database
from alembic import command
from app.auth import invites
from app.auth.models import InviteCode
from app.auth.models import Session as SessionModel
from app.auth.security import hash_password, hash_session_token
from app.database import engine, get_db
from app.main import app
from app.users.models import User

# The guard above checked what conftest computed; this checks what the app and alembic will use.
# They differ if app.config was imported first. create_engine is lazy: nothing has connected yet.
if engine.url != _url:
    pytest.exit(
        "Refusing to run: app.config was imported before tests/conftest.py; app.database.engine "
        f"({_shown(engine.url)}) differs from the URL the tests expect ({_shown(_url)})",
        2,
    )
require_test_db(engine.url, "app.database.engine")

USER_EMAIL = "user@example.com"
USER_PASSWORD = "Str0ng!pass"


def run_alembic(cmd, *args):
    """Run an alembic command after checking, at call time, the two URLs alembic/env.py reads:
    app.database.engine.url (online mode) and app.config.DATABASE_URL (offline mode)."""
    require_test_db(app_database.engine.url, "alembic (app.database.engine)")
    require_test_db(app_config.DATABASE_URL, "alembic (app.config.DATABASE_URL)")
    cmd(Config("alembic.ini"), *args)


@pytest.fixture(scope="session", autouse=True)
def _migrated():
    run_alembic(command.upgrade, "head")


_LEAK_TABLES = ("users", "sessions", "job_applications", "interviews", "invite_codes", "invite_requests", "rate_limit_events")


_LEAK_SQL = " UNION ALL ".join(f"SELECT '{t}', count(*) FROM {t}" for t in _LEAK_TABLES)  # one round trip
_TRUNCATE = "TRUNCATE users, invite_codes, invite_requests, rate_limit_events RESTART IDENTITY CASCADE"


def _stray_rows() -> dict:
    with engine.connect() as conn:
        return {t: n for t, n in conn.execute(text(_LEAK_SQL)) if n}


@pytest.fixture(scope="session", autouse=True)
def _no_stray_rows(_migrated):
    """Normal tests roll back; real-thread tests commit and clean up themselves. Rows left in
    the test DB (a killed run, a leaking test) poison later runs: leftover rate_limit_events
    once made unrelated tests answer 429. Fail before the run, and flag leaks after it.

    To clear them (the test DB only, it holds nothing else):
        docker compose exec db psql -U talaan talaan_test -c \\
          "TRUNCATE users, invite_codes, invite_requests, rate_limit_events RESTART IDENTITY CASCADE"
    """
    fix = f"clear with: {_TRUNCATE} (see _no_stray_rows)"
    before = _stray_rows()
    if before:
        pytest.exit(f"Refusing to run: stray rows in the test database {before}; {fix}", 2)
    yield
    after = _stray_rows()
    if after:
        raise RuntimeError(f"A test left committed rows behind {after}; {fix}")


@pytest.fixture(autouse=True)
def _no_leak_after_test(request):
    """After each test, fail it if it left committed rows behind, and remove them so later tests
    are not poisoned (a leaked rate_limit_events row once broke eight unrelated tests). Autouse
    fixtures are set up before the ones a test asks for, so this teardown runs after theirs (the
    cleanup of the real-thread tests). Tests on the rolled-back `db` fixture never trigger it.
    pytest reports a failing teardown as an error on that test."""
    yield
    stray = _stray_rows()
    if stray:
        # The leak is reported even if the cleanup itself fails (a lock timeout, say).
        try:
            with engine.begin() as conn:
                conn.execute(text(_TRUNCATE))
            outcome = "removed them so later tests are not affected"
        except Exception as e:  # noqa: BLE001 - reported in the message below
            outcome = f"could NOT remove them ({type(e).__name__}: {str(e).splitlines()[0]}); later tests may fail"
        pytest.fail(
            f"{request.node.nodeid} left committed rows behind {stray}; {outcome} "
            "(make its fixture or finally clean up)",
            pytrace=False,
        )


@pytest.fixture
def db():
    conn = engine.connect()
    trans = conn.begin()
    session = Session(bind=conn, join_transaction_mode="create_savepoint")
    yield session
    session.close()
    trans.rollback()
    conn.close()


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def user(db):
    u = User(
        email=USER_EMAIL,
        password_hash=hash_password(USER_PASSWORD),
        account_name="Test User",
    )
    db.add(u)
    db.commit()
    return u


@pytest.fixture
def make_session(db, user):
    def _make(token="tok-valid", expires_in=timedelta(days=1)):
        now = datetime.now(timezone.utc)
        s = SessionModel(
            token_hash=hash_session_token(token), user_id=user.id, created_at=now, expires_at=now + expires_in
        )
        db.add(s)
        db.commit()
        return s

    return _make


def _user_with_token(db, email, token):
    u = User(email=email, password_hash="x", account_name=email)
    db.add(u)
    db.commit()
    now = datetime.now(timezone.utc)
    db.add(SessionModel(token_hash=hash_session_token(token), user_id=u.id, created_at=now, expires_at=now + timedelta(days=1)))
    db.commit()
    return u


@pytest.fixture
def users(db):
    return _user_with_token(db, "a@example.com", "tok-a"), _user_with_token(db, "b@example.com", "tok-b")


def create_invite(db, expires_in=timedelta(days=1), note=None, used_by=None):
    """Insert an invite straight into the DB (there is no bypass flag) and return its
    display code. `used_by` is a user: the code is created already used."""
    display, code_hash = invites.generate()
    now = datetime.now(timezone.utc)
    db.add(
        InviteCode(
            code_hash=code_hash,
            note=note,
            created_at=now,
            expires_at=now + expires_in,
            used_at=now if used_by else None,
            used_by_user_id=used_by.id if used_by else None,
        )
    )
    db.commit()
    return display


def as_user(client, token):
    client.cookies.clear()
    if token:
        client.cookies.set("session_token", token)

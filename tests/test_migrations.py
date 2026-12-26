"""Round-trip the job_url migration with a committed row. The _test guard and the stray-row
check live in tests/conftest.py; this test commits, so it deletes its rows in `finally`."""

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.database import engine
from tests.conftest import run_alembic

BEFORE = "d4e8a2c61f07"
REV = "e1a7c5d93b28"
INDEX = "ix_job_applications_created_by_job_url_key"


def _cols():
    return {c["name"] for c in inspect(engine).get_columns("job_applications")}


def _indexes():
    return {i["name"] for i in inspect(engine).get_indexes("job_applications")}


def test_job_url_migration_round_trip():
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    try:
        run_alembic(command.downgrade, BEFORE)
        assert not {"job_url", "job_url_key"} & _cols()
        with engine.begin() as conn:
            uid = conn.execute(
                text("INSERT INTO users (email, password_hash, account_name) VALUES ('mig@example.com', 'x', 'mig') RETURNING id")
            ).scalar()
            conn.execute(
                text(
                    "INSERT INTO job_applications (company, job_name, status, mode_of_work, created_by)"
                    " VALUES ('Acme', 'Dev', 'applied', 'remote', :u)"
                ),
                {"u": uid},
            )

        run_alembic(command.upgrade, REV)
        assert {"job_url", "job_url_key"} <= _cols()
        assert INDEX in _indexes()
        with engine.connect() as conn:
            row = conn.execute(text("SELECT company, job_url, job_url_key FROM job_applications")).one()
        assert tuple(row) == ("Acme", None, None)

        run_alembic(command.downgrade, BEFORE)
        assert not {"job_url", "job_url_key"} & _cols()
        assert INDEX not in _indexes()
        with engine.connect() as conn:
            assert conn.execute(text("SELECT count(*) FROM job_applications")).scalar() == 1
    finally:
        run_alembic(command.upgrade, "head")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = 'mig@example.com'"))
    assert {"job_url", "job_url_key"} <= _cols()


def test_cascade_migration_drops_orphaned_null_creator_links():
    """Under f3a9c6d41b85 a deleted admin's links became created_by NULL, which looks like a CLI
    link. Upgrading drops every unused NULL link (expired or not) and keeps the rest."""
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    before, rev = "f3a9c6d41b85", "a7c2e9d05b14"
    insert = (
        "INSERT INTO password_reset_tokens (user_id, token_hash, created_at, expires_at, created_by)"
        " VALUES (:t, :h, now(), now() + :exp * interval '1 hour', :c)"
    )
    try:
        run_alembic(command.downgrade, before)
        with engine.begin() as conn:
            admin, target = (
                conn.execute(text(
                    "INSERT INTO users (email, password_hash, account_name) VALUES (:e, 'x', 'mig') RETURNING id"
                ), {"e": e}).scalar()
                for e in ("mig-admin@example.com", "mig-target@example.com")
            )
            conn.execute(text(insert), {"t": target, "h": "mig-null", "c": None, "exp": 1})
            conn.execute(text(insert), {"t": target, "h": "mig-admin", "c": admin, "exp": 1})
            conn.execute(text(insert), {"t": target, "h": "mig-null-expired", "c": None, "exp": -1})
            conn.execute(text(insert), {"t": target, "h": "mig-null-used", "c": None, "exp": 1})
            conn.execute(text("UPDATE password_reset_tokens SET used_at = now() WHERE token_hash = 'mig-null-used'"))

        run_alembic(command.upgrade, rev)
        with engine.connect() as conn:
            kept = conn.execute(text("SELECT token_hash FROM password_reset_tokens WHERE token_hash LIKE 'mig-%'")).scalars().all()
        assert sorted(kept) == ["mig-admin", "mig-null-used"]
        fks = [f for f in inspect(engine).get_foreign_keys("password_reset_tokens") if f["constrained_columns"] == ["created_by"]]
        assert [f["options"].get("ondelete") for f in fks] == ["CASCADE"]

        run_alembic(command.downgrade, before)
        fks = [f for f in inspect(engine).get_foreign_keys("password_reset_tokens") if f["constrained_columns"] == ["created_by"]]
        assert [f["options"].get("ondelete") for f in fks] == ["SET NULL"]
    finally:
        run_alembic(command.upgrade, "head")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email IN ('mig-admin@example.com', 'mig-target@example.com')"))


def test_invite_requests_migration_round_trip():
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    before = "a7c2e9d05b14"

    def state():
        with engine.connect() as conn:
            enum = conn.execute(text("SELECT count(*) FROM pg_type WHERE typname = 'invite_request_status'")).scalar()
        return inspect(engine).has_table("invite_requests"), enum

    try:
        assert state() == (True, 1)
        run_alembic(command.downgrade, before)
        assert state() == (False, 0)
        run_alembic(command.upgrade, "head")
        assert state() == (True, 1)
        columns = {c["name"] for c in inspect(engine).get_columns("invite_requests")}
        assert columns == {
            "id", "contact", "note", "status", "status_token_hash", "created_at", "decided_at",
            "invite_id", "code_plain", "revealed_at",
        }
        fks = inspect(engine).get_foreign_keys("invite_requests")
        assert [(f["name"], f["referred_table"], f["options"].get("ondelete")) for f in fks] == [
            ("fk_invite_requests_invite_id", "invite_codes", "SET NULL")
        ]
        assert "ix_invite_requests_invite_id" in {i["name"] for i in inspect(engine).get_indexes("invite_requests")}
    finally:
        run_alembic(command.upgrade, "head")


def test_api_tokens_migration_round_trip():
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    before = "b8d3f1a6c27e"
    email = "mig-api-token@example.com"
    insert = (
        "INSERT INTO api_tokens (user_id, name, token_hash, last4, scopes, created_at, expires_at)"
        " VALUES (:u, 'n', :h, 'abcd', CAST(:s AS text[]), now(), now() + interval '1 day')"
    )

    def try_insert(uid, h, scopes_sql):
        # scopes_sql is a SQL expression, so ARRAY[NULL]::text[] can be tested too
        stmt = insert.replace("CAST(:s AS text[])", scopes_sql)
        with engine.begin() as conn:
            conn.execute(text(stmt), {"u": uid, "h": h})

    try:
        assert inspect(engine).has_table("api_tokens")
        run_alembic(command.downgrade, before)
        assert not inspect(engine).has_table("api_tokens")
        run_alembic(command.upgrade, "head")
        assert inspect(engine).has_table("api_tokens")

        insp = inspect(engine)
        assert {c["name"] for c in insp.get_columns("api_tokens")} == {
            "id", "user_id", "name", "token_hash", "last4", "scopes", "created_at", "expires_at",
            "last_used_at", "revoked_at",
        }
        fks = insp.get_foreign_keys("api_tokens")
        assert [(f["name"], f["referred_table"], f["options"].get("ondelete")) for f in fks] == [
            ("fk_api_tokens_user_id", "users", "CASCADE")
        ]
        assert "ix_api_tokens_user_id" in {i["name"] for i in insp.get_indexes("api_tokens")}
        assert ["token_hash"] in [u["column_names"] for u in insp.get_unique_constraints("api_tokens")]

        with engine.begin() as conn:
            uid = conn.execute(
                text("INSERT INTO users (email, password_hash, account_name) VALUES (:e, 'x', 'mig') RETURNING id"),
                {"e": email},
            ).scalar()

        for i, bad in enumerate(("ARRAY[]::text[]", "ARRAY['bogus']::text[]", "ARRAY[NULL]::text[]")):
            with pytest.raises(IntegrityError, match="ck_api_tokens_scopes"):
                try_insert(uid, f"mig-bad-{i}", bad)
        for i, good in enumerate((
            "ARRAY['suggestions:write']::text[]",
            "ARRAY['export:read']::text[]",
            "ARRAY['suggestions:write','export:read']::text[]",
        )):
            try_insert(uid, f"mig-good-{i}", good)
        with pytest.raises(IntegrityError, match="token_hash"):
            try_insert(uid, "mig-good-0", "ARRAY['export:read']::text[]")

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE id = :u"), {"u": uid})
            assert conn.execute(text("SELECT count(*) FROM api_tokens WHERE user_id = :u"), {"u": uid}).scalar() == 0
    finally:
        run_alembic(command.upgrade, "head")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = :e"), {"e": email})


def test_suggestions_migration_round_trip():
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    before, rev = "c9e4a7b2d153", "d5f2b8c41a96"
    email = "mig-suggestion@example.com"

    def state():
        with engine.connect() as conn:
            types = conn.execute(text(
                "SELECT count(*) FROM pg_type WHERE typname IN ('suggestion_type', 'suggestion_status')"
            )).scalar()
        return inspect(engine).has_table("suggestions"), types

    try:
        run_alembic(command.downgrade, before)
        assert state() == (False, 0)
        run_alembic(command.upgrade, rev)
        assert state() == (True, 2)
        with engine.begin() as conn:
            uid = conn.execute(
                text("INSERT INTO users (email, password_hash, account_name) VALUES (:e, 'x', 'mig') RETURNING id"),
                {"e": email},
            ).scalar()
            conn.execute(
                text(
                    "INSERT INTO suggestions (user_id, type, company, job_title, proposed_status, source, source_key)"
                    " VALUES (:u, 'status_change', 'Acme', 'Dev', 'interviewing', 'api', 'k')"
                ),
                {"u": uid},
            )
            assert conn.execute(text("SELECT status FROM suggestions WHERE user_id = :u"), {"u": uid}).scalar() == "pending"
        run_alembic(command.downgrade, before)
        assert state() == (False, 0)
    finally:
        run_alembic(command.upgrade, "head")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = :e"), {"e": email})


def test_nullable_mode_of_work_migration_round_trip():
    print("migration test database:", engine.url.render_as_string(hide_password=True))
    before, rev = "d5f2b8c41a96", "f3a9c6d2b714"
    email = "mig-mode@example.com"

    def insert(conn, uid, mode):
        return conn.execute(
            text(
                "INSERT INTO job_applications (company, job_name, status, mode_of_work, created_by)"
                " VALUES ('Acme', 'Dev', 'applied', :m, :u) RETURNING id"
            ),
            {"m": mode, "u": uid},
        ).scalar()

    try:
        run_alembic(command.downgrade, before)
        with engine.begin() as conn:
            uid = conn.execute(
                text("INSERT INTO users (email, password_hash, account_name) VALUES (:e, 'x', 'mig') RETURNING id"),
                {"e": email},
            ).scalar()
            kept = insert(conn, uid, "hybrid")
        run_alembic(command.upgrade, rev)
        with engine.begin() as conn:
            assert conn.execute(text("SELECT mode_of_work FROM job_applications WHERE id = :i"), {"i": kept}).scalar() == "hybrid"
            nulled = insert(conn, uid, None)
        with pytest.raises(RuntimeError, match=r"1 job_applications row"):
            run_alembic(command.downgrade, before)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM job_applications WHERE id = :i"), {"i": nulled})
        run_alembic(command.downgrade, before)
        with engine.begin() as conn, pytest.raises(IntegrityError):
            insert(conn, uid, None)
    finally:
        run_alembic(command.upgrade, "head")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM users WHERE email = :e"), {"e": email})

import json
import logging
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app import config
from app.auth import api_tokens, dependencies, password_resets, rate_limit
from app.auth.models import ApiToken, PasswordResetToken, RateLimitEvent
from app.main import app
from app.users.models import User
from tests.conftest import USER_PASSWORD, as_user

URL = "/api/v1/tokens"
SELF = "/api/v1/token/self"
GENERIC_401 = {"detail": "Invalid or missing token."}
FAIL_KEY = "token-auth:ip:"
RESET = "/api/v1/auth/reset-password"
NEW_PASSWORD = "N3w!Passw0rd"


@pytest.fixture
def me(client, user, make_session):
    """`user` with a session cookie on `client`."""
    make_session("tok")
    as_user(client, "tok")
    return user


@pytest.fixture
def anon(client):
    """A second client with no cookie, for Bearer requests. Shares the test DB session."""
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def roomy_failure_bucket(monkeypatch):
    """The default failure budget (20) is smaller than some tests' attempts; bucket tests lower it."""
    monkeypatch.setattr(config, "TOKEN_AUTH_IP_LIMIT", 1000)


def body(**changes):
    return {
        "name": "script",
        "scopes": ["export:read"],
        "password": USER_PASSWORD,
        **changes,
    }


def add_token(
    db,
    owner,
    *,
    expires_in=timedelta(days=30),
    revoked=False,
    scopes=("export:read",),
    name="t",
):
    """Insert a token straight into the DB; return (plain token, row)."""
    token, token_hash, last4 = api_tokens.generate()
    now = datetime.now(timezone.utc)
    row = ApiToken(
        user_id=owner.id,
        name=name,
        token_hash=token_hash,
        last4=last4,
        scopes=list(scopes),
        created_at=now,
        expires_at=now + expires_in,
        revoked_at=now if revoked else None,
    )
    db.add(row)
    db.commit()
    return token, row


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def walk(obj):
    """Every key and every leaf value of a parsed JSON document."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from walk(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from walk(v)
    else:
        yield obj


def assert_no_secrets(r, token, *, allow_token=False):
    """No token_hash key anywhere, no value equal to the token or its hash; the token itself only
    where allowed (the create response)."""
    token_hash = api_tokens.hash_session_token(token)
    if r.content and r.headers.get("content-type", "").startswith("application/json"):
        for item in walk(r.json()):
            assert item != "token_hash"
            assert item != token_hash
            assert allow_token or item != token
    assert token_hash not in r.text
    assert allow_token or token not in r.text
    assert not any(token in v or token_hash in v for v in r.headers.values())


def failure_keys(db):
    return sorted(
        k
        for (k,) in db.query(RateLimitEvent.key).filter(
            RateLimitEvent.key.like(FAIL_KEY + "%")
        )
    )


# --- create, list, revoke ---


def test_create_list_revoke_happy_path(client, db, me, anon):
    r = client.post(
        URL,
        json=body(
            name="  Gmail script  ",
            scopes=["suggestions:write", "export:read"],
            expires_in_days=30,
        ),
    )
    assert r.status_code == 201
    created = r.json()
    token = created["token"]
    assert token.startswith("tlk_") and len(token) == 47
    assert created["name"] == "Gmail script" and created["last4"] == token[-4:]
    assert created["scopes"] == ["suggestions:write", "export:read"]
    assert (
        created["status"] == "active"
        and created["last_used_at"] is None
        and created["revoked_at"] is None
    )
    assert set(created) == {
        "id",
        "name",
        "last4",
        "scopes",
        "created_at",
        "expires_at",
        "last_used_at",
        "revoked_at",
        "status",
        "token",
    }
    assert_no_secrets(r, token, allow_token=True)
    row = db.query(ApiToken).one()
    assert (
        row.token_hash == api_tokens.hash_session_token(token)
        and row.token_hash != token
    )
    assert (row.expires_at - row.created_at).days == 30

    lst = client.get(URL)
    assert lst.status_code == 200
    assert_no_secrets(lst, token)
    assert set(lst.json()) == {"items"}
    (item,) = lst.json()["items"]
    assert (
        item["id"] == created["id"]
        and "token" not in item
        and item["status"] == "active"
    )

    assert anon.get(SELF, headers=bearer(token)).status_code == 200

    d = client.delete(f"{URL}/{created['id']}")
    assert d.status_code == 204 and d.content == b""
    assert anon.get(SELF, headers=bearer(token)).status_code == 401  # immediate effect
    assert client.get(URL).json()["items"][0]["status"] == "revoked"


def test_default_expiry_is_90_days(client, db, me):
    assert client.post(URL, json=body()).status_code == 201
    row = db.query(ApiToken).one()
    assert (row.expires_at - row.created_at).days == 90


def test_list_is_newest_first_with_status(client, db, me):
    add_token(db, me, expires_in=timedelta(days=-1), name="old")
    add_token(db, me, expires_in=timedelta(days=-1), revoked=True, name="both")
    add_token(db, me, name="live")
    items = client.get(URL).json()["items"]
    assert [i["name"] for i in items] == ["live", "both", "old"]
    assert [i["status"] for i in items] == [
        "active",
        "revoked",
        "expired",
    ]  # revoked wins over expired
    assert [i["id"] for i in items] == sorted((i["id"] for i in items), reverse=True)
    assert all("token" not in i and "token_hash" not in i for i in items)


def test_list_only_shows_my_tokens(client, db, me):
    other = User(email="o@example.com", password_hash="x", account_name="o")
    db.add(other)
    db.commit()
    add_token(db, other)
    assert client.get(URL).json() == {"items": []}


def test_same_name_twice_is_allowed(client, db, me):
    assert client.post(URL, json=body()).status_code == 201
    assert client.post(URL, json=body()).status_code == 201
    assert db.query(ApiToken).count() == 2


def test_revoke_twice_is_204_and_keeps_first_revoked_at(client, db, me):
    _, row = add_token(db, me)
    assert client.delete(f"{URL}/{row.id}").status_code == 204
    db.refresh(row)
    first = row.revoked_at
    assert first is not None
    assert client.delete(f"{URL}/{row.id}").status_code == 204
    db.refresh(row)
    assert row.revoked_at == first


def test_revoking_another_users_token_is_the_same_404_as_a_missing_one(client, db, me):
    other = User(email="o@example.com", password_hash="x", account_name="o")
    db.add(other)
    db.commit()
    _, theirs = add_token(db, other)
    r = client.delete(f"{URL}/{theirs.id}")
    missing = client.delete(f"{URL}/999999")
    assert r.status_code == missing.status_code == 404
    assert r.json() == missing.json() == {"detail": "Token not found."}
    db.refresh(theirs)
    assert theirs.revoked_at is None


def test_management_routes_need_a_session(client, anon, db, user):
    token, row = add_token(db, user)
    assert anon.get(URL).status_code == 401
    assert anon.post(URL, json=body()).status_code == 401
    assert anon.delete(f"{URL}/{row.id}").status_code == 401
    # A token does not open the management routes.
    assert anon.get(URL, headers=bearer(token)).status_code == 401


# --- wrong password ---


def test_wrong_password_is_403_creates_nothing_and_counts(client, db, me):
    r = client.post(URL, json=body(password="Wrong!pass1"))
    assert r.status_code == 403 and r.json() == {"detail": "Incorrect password."}
    assert db.query(ApiToken).count() == 0
    keys = sorted(
        k
        for (k,) in db.query(RateLimitEvent.key).filter(
            RateLimitEvent.key.like("token-create:%")
        )
    )
    assert keys == ["token-create:ip:unknown", f"token-create:user:{me.id}"]


# --- validation ---

SECRET_NAME = "secretname"


@pytest.mark.parametrize("name", [SECRET_NAME + "\x00", "", "   ", "a" * 101])
def test_bad_names_are_422_and_not_echoed(client, me, name):
    r = client.post(URL, json=body(name=name))
    assert r.status_code == 422
    assert SECRET_NAME not in r.text


def test_name_with_lone_surrogate_is_422_and_not_echoed(client, me):
    raw = json.dumps(
        body(name=SECRET_NAME + "\ud800")
    )  # ensure_ascii escapes it as \ud800
    r = client.post(URL, content=raw, headers={"Content-Type": "application/json"})
    assert r.status_code == 422
    assert SECRET_NAME not in r.text


def test_name_of_100_characters_is_accepted(client, me):
    assert client.post(URL, json=body(name="a" * 100)).status_code == 201


@pytest.mark.parametrize(
    "scopes",
    [
        [],
        ["nope"],
        ["export:read", "nope"],
        ["export:read", "export:read"],
        "export:read",
        None,
    ],
)
def test_bad_scopes_are_422(client, db, me, scopes):
    assert client.post(URL, json=body(scopes=scopes)).status_code == 422
    assert db.query(ApiToken).count() == 0


@pytest.mark.parametrize("days", [0, 7, 91, "90", None, 30.5, True])
def test_bad_expiry_is_422(client, db, me, days):
    assert client.post(URL, json=body(expires_in_days=days)).status_code == 422
    assert db.query(ApiToken).count() == 0


@pytest.mark.parametrize("days", [30, 90, 365])
def test_allowed_expiries(client, me, days):
    assert client.post(URL, json=body(expires_in_days=days)).status_code == 201


def test_unknown_field_is_422(client, me):
    assert client.post(URL, json=body(extra="x")).status_code == 422


# --- the cap ---


def test_sixth_active_token_is_409_and_creates_nothing(client, db, me):
    for _ in range(5):
        add_token(db, me)
    r = client.post(URL, json=body())
    assert r.status_code == 409
    assert r.json() == {"detail": "You already have 5 active tokens. Revoke one first."}
    assert db.query(ApiToken).count() == 5


def test_revoked_and_expired_tokens_do_not_count(client, db, me, monkeypatch):
    for _ in range(3):
        add_token(db, me)
    add_token(db, me, revoked=True)
    add_token(db, me, expires_in=timedelta(days=-1))
    _, edge = add_token(db, me, expires_in=timedelta(days=1))
    db.refresh(edge)
    # the clock reads exactly the row's expires_at: expires_at > now is false, so not active
    monkeypatch.setattr(api_tokens, "utcnow", lambda: edge.expires_at)
    assert client.post(URL, json=body()).status_code == 201
    assert client.post(URL, json=body()).status_code == 201
    assert client.post(URL, json=body()).status_code == 409


def test_another_users_tokens_do_not_count(client, db, me):
    other = User(email="o@example.com", password_hash="x", account_name="o")
    db.add(other)
    db.commit()
    for _ in range(5):
        add_token(db, other)
    assert client.post(URL, json=body()).status_code == 201


# --- secrecy ---


def test_token_appears_only_in_the_create_response(client, db, me, anon):
    r = client.post(URL, json=body())
    token = r.json()["token"]
    token_id = r.json()["id"]
    assert_no_secrets(r, token, allow_token=True)
    responses = [
        client.get(URL),
        anon.get(SELF, headers=bearer(token)),
        anon.get(SELF),
        anon.get(SELF, headers=bearer(token[:-1] + ("a" if token[-1] != "a" else "b"))),
        client.post(URL, json=body(password="Wrong!pass1")),
        client.post(URL, json=body(scopes=[])),
        client.delete(f"{URL}/{token_id}"),
        client.delete(f"{URL}/{token_id}"),
        client.delete(f"{URL}/999999"),
        anon.get(SELF, headers=bearer(token)),  # revoked now
    ]
    for resp in responses:
        assert_no_secrets(resp, token)


def test_sixth_token_409_and_validation_errors_do_not_leak(client, db, me):
    for _ in range(5):
        add_token(db, me)
    r = client.post(URL, json=body())
    assert r.status_code == 409
    assert "tlk_" not in r.text


def test_token_and_hash_never_reach_the_logs(client, db, me, anon, caplog):
    caplog.set_level(logging.DEBUG)
    r = client.post(URL, json=body())
    token = r.json()["token"]
    token_hash = api_tokens.hash_session_token(token)
    anon.get(SELF, headers=bearer(token))
    anon.get(SELF, headers=bearer("tlk_" + "z" * 43))
    client.delete(f"{URL}/{r.json()['id']}")
    anon.get(SELF, headers=bearer(token))
    for record in caplog.records:
        text = (
            record.getMessage()
            + repr(record.args)
            + repr(record.__dict__.get("exc_text"))
        )
        assert token not in text and token_hash not in text
    assert token not in caplog.text and token_hash not in caplog.text


# --- /token/self ---


def test_self_returns_name_scopes_expiry(client, db, me, anon):
    token, _ = add_token(
        db, me, scopes=("suggestions:write", "export:read"), name="digest"
    )
    r = anon.get(SELF, headers=bearer(token))
    assert r.status_code == 200
    assert set(r.json()) == {"name", "scopes", "expires_at"}
    assert r.json()["name"] == "digest" and r.json()["scopes"] == [
        "suggestions:write",
        "export:read",
    ]
    assert r.headers["cache-control"] == "no-store"
    assert_no_secrets(r, token)


def test_self_works_without_any_session_cookie(client, db, me, anon):
    token, _ = add_token(db, me)
    client.cookies.clear()
    assert anon.get(SELF, headers=bearer(token)).status_code == 200


def failure_cases(db, owner, monkeypatch):
    """(label, headers) for every kind of bad Authorization header; all must look identical."""
    now = datetime(2030, 1, 1, tzinfo=timezone.utc)
    good, _ = add_token(db, owner)
    expired, row = add_token(db, owner)
    row.expires_at = now
    # revoked but far from expiry, even under the patched 2030 clock
    revoked, _ = add_token(db, owner, revoked=True, expires_in=timedelta(days=3650))
    db.commit()
    monkeypatch.setattr(api_tokens, "utcnow", lambda: now)  # expires_at == now: expired
    unknown = "tlk_" + "A" * 43
    return [
        ("expired exactly now", bearer(expired)),
        ("revoked", bearer(revoked)),
        ("unknown", bearer(unknown)),
        ("wrong prefix", {"Authorization": "Bearer abc_" + good[4:]}),
        ("no prefix", {"Authorization": f"Bearer {good[4:]}"}),
        ("extra spaces", {"Authorization": f"Bearer  {unknown}"}),
        ("trailing space", {"Authorization": f"Bearer {unknown} "}),
        ("lowercase bearer", {"Authorization": f"bearer {unknown}"}),
        ("basic scheme", {"Authorization": f"Basic {unknown}"}),
        ("too short", {"Authorization": "Bearer tlk_abc"}),
        ("too long", {"Authorization": f"Bearer {unknown}A"}),
        ("5000 characters", {"Authorization": "Bearer " + "a" * 5000}),
        (
            "two headers",
            [
                ("Authorization", f"Bearer {unknown}"),
                ("Authorization", f"Bearer {unknown}"),
            ],
        ),
        ("empty", {"Authorization": ""}),
        ("missing", {}),
    ]


def test_every_failure_looks_the_same(client, db, me, anon, monkeypatch):
    seen = {}
    for label, headers in failure_cases(db, me, monkeypatch):
        r = anon.get(SELF, headers=headers)
        seen[label] = (
            r.status_code,
            r.json(),
            r.headers.get("www-authenticate"),
            r.headers["cache-control"],
        )
    expected = (401, GENERIC_401, "Bearer", "no-store")
    assert {label: got for label, got in seen.items() if got != expected} == {}
    assert len(seen) == 15
    # every kind of failure, and nothing else, was recorded in the per-IP bucket
    assert len(failure_keys(db)) == len(seen)


@pytest.mark.parametrize("kind", ["expired", "revoked", "malformed"])
def test_each_failure_kind_adds_one_bucket_row(client, db, me, anon, kind):
    if kind == "expired":
        token, _ = add_token(db, me, expires_in=timedelta(days=-1))
    elif kind == "revoked":
        token, _ = add_token(db, me, revoked=True)
    else:
        token = "not-a-token"
    before = len(failure_keys(db))
    assert anon.get(SELF, headers=bearer(token)).status_code == 401
    assert len(failure_keys(db)) == before + 1


def test_two_headers_with_a_valid_token_is_still_a_failure(client, db, me, anon):
    token, _ = add_token(db, me)
    r = anon.get(
        SELF,
        headers=[
            ("Authorization", f"Bearer {token}"),
            ("Authorization", f"Bearer {token}"),
        ],
    )
    assert r.status_code == 401 and r.json() == GENERIC_401


def test_cookie_only_request_is_401(client, me):
    r = client.get(SELF)
    assert (
        r.status_code == 401
        and r.json() == GENERIC_401
        and r.headers["www-authenticate"] == "Bearer"
    )


def test_valid_token_with_garbage_cookie_still_works_and_cookie_is_not_used(
    client, db, me, anon
):
    token, _ = add_token(db, me)
    anon.cookies.set("session_token", "garbage")
    assert anon.get(SELF, headers=bearer(token)).status_code == 200


def test_user_row_gone_gets_the_generic_401(client, db, me, anon, monkeypatch):
    token, _ = add_token(db, me)
    monkeypatch.setattr(api_tokens, "user_by_id", lambda db, user_id: None)
    r = anon.get(SELF, headers=bearer(token))
    assert (r.status_code, r.json(), r.headers["www-authenticate"]) == (
        401,
        GENERIC_401,
        "Bearer",
    )
    assert len(failure_keys(db)) == 1


def test_cookie_auth_uses_the_shared_user_lookup(client, me, monkeypatch):
    assert client.get("/api/v1/me").status_code == 200
    monkeypatch.setattr(dependencies, "user_by_id", lambda db, user_id: None)
    assert client.get("/api/v1/me").status_code == 401


# --- the failure bucket ---


def test_failures_are_counted_per_ip_then_429_with_retry_after(
    client, db, me, anon, monkeypatch
):
    monkeypatch.setattr(config, "TOKEN_AUTH_IP_LIMIT", 3)
    bad = bearer("tlk_" + "a" * 43)
    for _ in range(3):
        r = anon.get(SELF, headers=bad)
        assert r.status_code == 401 and r.json() == GENERIC_401
    r = anon.get(SELF, headers=bad)
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    assert failure_keys(db) == [FAIL_KEY + "unknown"] * 3


def test_valid_token_works_when_the_ip_bucket_is_full_and_invalid_gets_429(
    client, db, me, anon, monkeypatch
):
    monkeypatch.setattr(config, "TOKEN_AUTH_IP_LIMIT", 2)
    token, _ = add_token(db, me)
    bad = bearer("tlk_" + "a" * 43)
    assert [anon.get(SELF, headers=bad).status_code for _ in range(2)] == [401, 401]
    assert anon.get(SELF, headers=bad).status_code == 429
    assert anon.get(SELF, headers=bearer(token)).status_code == 200
    assert anon.get(SELF, headers=bad).status_code == 429
    assert anon.get(SELF).status_code == 429  # a missing header is a failure too


def test_successes_write_no_ip_bucket_rows(client, db, me, anon):
    token, _ = add_token(db, me)
    assert anon.get(SELF, headers=bearer("tlk_" + "a" * 43)).status_code == 401
    before = failure_keys(db)
    assert len(before) == 1
    for _ in range(3):
        assert anon.get(SELF, headers=bearer(token)).status_code == 200
    assert failure_keys(db) == before


# --- client_ip on the direct path ---
# For a direct request in these tests (no PROXY_SECRET, TRUST_PROXY false) rate_limit.client_ip is
# the socket peer: Starlette's TestClient peer is "testclient", which is not an IP, so it is the
# shared bucket "unknown"; TestClient(app, client=(ip, port)) gives that ip.


@pytest.fixture
def direct(monkeypatch):
    monkeypatch.setattr(config, "PROXY_SECRET", None, raising=False)
    monkeypatch.setattr(config, "TRUST_PROXY", False)


def test_default_test_peer_is_the_unknown_bucket(client, db, direct, anon):
    anon.get(SELF, headers=bearer("tlk_" + "a" * 43))
    assert failure_keys(db) == [FAIL_KEY + "unknown"]


def test_direct_request_is_keyed_by_the_socket_peer_and_headers_are_ignored(
    client, db, direct
):
    with TestClient(app, client=("203.0.113.9", 5000)) as peer:
        r = peer.get(
            SELF,
            headers={
                **bearer("tlk_" + "a" * 43),
                "X-Talaan-Client-IP": "198.51.100.77",
                "X-Forwarded-For": "198.51.100.88",
                "X-Talaan-Proxy-Secret": "p" * 32,
            },
        )
    assert r.status_code == 401
    assert failure_keys(db) == [FAIL_KEY + "203.0.113.9"]


def test_valid_proxy_secret_uses_the_header_ip(client, db, monkeypatch):
    monkeypatch.setattr(config, "PROXY_SECRET", "p" * 32, raising=False)
    monkeypatch.setattr(config, "TRUST_PROXY", False)
    with TestClient(app, client=("203.0.113.9", 5000)) as peer:
        good = {"X-Talaan-Client-IP": "198.51.100.7", "X-Talaan-Proxy-Secret": "p" * 32}
        peer.get(SELF, headers={**bearer("tlk_" + "a" * 43), **good})
        wrong = {
            "X-Talaan-Client-IP": "198.51.100.8",
            "X-Talaan-Proxy-Secret": "w" * 32,
        }
        peer.get(SELF, headers={**bearer("tlk_" + "a" * 43), **wrong})
    assert failure_keys(db) == [FAIL_KEY + "198.51.100.7", FAIL_KEY + "203.0.113.9"]


# --- limiter database failure ---


def break_limiter(monkeypatch):
    def boom(*a, **k):
        raise OperationalError("select", {}, Exception("db down"))

    monkeypatch.setattr(rate_limit, "check", boom)


def test_limiter_failure_is_503_on_create(client, db, me, monkeypatch):
    break_limiter(monkeypatch)
    r = client.post(URL, json=body())
    assert r.status_code == 503
    assert db.query(ApiToken).count() == 0


def test_limiter_failure_is_503_on_a_bad_token(client, anon, monkeypatch):
    break_limiter(monkeypatch)
    assert anon.get(SELF, headers=bearer("tlk_" + "a" * 43)).status_code == 503


def test_limiter_failure_is_503_on_a_good_token(client, db, me, anon, monkeypatch):
    token, _ = add_token(db, me)
    break_limiter(monkeypatch)
    assert anon.get(SELF, headers=bearer(token)).status_code == 503


# --- per-token limit and last_used_at ---


def test_per_token_limit_is_429_and_other_tokens_are_unaffected(
    client, db, me, anon, monkeypatch
):
    monkeypatch.setattr(config, "TOKEN_REQUEST_LIMIT", 2)
    first, _ = add_token(db, me)
    second, _ = add_token(db, me)
    assert [anon.get(SELF, headers=bearer(first)).status_code for _ in range(2)] == [
        200,
        200,
    ]
    r = anon.get(SELF, headers=bearer(first))
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    assert anon.get(SELF, headers=bearer(second)).status_code == 200


def test_last_used_at_is_written_at_most_once_an_hour(
    client, db, me, anon, monkeypatch
):
    token, row = add_token(db, me)
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(api_tokens, "utcnow", lambda: now)
    assert row.last_used_at is None
    assert anon.get(SELF, headers=bearer(token)).status_code == 200
    db.refresh(row)
    first = row.last_used_at
    assert first == now
    monkeypatch.setattr(api_tokens, "utcnow", lambda: now + timedelta(minutes=30))
    assert anon.get(SELF, headers=bearer(token)).status_code == 200
    db.refresh(row)
    assert row.last_used_at == first
    monkeypatch.setattr(api_tokens, "utcnow", lambda: now + timedelta(minutes=61))
    assert anon.get(SELF, headers=bearer(token)).status_code == 200
    db.refresh(row)
    assert row.last_used_at == now + timedelta(minutes=61)


def test_last_used_at_stays_put_for_every_request_inside_the_hour(
    client, db, me, anon, monkeypatch
):
    token, row = add_token(db, me)
    now = datetime.now(timezone.utc)
    stamps = []
    for minutes in (0, 1, 2, 59):
        monkeypatch.setattr(api_tokens, "utcnow", lambda m=minutes: now + timedelta(minutes=m))
        assert anon.get(SELF, headers=bearer(token)).status_code == 200
        db.refresh(row)
        stamps.append(row.last_used_at)
    assert stamps == [now] * 4  # written once, by the first request


# --- create limits ---


@pytest.mark.parametrize("which", ["USER", "IP"])
def test_create_limit_is_429_with_retry_after_and_counted_before_any_work(
    client, db, me, monkeypatch, which
):
    monkeypatch.setattr(config, f"TOKEN_CREATE_{which}_LIMIT", 1)
    # a wrong password is still an attempt: both keys are recorded before bcrypt runs
    assert client.post(URL, json=body(password="Wrong!pass1")).status_code == 403
    keys = ["token-create:ip:unknown", f"token-create:user:{me.id}"]
    for key in keys:
        assert db.query(RateLimitEvent).filter_by(key=key).count() == 1

    hashed = []
    monkeypatch.setattr(api_tokens, "verify_password", lambda *a: hashed.append(a) or True)
    r = client.post(URL, json=body())
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    assert hashed == []  # blocked before bcrypt
    assert db.query(ApiToken).count() == 0
    for key in keys:  # a blocked attempt is not recorded
        assert db.query(RateLimitEvent).filter_by(key=key).count() == 1


# --- password reset and account delete ---


def reset_link(db, target):
    """A CLI-style reset link (created_by NULL) for `target`; return the plain token."""
    token, token_hash = password_resets.generate()
    now = password_resets.utcnow()
    db.add(
        PasswordResetToken(
            user_id=target.id,
            token_hash=token_hash,
            created_at=now,
            expires_at=now + timedelta(hours=1),
        )
    )
    db.commit()
    return token


def test_reset_revokes_all_of_that_users_active_tokens_only(client, db, me, anon):
    first, a = add_token(db, me)
    second, b = add_token(db, me, scopes=("suggestions:write",))
    _, old = add_token(db, me, revoked=True)
    old.revoked_at = datetime.now(timezone.utc) - timedelta(days=5)
    other = User(email="o@example.com", password_hash="x", account_name="o")
    db.add(other)
    db.commit()
    theirs_token, theirs = add_token(db, other)
    db.refresh(old)
    old_revoked_at = old.revoked_at

    r = anon.post(RESET, json={"token": reset_link(db, me), "new_password": NEW_PASSWORD})
    assert r.status_code == 204

    db.expire_all()
    assert db.query(ApiToken).filter_by(user_id=me.id).count() == 3  # revoked, not deleted
    assert a.revoked_at is not None and b.revoked_at is not None
    assert old.revoked_at == old_revoked_at  # already revoked: untouched
    assert theirs.revoked_at is None
    for token in (first, second):
        r = anon.get(SELF, headers=bearer(token))
        assert (r.status_code, r.json()) == (401, GENERIC_401)
    assert anon.get(SELF, headers=bearer(theirs_token)).status_code == 200


def test_reset_leaves_expired_tokens_expired(client, db, me, anon):
    _, active = add_token(db, me)
    _, expired = add_token(db, me, expires_in=timedelta(days=-1))

    r = anon.post(RESET, json={"token": reset_link(db, me), "new_password": NEW_PASSWORD})
    assert r.status_code == 204

    db.expire_all()
    now = datetime.now(timezone.utc)
    assert expired.revoked_at is None
    assert active.revoked_at is not None
    assert api_tokens._status(expired, now) == "expired"
    assert api_tokens._status(active, now) == "revoked"


def test_a_refused_reset_revokes_nothing(client, db, me, anon, monkeypatch):
    """An admin-made link whose creator is no longer an admin is refused after the lock and
    consume; the revoke must not have happened (it rolls back with the rest)."""
    creator = User(email="adm@example.com", password_hash="x", account_name="adm")
    db.add(creator)
    db.commit()
    _, row = add_token(db, me)
    token, token_hash = password_resets.generate()
    now = password_resets.utcnow()
    link = PasswordResetToken(
        user_id=me.id,
        token_hash=token_hash,
        created_at=now,
        expires_at=now + timedelta(hours=1),
        created_by=creator.id,
    )
    db.add(link)
    db.commit()
    old_hash = me.password_hash
    monkeypatch.setattr(config, "ADMIN_EMAILS", frozenset())  # the creator lost admin

    r = anon.post(RESET, json={"token": token, "new_password": NEW_PASSWORD})

    assert r.status_code == 400
    db.expire_all()
    assert row.revoked_at is None
    assert me.password_hash == old_hash
    assert link.used_at is None


def test_account_delete_removes_that_users_tokens_only(client, db, me):
    add_token(db, me)
    add_token(db, me, revoked=True)
    other = User(email="o@example.com", password_hash="x", account_name="o")
    db.add(other)
    db.commit()
    add_token(db, other)
    uid, other_id = me.id, other.id
    r = client.post("/api/v1/account/delete", json={"password": USER_PASSWORD})
    assert r.status_code == 204
    assert db.query(ApiToken).filter_by(user_id=uid).count() == 0
    assert db.query(ApiToken).filter_by(user_id=other_id).count() == 1

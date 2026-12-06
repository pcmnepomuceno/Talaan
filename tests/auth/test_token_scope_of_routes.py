"""A valid API token opens exactly GET /token/self, POST /export and POST /suggestions
(docs/AUTH.md). Every other /api/v1 route that needs a login reads only the session cookie, so a
token alone is a 401, an admin's token included. Routes that need no login (login, signup, logout,
reset, invite requests, health) are listed by name and left out."""

import re
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import config
from app.auth import api_tokens
from app.auth.models import ApiToken, Session
from app.main import app
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from tests.conftest import USER_EMAIL, as_user
from tests.suggestions.helpers import add_token, bearer

PREFIX = "/api/v1"


@pytest.fixture
def token(db, user, monkeypatch):
    """A token with every scope, owned by an admin."""
    monkeypatch.setattr(config, "ADMIN_EMAILS", frozenset({USER_EMAIL}))
    plain, token_hash, last4 = api_tokens.generate()
    now = datetime.now(timezone.utc)
    row = ApiToken(
        user_id=user.id,
        name="t",
        token_hash=token_hash,
        last4=last4,
        scopes=["suggestions:write", "export:read"],
        created_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(row)
    db.commit()
    return plain, row.id


@pytest.fixture
def anon(client):
    with TestClient(app) as c:
        yield c


def all_routes():
    """(method, path) of every /api/v1 route, read from the OpenAPI schema so a new one is covered."""
    return [
        (method.upper(), path)
        for path, ops in app.openapi()["paths"].items()
        if path.startswith(PREFIX)
        for method in ops
    ]


def admin_routes():
    return [(m, p) for m, p in all_routes() if p.startswith(f"{PREFIX}/admin")]


# The token routes, covered by their own tests: the only three a token opens.
TOKEN_ROUTES = {
    ("GET", f"{PREFIX}/token/self"),
    ("POST", f"{PREFIX}/export"),
    ("POST", f"{PREFIX}/suggestions"),
}
# Routes that do not use get_current_user, so they never answer 401 for a missing session.
NO_LOGIN_ROUTES = {
    ("POST", f"{PREFIX}/login"),
    ("POST", f"{PREFIX}/signup"),
    ("POST", f"{PREFIX}/logout"),
    ("POST", f"{PREFIX}/auth/reset-password"),
    ("POST", f"{PREFIX}/invite-requests"),
    ("POST", f"{PREFIX}/invite-requests/status"),
    ("GET", f"{PREFIX}/health"),
}
# The inbox: a suggestions:write token writes through POST /suggestions, never reads or decides.
INBOX_ROUTES = {
    ("GET", f"{PREFIX}/suggestions"),
    ("GET", f"{PREFIX}/suggestions/count"),
    ("POST", f"{PREFIX}/suggestions/{{suggestion_id}}/accept"),
    ("POST", f"{PREFIX}/suggestions/{{suggestion_id}}/dismiss"),
}
KNOWN_ADMIN_ROUTES = {
    ("GET", f"{PREFIX}/admin/invites"),
    ("POST", f"{PREFIX}/admin/invites"),
    ("DELETE", f"{PREFIX}/admin/invites/{{invite_id}}"),
    ("POST", f"{PREFIX}/admin/password-resets"),
    ("GET", f"{PREFIX}/admin/invite-requests"),
    ("POST", f"{PREFIX}/admin/invite-requests/{{request_id}}/approve"),
    ("POST", f"{PREFIX}/admin/invite-requests/{{request_id}}/reject"),
    ("DELETE", f"{PREFIX}/admin/invite-requests/{{request_id}}"),
}


def call(client, method, path, headers):
    path = re.sub(r"\{[^}]+\}", "1", path)  # dummy id for every path parameter
    return client.request(method, path, headers=headers, json={})


def test_admin_routes_are_found():
    assert KNOWN_ADMIN_ROUTES <= set(admin_routes())


def test_the_allow_lists_name_real_routes():
    assert (TOKEN_ROUTES | NO_LOGIN_ROUTES) <= set(all_routes())


def test_a_token_alone_is_401_on_every_other_route(anon, token):
    headers = {"Authorization": f"Bearer {token[0]}"}
    routes = [r for r in all_routes() if r not in TOKEN_ROUTES | NO_LOGIN_ROUTES]
    assert len(routes) >= 20
    wrong = {
        f"{m} {p}": r.status_code
        for m, p in routes
        if (r := call(anon, m, p, headers)).status_code != 401
    }
    assert wrong == {}


def test_the_inbox_routes_are_in_the_sweep():
    assert INBOX_ROUTES <= set(all_routes()) - TOKEN_ROUTES - NO_LOGIN_ROUTES


def test_a_suggestions_write_token_alone_is_401_on_the_inbox_routes(anon, db, user):
    headers = bearer(add_token(db, user.id))
    row = Suggestion(
        user_id=user.id,
        type=SuggestionType.NEW_APPLICATION,
        company="Acme",
        job_title="Developer",
        source="api",
        source_key="scope-1",
    )
    db.add(row)
    db.commit()
    for method, path in sorted(INBOX_ROUTES):
        r = anon.request(
            method, path.replace("{suggestion_id}", str(row.id)), headers=headers
        )
        assert r.status_code == 401, (method, path, r.text)
    db.refresh(row)
    assert row.status == SuggestionStatus.PENDING


def test_admin_cookie_still_works_with_a_token_header_present(
    client, token, make_session
):
    make_session("tok")
    as_user(client, "tok")
    r = client.get(
        f"{PREFIX}/admin/invites", headers={"Authorization": f"Bearer {token[0]}"}
    )
    assert r.status_code == 200


def test_logout_with_only_a_token_is_a_204_no_op_and_the_token_still_works(
    anon, token, db, make_session
):
    # POST /logout answers 204 without a session (it is idempotent), not 401: it must not end any session
    session = make_session("other")
    headers = {"Authorization": f"Bearer {token[0]}"}
    assert anon.post(f"{PREFIX}/logout", headers=headers).status_code == 204
    assert db.get(Session, session.id) is not None
    assert anon.get(f"{PREFIX}/token/self", headers=headers).status_code == 200

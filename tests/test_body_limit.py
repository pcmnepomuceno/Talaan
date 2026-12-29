"""Every route reads at most 64 KiB, unless it calls `read_body` with its own limit. The numbers are
written out on purpose: changing a limit must change a test. The larger limits (256 KiB, 3.5 MiB)
are tested with their routes in tests/suggestions and tests/imports."""

import asyncio
import json
import re
import tracemalloc

import pytest
from fastapi import Request
from pydantic import BaseModel

from app.body_limit import BodyLimit, read_body
from app.imports.restore import MAX_BODY as RESTORE_LIMIT
from app.main import app
from tests.conftest import as_user
from tests.imports.helpers import COMMIT, PREVIEW, pre, row
from tests.suggestions.helpers import URL as SUGGESTIONS
from tests.suggestions.helpers import add_token, bearer

LIMIT = 65_536
SIGNUP = "/api/v1/signup"
JSON = {"Content-Type": "application/json"}


def sized(size):
    """A JSON object of exactly `size` bytes."""
    raw = json.dumps({"pad": ""}).encode()
    return raw[:-2] + b"x" * (size - len(raw)) + raw[-2:]


def chunks(raw):
    """A generator body: httpx sends no Content-Length for it."""
    for i in range(0, len(raw), 8192):
        yield raw[i : i + 8192]


def assert_too_large(r):
    assert r.status_code == 413, r.text[:200]
    assert r.json() == {"detail": "Request body is too large."}


def test_signup_over_the_limit(client):
    r = client.post(SIGNUP, content=sized(LIMIT + 1), headers=JSON)
    assert_too_large(r)
    assert r.headers["cache-control"] == "no-store"


def test_signup_over_the_limit_without_content_length(client):
    r = client.post(SIGNUP, content=chunks(sized(LIMIT + 1)), headers=JSON)
    assert "content-length" not in r.request.headers
    assert_too_large(r)


def test_signup_over_the_limit_with_a_false_content_length(client):
    headers = {**JSON, "Content-Length": "10"}
    assert_too_large(client.post(SIGNUP, content=sized(LIMIT + 1), headers=headers))


@pytest.mark.parametrize(
    "value", [str(LIMIT + 1), "abc", "-1", "9" * 5000], ids=["over", "text", "negative", "huge"]
)
def test_bad_content_length_is_refused_before_reading(client, value):
    headers = {**JSON, "Content-Length": value}
    assert_too_large(client.post(SIGNUP, content=b"{}", headers=headers))


@pytest.mark.parametrize("wrap", [bytes, chunks], ids=["content-length", "streamed"])
def test_exactly_the_limit_is_read(client, wrap):
    r = client.post(SIGNUP, content=wrap(sized(LIMIT)), headers=JSON)
    assert r.status_code == 422  # parsed, then refused for its missing fields


def test_a_new_route_gets_the_limit(client):
    class Body(BaseModel):
        pad: str

    def new_route(body: Body):
        return len(body.pad)

    before = list(app.router.routes)
    app.add_api_route("/new-route", new_route, methods=["POST"])
    try:
        ok = client.post("/new-route", content=sized(LIMIT), headers=JSON)
        over = client.post("/new-route", content=chunks(sized(LIMIT + 1)), headers=JSON)
    finally:
        app.router.routes[:] = before
    assert ok.status_code == 200
    assert_too_large(over)


def body_routes():
    """(method, path) of every route that declares a body, so a new one is covered. The routes that
    call read_body declare none."""
    return [
        (method.upper(), re.sub(r"\{\w+\}", "1", path))
        for path, ops in app.openapi()["paths"].items()
        for method, op in ops.items()
        if "requestBody" in op
    ]


def test_body_routes_finds_the_routes():
    assert ("POST", SIGNUP) in body_routes()
    assert ("PATCH", "/api/v1/applications/1") in body_routes()


@pytest.mark.parametrize(("method", "path"), body_routes())
def test_every_body_route_is_limited_without_login(client, method, path):
    assert_too_large(
        client.request(method, path, content=chunks(sized(LIMIT + 1)), headers=JSON)
    )


def test_cross_site_is_refused_first(client):
    headers = {**JSON, "Sec-Fetch-Site": "cross-site"}
    r = client.post(SIGNUP, content=sized(LIMIT + 1), headers=headers)
    assert r.status_code == 403


def test_a_route_that_reads_no_body_answers_as_usual(client, users):
    as_user(client, "tok-a")
    big = {"content": sized(LIMIT + 1), "headers": JSON}
    assert client.request("DELETE", "/api/v1/applications/1", **big).status_code == 404
    assert client.post("/api/v1/logout", **big).status_code == 204


@pytest.mark.parametrize("char", ["\U0001f600", "\x01"], ids=["emoji", "control"])
def test_the_largest_application_fits(client, users, char):
    as_user(client, "tok-a")
    name = "a" + char * 198 + "a"
    body = {
        "company": name,
        "job_name": name,
        "contact_website": "https://a.co/" + "a" * 1987,
        "job_url": "https://a.co/" + "\U0001f600" * 1987,
        "contact_email": "a" * 60 + "@example.com",
        "status": "interviewing",
        "salary": 2_147_483_647,
        "mode_of_work": "remote",
        "remarks": char * 5000,
        "date_applied": "2026-06-10",
    }
    raw = json.dumps(body, ensure_ascii=False).encode()  # as JSON.stringify sends it
    assert len(raw) > 30_000
    r = client.post("/api/v1/applications", content=raw, headers=JSON)
    assert r.status_code == 201, r.text[:200]


def test_the_larger_limits_still_apply(client, db, users):
    as_user(client, "tok-a")
    pad = "?" + "q" * 1500
    rows = [pre(i, job_url=f"https://jobs.example.test/{i}{pad}") for i in range(100)]
    full = [row(i, remarks="r" * 1500) for i in range(100)]
    items = [
        {
            "type": "discovered_job",
            "company": "Acme Test Co",
            "job_title": f"Engineer {i}",
            "source": "api",
            "job_url": f"https://jobs.example.test/{i}{pad}",
        }
        for i in range(50)
    ]
    token = bearer(add_token(db, users[0].id))
    for url, sent, headers in (
        (PREVIEW, rows, {}),
        (COMMIT, full, {}),
        (SUGGESTIONS, items, token),
    ):
        r = client.post(url, json={"items": sent}, headers=headers)
        assert int(r.request.headers["content-length"]) > LIMIT
        assert r.status_code == 200, r.text[:200]
        assert len(r.json()["results"]) == len(sent)
    # The import above already tracks these jobs: read and matched, not rejected.
    assert {x["status"] for x in r.json()["results"]} == {"already_tracked"}


def test_a_body_in_tiny_chunks_takes_little_memory():
    """Kept as separate objects, 2-byte chunks take about 60 times the size of the body."""
    raw = b"ab" * (RESTORE_LIMIT // 2)
    sent = 0
    got = []

    async def receive():
        nonlocal sent
        sent += 2
        more = sent < len(raw)
        return {"type": "http.request", "body": raw[sent - 2 : sent], "more_body": more}

    async def route(scope, receive, send):
        got.append(await read_body(Request(scope, receive), RESTORE_LIMIT))

    scope = {"type": "http", "method": "POST", "path": "/", "headers": []}
    tracemalloc.start()
    try:
        asyncio.run(BodyLimit(route)(scope, receive, None))
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert got == [raw]
    assert peak < 2 * len(raw), f"peak {peak / 1e6:.1f} MB"

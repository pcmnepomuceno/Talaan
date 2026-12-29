"""POST /api/v1/import/preview: duplicate flags per row, identity errors per row, no writes."""

import logging

import pytest
from sqlalchemy import Engine, event

from app import config
from app.applications import job_url
from app.applications.models import JobApplication
from app.auth.models import RateLimitEvent
from tests.conftest import as_user
from tests.imports.helpers import PREVIEW, SENTINEL, add_app, pre
from tests.suggestions.helpers import add_token, bearer


@pytest.fixture(autouse=True)
def pinned_limit(monkeypatch):
    monkeypatch.setattr(config, "IMPORT_PREVIEW_USER_LIMIT", 30)
    monkeypatch.setattr(config, "IMPORT_PREVIEW_USER_WINDOW_SECONDS", 3600)


@pytest.fixture
def me(client, users):
    as_user(client, "tok-a")
    return users[0]


def post(client, items):
    return client.post(PREVIEW, json={"items": items})


def results(r):
    assert r.status_code == 200, r.text
    return r.json()["results"]


def test_requires_a_session(client):
    assert post(client, [pre()]).status_code == 401


def test_a_bearer_token_is_401(client, db, me):
    as_user(client, None)
    token = add_token(db, me.id)
    r = client.post(PREVIEW, json={"items": [pre()]}, headers=bearer(token))
    assert r.status_code == 401


def test_untracked_row(client, me):
    assert results(post(client, [pre()])) == [
        {"index": 0, "tracked": False, "repeat_of": None, "errors": [], "near": None}
    ]


def test_tracked_by_url(client, db, me):
    add_app(
        db,
        me,
        company="Other Co",
        job_name="Other",
        job_url="https://jobs.example.test/0",
        job_url_key=job_url.key("https://jobs.example.test/0"),
    )
    assert results(post(client, [pre(0)]))[0]["tracked"] is True


def test_tracked_by_company_and_job_in_any_case(client, db, me):
    add_app(db, me, company="ACME test CO", job_name="engineer 7")
    r = results(post(client, [pre(7, job_url=...)]))
    assert r[0]["tracked"] is True


def test_another_users_application_is_not_tracked(client, db, users):
    as_user(client, "tok-a")
    add_app(db, users[1], company="Acme Test Co", job_name="Engineer 3")
    assert results(post(client, [pre(3, job_url=...)]))[0]["tracked"] is False


def test_near_match_is_flagged(client, db, me):
    row = add_app(db, me, company="Acme Inc", job_name="Engineer 1")
    r = results(post(client, [pre(1, company="Acme Corporation")]))
    assert r[0]["tracked"] is False
    assert r[0].get("near") == {
        "id": row.id,
        "company": "Acme Inc",
        "job_name": "Engineer 1",
    }


def test_sharp_s_company_is_near_not_tracked(client, db, me):
    # SQL lower() keeps 'ß', so this is not tracked; the casefolded words match, so it is near.
    row = add_app(db, me, company="Straße GmbH", job_name="Engineer 1")
    r = results(post(client, [pre(1, company="STRASSE GmbH")]))
    assert r[0]["tracked"] is False
    assert r[0]["near"] == {
        "id": row.id,
        "company": "Straße GmbH",
        "job_name": "Engineer 1",
    }


def test_tracked_row_has_no_near(client, db, me):
    add_app(db, me, company="Acme Inc", job_name="Engineer 1")
    add_app(db, me, company="Acme Corp", job_name="Engineer 1")  # exact match
    r = results(post(client, [pre(1, company="Acme Corp")]))
    assert r[0]["tracked"] is True
    assert "near" in r[0] and r[0]["near"] is None


def test_repeated_and_invalid_rows_have_no_near(client, db, me):
    add_app(db, me, company="Acme Inc", job_name="Engineer 1")
    again = pre(1, company="Acme Corp")
    r = results(post(client, [again, again, pre(2, company="")]))
    assert [x["repeat_of"] for x in r] == [None, 0, None]
    assert all("near" in x for x in r)
    assert [x["near"] is None for x in r] == [False, True, True]


def test_another_users_application_is_never_near(client, db, users):
    as_user(client, "tok-a")
    add_app(db, users[1], company="Acme Inc", job_name="Engineer 3")
    r = results(post(client, [pre(3, company="Acme Corp")]))
    assert "near" in r[0] and r[0]["near"] is None


def test_near_uses_one_query(client, db, me):
    add_app(db, me, company="Acme Inc", job_name="Engineer 1")
    fetches = []

    def record(conn, cursor, statement, parameters, context, executemany):
        if "FROM job_applications" in statement:  # the one fetch, and no per-row check
            fetches.append(statement)

    event.listen(Engine, "before_cursor_execute", record)
    try:
        results(post(client, [pre(i, company="Acme Corp") for i in range(3)]))
    finally:
        event.remove(Engine, "before_cursor_execute", record)
    assert len(fetches) == 1


def test_tracked_ignoring_commas_word_end_periods_and_spaces(client, db, me):
    add_app(db, me, company="Webcast Technologies, Inc", job_name="Engineer 1")
    r = results(
        post(
            client,
            [
                pre(1, company=" Webcast  Technologies, Inc. ", job_url=...),
                pre(1, company="Webcast Technologies Corp", job_url=...),
            ],
        )
    )
    assert [x["tracked"] for x in r] == [True, False]
    assert r[0]["near"] is None


def test_repeat_in_the_paste_ignores_commas_word_end_periods_and_spaces(client, me):
    r = results(
        post(
            client,
            [
                pre(1, company="Acme, Inc", job_url=...),
                pre(1, company="Acme  Inc.", job_url=...),
                pre(1, company="C++", job_url=...),
                pre(1, company="C#", job_url=...),
                pre(1, company="C", job_url=...),
                pre(1, company=".NET", job_url=...),
                pre(1, company="NET", job_url=...),
            ],
        )
    )
    assert [x["repeat_of"] for x in r] == [None, 0, None, None, None, None, None]


def test_repeat_of_inside_the_paste(client, me):
    r = results(
        post(
            client,
            [
                pre(1),
                pre(2, job_url="https://jobs.example.test/1"),  # same URL as row 0
                pre(1, job_url=...),  # row 0's company and job name, no URL
                pre(5),
            ],
        )
    )
    assert [x["repeat_of"] for x in r] == [None, 0, 0, None]
    assert [x["tracked"] for x in r] == [False] * 4


def test_identity_errors_per_row_by_field(client, me):
    r = results(
        post(
            client,
            [
                pre(0, company=""),
                pre(1, job_name="x" * 201),
                pre(2, job_url="javascript:alert(1)"),
                pre(3, company="a\x00b"),
                pre(4),
            ],
        )
    )
    assert [[e["field"] for e in x["errors"]] for x in r] == [
        ["company"],
        ["job_name"],
        ["job_url"],
        ["company"],
        [],
    ]
    assert all(x["tracked"] is False and x["repeat_of"] is None for x in r[:4])


def test_an_unknown_key_is_an_error_without_a_field(client, me):
    r = results(post(client, [{**pre(), f"{SENTINEL}key": 1}]))
    assert r[0]["errors"][0]["field"] is None
    assert SENTINEL not in str(r)


def test_writes_no_application(client, db, me):
    post(client, [pre(i) for i in range(5)])
    assert db.query(JobApplication).count() == 0


@pytest.mark.parametrize("items", [[], [pre(i) for i in range(201)]])
def test_item_count_out_of_range_is_422(client, me, items):
    assert post(client, items).status_code == 422


def test_body_shape_is_422(client, me):
    assert client.post(PREVIEW, json=[pre()]).status_code == 422
    assert client.post(PREVIEW, json={"items": [pre()], "x": 1}).status_code == 422


def test_413_by_content_length_before_reading(client, me):
    r = client.post(
        PREVIEW,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert r.status_code == 413


def test_streamed_body_over_256_kib_is_413(client, me):
    r = client.post(PREVIEW, json={"items": [pre(company="x" * (257 * 1024))]})
    assert r.status_code == 413


def test_31st_attempt_is_429(client, me):
    for _ in range(30):
        assert post(client, [pre()]).status_code == 200
    r = post(client, [pre()])
    assert r.status_code == 429
    assert "Retry-After" in r.headers


def test_sentinel_is_never_echoed(client, db, me, caplog):
    caplog.set_level(logging.DEBUG)
    r = post(
        client,
        [
            pre(company=SENTINEL + "co", job_name=...),
            pre(job_url=f"{SENTINEL}://bad"),
            {**pre(), SENTINEL: SENTINEL},
            pre(company=SENTINEL),
        ],
    )
    assert r.status_code == 200
    assert SENTINEL not in r.text
    assert SENTINEL not in caplog.text
    r = client.post(PREVIEW, json={"items": [pre(company=SENTINEL * 60_000)]})
    assert SENTINEL not in r.text
    assert SENTINEL not in caplog.text


def events(db):
    return db.query(RateLimitEvent).count()


def test_unauthenticated_oversized_request_is_401_and_not_counted(client, db):
    r = client.post(
        PREVIEW,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert r.status_code == 401  # not 413: the body is never looked at
    assert events(db) == 0


def test_a_413_and_a_422_count_against_the_limit(client, db, me):
    client.post(
        PREVIEW,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert client.post(PREVIEW, json=[pre()]).status_code == 422
    assert events(db) == 2


def test_a_row_lists_at_most_50_errors(client, me):
    junk = {f"k{i}": 0 for i in range(500)}
    r = client.post(PREVIEW, json={"items": [pre(company="", **junk), pre(1)]})
    assert r.status_code == 200, r.text[:200]
    bad, good = r.json()["results"]
    assert len(bad["errors"]) == 50
    assert bad["errors"][0]["field"] == "company"
    assert good["errors"] == []

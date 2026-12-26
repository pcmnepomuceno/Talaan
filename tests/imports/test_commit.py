"""POST /api/v1/import: the ticked rows become applications, all or nothing."""

import logging
from datetime import date, datetime, timezone

import pytest
from sqlalchemy import insert

from app import config
from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.auth.models import RateLimitEvent
from app.suggestions import schemas
from app.suggestions.models import Suggestion
from tests.conftest import as_user
from tests.imports.helpers import COMMIT, PREVIEW, SENTINEL, add_app, row
from tests.suggestions.helpers import add_token, bearer

# 2026-06-15 10:00 PHT: today in PHT is 2026-06-15.
NOW = datetime(2026, 6, 15, 2, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def pinned(monkeypatch):
    monkeypatch.setattr(schemas, "_now", lambda: NOW)
    monkeypatch.setattr(config, "IMPORT_USER_LIMIT", 10)
    monkeypatch.setattr(config, "IMPORT_USER_WINDOW_SECONDS", 3600)
    monkeypatch.setattr(config, "IMPORT_PREVIEW_USER_LIMIT", 30)
    monkeypatch.setattr(config, "IMPORT_PREVIEW_USER_WINDOW_SECONDS", 3600)


@pytest.fixture
def me(client, users):
    as_user(client, "tok-a")
    return users[0]


def post(client, items):
    return client.post(COMMIT, json={"items": items})


def count(db, user):
    return db.query(JobApplication).filter_by(created_by=user.id).count()


def seed(db, user, n):
    """n applications by bulk insert (no per-row ORM work)."""
    db.execute(
        insert(JobApplication),
        [
            {
                "company": "Seed Co",
                "job_name": f"Seed {i}",
                "status": ApplicationStatus.APPLIED,
                "mode_of_work": ModeOfWork.REMOTE,
                "created_by": user.id,
            }
            for i in range(n)
        ],
    )
    db.commit()


def test_requires_a_session(client):
    assert post(client, [row()]).status_code == 401


def test_a_bearer_token_is_401(client, db, me):
    as_user(client, None)
    token = add_token(db, me.id)
    r = client.post(COMMIT, json={"items": [row()]}, headers=bearer(token))
    assert r.status_code == 401
    assert count(db, me) == 0


def test_creates_the_rows_with_the_given_fields(client, db, me):
    r = post(
        client,
        [
            row(
                0,
                remarks="Source: LinkedIn",
                status="interviewing",
                mode_of_work="hybrid",
            ),
            row(1, status="saved", date_applied=...),
        ],
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["created"] == 2
    assert [x["status"] for x in body["results"]] == ["created", "created"]
    a, b = (db.get(JobApplication, x["id"]) for x in body["results"])
    assert (a.company, a.job_name, a.job_url) == (
        "Acme Test Co",
        "Engineer 0",
        "https://jobs.example.test/0",
    )
    assert a.status is ApplicationStatus.INTERVIEWING
    assert a.mode_of_work is ModeOfWork.HYBRID
    assert a.date_applied == date(2026, 6, 10)
    assert a.remarks == "Source: LinkedIn"
    assert a.created_by == me.id
    assert a.job_url_key == job_url.key("https://jobs.example.test/0")
    # A saved row with no date keeps null.
    assert b.status is ApplicationStatus.SAVED and b.date_applied is None


def test_a_null_mode_saves_not_set(client, db, me):
    r = post(client, [row(0, mode_of_work=None)])
    assert r.status_code == 200, r.text
    assert db.get(JobApplication, r.json()["results"][0]["id"]).mode_of_work is None


@pytest.mark.parametrize(
    "bad, field",
    [
        ({"extra": 1}, None),
        ({"date_applied": ...}, "date_applied"),  # non-saved row, no date
        ({"date_applied": None}, "date_applied"),
        ({"status": "under review"}, "status"),
        ({"mode_of_work": ...}, "mode_of_work"),
        ({"mode_of_work": "onsite"}, "mode_of_work"),
        ({"mode_of_work": ""}, "mode_of_work"),
        ({"company": ""}, "company"),
        ({"job_url": "javascript:alert(1)"}, "job_url"),
        ({"remarks": "x" * 5001}, "remarks"),
        ({"allow_duplicate": "yes"}, "allow_duplicate"),
        ({"date_applied": "10/06/2026"}, "date_applied"),
    ],
)
def test_a_bad_row_is_422_and_writes_nothing(client, db, me, bad, field):
    r = post(client, [row(0), row(1, **bad), row(2)])
    assert r.status_code == 422
    errors = r.json()["detail"]
    assert all(e["input"] is None for e in errors)
    assert errors[0]["loc"][:3] == ["body", "items", 1]
    assert errors[0]["loc"][3:] == ([field] if field else [])
    assert count(db, me) == 0


@pytest.mark.parametrize(
    "day, ok",
    [
        ("1999-12-31", False),
        ("2000-01-01", True),
        ("2026-06-16", True),  # tomorrow in Manila
        ("2026-06-17", False),  # the day after tomorrow
    ],
)
def test_date_applied_window(client, db, me, day, ok):
    r = post(client, [row(date_applied=day)])
    if ok:
        assert r.status_code == 200, r.text
        assert db.query(JobApplication).one().date_applied == date.fromisoformat(day)
    else:
        assert r.status_code == 422
        assert r.json()["detail"][0]["loc"] == ["body", "items", 0, "date_applied"]
        assert count(db, me) == 0


def test_date_window_follows_the_manila_day(client, me, monkeypatch):
    # 17:00 UTC on the 15th is already the 16th in Manila, so the 17th is tomorrow.
    monkeypatch.setattr(
        schemas, "_now", lambda: datetime(2026, 6, 15, 17, 0, tzinfo=timezone.utc)
    )
    assert post(client, [row(date_applied="2026-06-17")]).status_code == 200


def test_an_unknown_key_name_is_never_echoed(client, me):
    r = post(client, [{**row(), f"{SENTINEL}key": 1}])
    assert r.status_code == 422
    assert SENTINEL not in r.text


@pytest.mark.parametrize("items", [[], [row(i) for i in range(201)]])
def test_item_count_out_of_range_is_422(client, db, me, items):
    assert post(client, items).status_code == 422
    assert count(db, me) == 0


def test_200_rows_are_accepted(client, db, me):
    r = post(client, [row(i) for i in range(200)])
    assert r.status_code == 200, r.text
    assert count(db, me) == 200


def test_413_by_content_length_before_reading(client, me):
    r = client.post(
        COMMIT,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert r.status_code == 413


def test_tracked_and_repeated_rows_are_skipped(client, db, me, users):
    add_app(db, me, company="Acme Test Co", job_name="Tracked One")
    add_app(db, users[1], company="Acme Test Co", job_name="Theirs")
    r = post(
        client,
        [
            row(0, job_name="tracked one", job_url=...),  # tracked by name, any case
            row(1),
            row(2, job_url="https://jobs.example.test/1"),  # repeat of row 1 by URL
            row(3, job_name="ENGINEER 1", job_url=...),  # repeat of row 1 by name
            row(4, job_name="Theirs", job_url=...),  # another user's: not tracked
        ],
    )
    assert r.status_code == 200, r.text
    assert [(x["status"], x.get("reason")) for x in r.json()["results"]] == [
        ("skipped", "tracked"),
        ("created", None),
        ("skipped", "repeat"),
        ("skipped", "repeat"),
        ("created", None),
    ]
    assert r.json()["created"] == 2
    assert count(db, me) == 3


def test_punctuation_variants_are_skipped_as_tracked_and_repeat(client, db, me):
    add_app(db, me, company="Webcast Technologies, Inc", job_name="Tracked One")
    r = post(
        client,
        [
            row(
                0,
                company="Webcast Technologies, Inc.",
                job_name="tracked one.",
                job_url=...,
            ),
            row(1, company="Acme, Inc", job_url=...),
            row(1, company="Acme Inc.", job_url=...),
            row(2, company="C++", job_url=...),
            row(2, company="C#", job_url=...),
        ],
    )
    assert r.status_code == 200, r.text
    assert [(x["status"], x.get("reason")) for x in r.json()["results"]] == [
        ("skipped", "tracked"),
        ("created", None),
        ("skipped", "repeat"),
        ("created", None),
        ("created", None),
    ]
    assert count(db, me) == 4


def test_allow_duplicate_creates_tracked_and_repeated_rows(client, db, me):
    add_app(db, me, company="Acme Test Co", job_name="Engineer 0")
    r = post(
        client,
        [
            row(0, job_url=..., allow_duplicate=True),
            row(1),
            row(1, allow_duplicate=True),
        ],
    )
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 3
    assert count(db, me) == 4


def test_1995_plus_10_is_409_and_writes_nothing(client, db, me):
    seed(db, me, 1995)
    r = post(client, [row(i) for i in range(10)])
    assert r.status_code == 409
    assert r.json() == {
        "detail": "You can have at most 2000 applications. Import fewer rows."
    }
    assert count(db, me) == 1995


def test_1995_plus_5_is_fine(client, db, me):
    seed(db, me, 1995)
    assert post(client, [row(i) for i in range(5)]).status_code == 200
    assert count(db, me) == 2000


def test_1995_plus_6_is_409_and_writes_nothing(client, db, me):
    seed(db, me, 1995)
    assert post(client, [row(i) for i in range(6)]).status_code == 409
    assert count(db, me) == 1995


def test_a_user_over_the_cap_can_still_import_rows_that_are_all_skipped(client, db, me):
    seed(db, me, 1999)
    add_app(db, me, job_name="Engineer 0")
    add_app(db, me, job_name="Engineer 1")  # 2001 in all
    r = post(client, [row(0, job_url=...), row(1, job_url=...)])
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 0
    assert [(x["status"], x["reason"]) for x in r.json()["results"]] == [
        ("skipped", "tracked")
    ] * 2
    assert count(db, me) == 2001


def test_skipped_rows_do_not_count_toward_the_cap(client, db, me):
    seed(db, me, 1995)
    add_app(db, me, job_name="Engineer 0")  # 1996
    items = [row(0, job_url=...)] + [row(i) for i in range(1, 6)]  # 1 tracked, 5 new
    r = post(client, items)
    assert r.status_code == 409  # 1996 + 5 > 2000
    r = post(client, items[:5])  # 1 tracked, 4 new: 1996 + 4 = 2000
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 4


def test_a_preview_after_a_commit_shows_every_row_tracked(client, db, me):
    items = [row(i) for i in range(5)]
    assert post(client, items).status_code == 200
    r = client.post(
        PREVIEW,
        json={
            "items": [
                {k: x[k] for k in ("company", "job_name", "job_url")} for x in items
            ]
        },
    )
    assert [x["tracked"] for x in r.json()["results"]] == [True] * 5


def test_a_suggestion_for_an_imported_job_is_already_tracked(client, db, me):
    assert post(client, [row(0)]).status_code == 200
    as_user(client, None)
    token = add_token(db, me.id)
    r = client.post(
        "/api/v1/suggestions",
        json={
            "items": [
                {
                    "type": "new_application",
                    "company": "Acme Test Co",
                    "job_title": "Engineer 0",
                    "job_url": "https://jobs.example.test/0",
                    "source": "gmail_script",
                    "source_key": "msg-import-1",
                }
            ]
        },
        headers=bearer(token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["results"][0]["status"] == "already_tracked"
    assert db.query(Suggestion).count() == 0


def test_11th_attempt_is_429(client, me):
    for i in range(10):
        assert post(client, [row(i)]).status_code == 200
    r = post(client, [row(50)])
    assert r.status_code == 429
    assert "Retry-After" in r.headers


def test_a_rejected_attempt_still_counts(client, me):
    for _ in range(10):
        assert post(client, [row(status="nope")]).status_code == 422
    assert post(client, [row()]).status_code == 429


def test_sentinel_is_never_echoed(client, db, me, caplog):
    caplog.set_level(logging.DEBUG)
    ok = post(client, [row(company=SENTINEL, remarks=SENTINEL)])
    assert ok.status_code == 200
    assert SENTINEL not in ok.text
    bad = post(
        client,
        [
            row(1, company=SENTINEL, status=SENTINEL),
            row(2, mode_of_work=SENTINEL, date_applied=SENTINEL),
            row(3, job_url=f"{SENTINEL}://x", remarks=SENTINEL * 1000),
            {**row(4), SENTINEL: SENTINEL},
        ],
    )
    assert bad.status_code == 422
    assert SENTINEL not in bad.text
    assert SENTINEL not in caplog.text


def test_unauthenticated_oversized_request_is_401_and_not_counted(client, db):
    r = client.post(
        COMMIT,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert r.status_code == 401  # not 413: the body is never looked at
    assert db.query(RateLimitEvent).count() == 0


def test_a_413_and_a_bad_shape_count_against_the_limit(client, db, me):
    client.post(
        COMMIT,
        content=b"{}",
        headers={
            "Content-Length": str(256 * 1024 + 1),
            "Content-Type": "application/json",
        },
    )
    assert client.post(COMMIT, json=[row()]).status_code == 422
    assert db.query(RateLimitEvent).count() == 2


def test_near_row_is_created_without_allow_duplicate(client, db, me):
    # "Might be the same" is a flag only: the commit never skips a near row.
    add_app(db, me, company="Acme Inc", job_name="Engineer 1")
    r = post(client, [row(1, company="Acme Corporation")])
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 1
    assert count(db, me) == 2

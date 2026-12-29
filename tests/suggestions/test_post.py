"""POST /api/v1/suggestions: token auth, batch limits, per-item validation, dedupe, already_tracked,
the pending cap and status_change matching."""

import hashlib
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import Depends, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.auth import api_tokens
from app.database import get_db
from app.main import app
from app.suggestions import router as suggestions_router
from app.suggestions import schemas
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.users.models import User
from tests.conftest import as_user
from tests.suggestions.helpers import URL, add_token, assert_no_private_keys, bearer

MARKER = "ZqxMarker"
# 2026-06-15 10:00 PHT (02:00 UTC): today in PHT is 2026-06-15.
NOW = datetime(2026, 6, 15, 2, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def pinned_clock(monkeypatch):
    monkeypatch.setattr(schemas, "_now", lambda: NOW)


@pytest.fixture
def token(db, user):
    return add_token(db, user.id)


@pytest.fixture
def other(db):
    u = User(email="other@example.com", password_hash="x", account_name="Other")
    db.add(u)
    db.commit()
    return u


def item(n=0, **changes):
    base = {
        "type": "new_application",
        "company": "Acme",
        "job_title": f"Developer {n}",
        "source": "gmail_script",
        "source_key": f"msg-{n}",
    }
    return {k: v for k, v in {**base, **changes}.items() if v is not ...}


def post(client, token, items, **kw):
    r = client.post(URL, json={"items": items}, headers=bearer(token), **kw)
    if r.status_code == 200:
        assert_no_private_keys(r.json())
    return r


def results(r):
    assert r.status_code == 200, r.text
    return r.json()["results"]


def statuses(r):
    return [x["status"] for x in results(r)]


def rows(db, user_id, **filters):
    return (
        db.query(Suggestion)
        .filter_by(user_id=user_id, **filters)
        .order_by(Suggestion.id)
        .all()
    )


def add_app(db, owner_id, company="Acme", job_name="Developer 0", url=None):
    row = JobApplication(
        company=company,
        job_name=job_name,
        job_url=url,
        job_url_key=job_url.key(url) if url else None,
        status=ApplicationStatus.APPLIED,
        mode_of_work=ModeOfWork.REMOTE,
        created_by=owner_id,
    )
    db.add(row)
    db.commit()
    return row.id


def add_pending(db, user_id, n, status=SuggestionStatus.PENDING):
    for i in range(n):
        db.add(
            Suggestion(
                user_id=user_id,
                type=SuggestionType.NEW_APPLICATION,
                status=status,
                company="Seed",
                job_title=f"Seed {i}",
                source="api",
                source_key=f"seed-{status.value}-{i}",
            )
        )
    db.commit()


def reasons(r):
    return [e for x in results(r) for e in x.get("errors", [])]


# --- auth -------------------------------------------------------------------------------------


def test_export_only_token_is_403(client, db, user):
    t = add_token(db, user.id, scopes=("export:read",))
    assert post(client, t, [item()]).status_code == 403
    assert rows(db, user.id) == []


def test_cookie_only_is_401(client, db, user, make_session):
    make_session("tok")
    as_user(client, "tok")
    r = client.post(URL, json={"items": [item()]})
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"
    assert rows(db, user.id) == []


def test_no_auth_is_401(client):
    assert client.post(URL, json={"items": [item()]}).status_code == 401


def test_revoked_token_is_401(client, db, user):
    t = add_token(db, user.id, revoked=True)
    assert post(client, t, [item()]).status_code == 401
    assert rows(db, user.id) == []


def test_user_deleted_after_token_auth_is_401(client, db, user, token):
    def writer_then_delete(request: Request, session: Session = Depends(get_db)) -> int:
        user_id = api_tokens.suggestion_writer(request, session)
        session.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
        session.commit()
        return user_id

    user_id = user.id
    app.dependency_overrides[api_tokens.suggestion_writer] = writer_then_delete
    r = post(client, token, [item()])
    assert r.status_code == 401
    assert db.query(Suggestion).filter_by(user_id=user_id).count() == 0


# --- batch ------------------------------------------------------------------------------------


def test_fifty_items_are_all_created(client, db, user, token):
    r = post(client, token, [item(i) for i in range(50)])
    res = results(r)
    assert [x["index"] for x in res] == list(range(50))
    assert all(x["status"] == "created" and isinstance(x["id"], int) for x in res)
    assert len(rows(db, user.id)) == 50


def test_fifty_one_items_is_422_and_nothing_is_stored(client, db, user, token):
    assert post(client, token, [item(i) for i in range(51)]).status_code == 422
    assert rows(db, user.id) == []


@pytest.mark.parametrize(
    "body",
    [
        [],
        {},
        {"items": {}},
        {"items": [], "extra": 1},
        {"Items": []},
        "items",
        None,
    ],
)
def test_wrong_top_level_shape_is_422(client, token, body):
    r = client.post(URL, json=body, headers=bearer(token))
    assert r.status_code == 422
    assert r.json()["detail"][0]["input"] is None


def test_malformed_json_is_422_without_echo(client, token):
    for raw in [
        b'{"items": [' + MARKER.encode(),
        b"\xff\xfe" + MARKER.encode(),
        b"[" * 100_000,
    ]:
        r = client.post(
            URL,
            content=raw,
            headers={**bearer(token), "content-type": "application/json"},
        )
        assert r.status_code == 422, raw[:20]
        assert MARKER not in r.text


def test_body_over_256_kib_is_413(client, db, user, token):
    big = [item(i, company="x" * 200, job_title="y" * 200) for i in range(50)]
    raw = json.dumps({"items": big, "pad": "z" * 256 * 1024}).encode()
    r = client.post(
        URL, content=raw, headers={**bearer(token), "content-type": "application/json"}
    )
    assert r.status_code == 413
    assert rows(db, user.id) == []


def test_large_content_length_header_is_413_before_reading(client, token):
    headers = {
        **bearer(token),
        "content-type": "application/json",
        "content-length": str(256 * 1024 + 1),
    }
    assert client.post(URL, content=b"{}", headers=headers).status_code == 413


@pytest.mark.parametrize("value", ["abc", "-1", "1.5", "+5", "1_0", " 5"])
def test_invalid_content_length_header_is_413(client, token, value):
    headers = {
        **bearer(token),
        "content-type": "application/json",
        "content-length": value,
    }
    assert client.post(URL, content=b"{}", headers=headers).status_code == 413


def test_forged_small_content_length_still_stops_at_256_kib(client, db, user, token):
    raw = json.dumps({"items": [item()], "pad": "z" * 300 * 1024}).encode()
    headers = {
        **bearer(token),
        "content-type": "application/json",
        "content-length": "10",
    }
    assert client.post(URL, content=raw, headers=headers).status_code == 413
    assert rows(db, user.id) == []


def test_streamed_body_without_content_length_stops_at_256_kib(client, db, user, token):
    def chunks():
        yield b'{"items": [], "pad": "'
        for _ in range(300):
            yield b"z" * 1024
        yield b'"}'

    r = client.post(
        URL,
        content=chunks(),
        headers={**bearer(token), "content-type": "application/json"},
    )
    assert r.status_code == 413
    assert rows(db, user.id) == []


def test_one_invalid_item_rejects_only_that_item(client, db, user, token):
    r = post(client, token, [item(0), item(1, company=""), item(2)])
    res = results(r)
    assert [x["status"] for x in res] == ["created", "rejected", "created"]
    assert res[1] == {
        "index": 1,
        "status": "rejected",
        "errors": [
            {"field": "company", "reason": "String should have at least 1 character"}
        ],
    }
    assert len(rows(db, user.id)) == 2


def test_an_item_that_is_not_an_object_is_rejected_with_no_field(client, token):
    res = results(post(client, token, ["text", 3, None, [item()]]))
    assert all(
        x["status"] == "rejected" and x["errors"][0]["field"] is None for x in res
    )


def test_nul_in_company_is_rejected(client, db, user, token):
    res = results(post(client, token, [item(company="Ac\x00me")]))
    assert res[0]["status"] == "rejected"
    assert res[0]["errors"] == [
        {"field": "company", "reason": "Value error, Must not contain null characters."}
    ]
    assert rows(db, user.id) == []


@pytest.mark.parametrize("field", ["company", "job_title", "source_key", "rule_label"])
def test_lone_surrogate_is_rejected_never_a_500(client, db, user, token, field):
    # ASCII on the wire; the server's json.loads decodes the escape to a lone surrogate.
    raw = json.dumps({"items": [item(**{field: "PLACEHOLDER"})]}).replace(
        "PLACEHOLDER", "a\\ud800b"
    )
    r = client.post(
        URL, content=raw, headers={**bearer(token), "content-type": "application/json"}
    )
    res = results(r)
    assert res[0]["status"] == "rejected"
    assert [e["field"] for e in res[0]["errors"]] == [field]
    assert rows(db, user.id) == []


def test_lone_surrogate_in_an_unknown_key_is_a_rejected_item(client, token):
    raw = json.dumps({"items": [item()]}).replace(
        '"source": ', '"x\\ud800": 1, "source": '
    )
    r = client.post(
        URL, content=raw, headers={**bearer(token), "content-type": "application/json"}
    )
    res = results(r)
    assert res[0]["status"] == "rejected" and res[0]["errors"][0]["field"] is None


def test_javascript_url_is_rejected(client, token):
    res = results(post(client, token, [item(job_url="javascript:alert(1)")]))
    assert res[0]["status"] == "rejected"
    assert res[0]["errors"][0]["field"] == "job_url"


@pytest.mark.parametrize(
    ("day", "ok"),
    [
        ("1999-12-31", False),
        ("2000-01-01", True),
        ("2026-06-15", True),
        ("2026-06-16", True),  # PHT today + 1
        ("2026-06-17", False),
    ],
)
def test_event_date_range(client, token, day, ok):
    res = results(post(client, token, [item(event_date=day)]))
    assert res[0]["status"] == ("created" if ok else "rejected")
    if not ok:
        assert res[0]["errors"][0]["field"] == "event_date"


def test_event_date_window_follows_the_pht_day(client, token, monkeypatch):
    # 2026-06-15 17:00 UTC is already 2026-06-16 01:00 PHT, so 2026-06-17 is tomorrow there.
    monkeypatch.setattr(
        schemas, "_now", lambda: datetime(2026, 6, 15, 17, 0, tzinfo=timezone.utc)
    )
    assert statuses(post(client, token, [item(event_date="2026-06-17")])) == ["created"]


@pytest.mark.parametrize("extra", ["subject", "body"])
def test_subject_and_body_keys_are_rejected(client, db, user, token, extra):
    res = results(post(client, token, [item(**{extra: "Interview invitation"})]))
    assert res[0]["status"] == "rejected"
    # An unknown key is the client's own text, so it is never echoed.
    assert res[0]["errors"] == [
        {"field": None, "reason": "Extra inputs are not permitted"}
    ]
    assert rows(db, user.id) == []


def test_error_reasons_never_contain_the_submitted_value(client, token):
    bad = [
        item(type=MARKER),
        item(company=MARKER * 30),
        item(job_title=MARKER + "\x00"),
        item(proposed_status=MARKER),
        item(event_date=MARKER),
        item(job_url=f"javascript:{MARKER}"),
        item(job_url=f"https://{MARKER}.com/{'a' * 2000}"),
        item(source=MARKER),
        item(source_key=MARKER * 30),
        item(rule_label=MARKER * 10),
        item(from_domain=f"{MARKER}..com"),
        item(from_domain=MARKER),
        item(**{MARKER: 1}),
        MARKER,
    ]
    r = post(client, token, bad)
    assert set(statuses(r)) == {"rejected"}
    assert MARKER.lower() not in r.text.lower()


def test_from_domain_is_lowercased_and_rule_label_stripped(client, db, user, token):
    post(
        client,
        token,
        [item(from_domain=" Mail.JobStreet.com ", rule_label="  interview  ")],
    )
    (row,) = rows(db, user.id)
    assert (row.from_domain, row.rule_label) == ("mail.jobstreet.com", "interview")


# --- status rules -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "changes",
    [
        {"type": "status_change"},
        {"type": "discovered_job", "proposed_status": "applied"},
        {"type": "new_application", "proposed_status": "hired"},
    ],
)
def test_proposed_status_rules(client, token, changes):
    res = results(post(client, token, [item(**changes)]))
    assert res[0]["status"] == "rejected"
    assert res[0]["errors"][0]["field"] == "proposed_status"


@pytest.mark.parametrize(
    "changes",
    [
        {"type": "status_change", "proposed_status": "interviewing"},
        {"type": "discovered_job"},
        {"type": "new_application"},
        {"type": "new_application", "proposed_status": "applied"},
    ],
)
def test_proposed_status_allowed(client, token, changes):
    assert statuses(post(client, token, [item(**changes)])) == ["created"]


# --- duplicates -------------------------------------------------------------------------------


def test_two_identical_calls_give_created_then_duplicate(client, db, user, token):
    first = results(post(client, token, [item()]))
    assert statuses(post(client, token, [item()])) == ["duplicate"]
    (row,) = rows(db, user.id)
    assert first[0]["id"] == row.id


def test_same_source_key_twice_in_one_batch(client, db, user, token):
    assert statuses(
        post(client, token, [item(1, source_key="k"), item(2, source_key="k")])
    ) == [
        "created",
        "duplicate",
    ]
    assert len(rows(db, user.id)) == 1


def test_a_dismissed_row_stays_a_duplicate(client, db, user, token):
    post(client, token, [item()])
    (row,) = rows(db, user.id)
    row.status = SuggestionStatus.DISMISSED
    db.commit()
    assert statuses(post(client, token, [item()])) == ["duplicate"]


def test_source_key_is_stored_as_sha256_hex(client, db, user, token):
    post(client, token, [item(source_key="raw-key")])
    (row,) = rows(db, user.id)
    assert row.source_key == hashlib.sha256(b"raw-key").hexdigest()


def test_other_users_same_source_key_is_not_a_duplicate(client, db, user, token, other):
    db.add(
        Suggestion(
            user_id=other.id,
            type=SuggestionType.NEW_APPLICATION,
            company="A",
            job_title="B",
            source="api",
            source_key=hashlib.sha256(b"msg-0").hexdigest(),
        )
    )
    db.commit()
    assert statuses(post(client, token, [item()])) == ["created"]


def test_omitted_source_key_derives_from_the_url(client, db, user, token):
    a = item(
        1, source_key=..., job_url="https://jobs.example.com/view/1?utm_source=mail"
    )
    b = item(2, source_key=..., job_url="https://JOBS.example.com/view/1/?gclid=x#top")
    assert statuses(post(client, token, [a, b])) == ["created", "duplicate"]
    (row,) = rows(db, user.id)
    derived = "url:new_application::" + job_url.key("https://jobs.example.com/view/1")
    assert row.source_key == hashlib.sha256(derived.encode()).hexdigest()
    # stored as sent
    assert row.job_url == "https://jobs.example.com/view/1?utm_source=mail"
    assert row.job_url_key == job_url.key(row.job_url)


U = "https://jobs.example.com/view/9"


def keyless(**kw):
    return item(source_key=..., job_url=U, **kw)


def test_keyless_discovered_job_then_new_application_are_both_created(client, token):
    assert statuses(post(client, token, [keyless(type="discovered_job")])) == [
        "created"
    ]
    assert statuses(post(client, token, [keyless()])) == ["created"]


def test_keyless_status_changes_to_different_statuses_are_both_created(client, token):
    a = keyless(type="status_change", proposed_status="interviewing")
    b = keyless(type="status_change", proposed_status="offered")
    assert statuses(post(client, token, [a])) == ["created"]
    assert statuses(post(client, token, [b])) == ["created"]


def test_keyless_same_event_twice_is_a_duplicate(client, token):
    a = keyless(type="status_change", proposed_status="offered")
    assert statuses(post(client, token, [a])) == ["created"]
    assert statuses(post(client, token, [a])) == ["duplicate"]


def test_keyless_keys_differ_across_types(client, db, user, token):
    for kw in (
        {"type": "new_application"},
        {"type": "discovered_job"},
        {"type": "status_change", "proposed_status": "offered"},
    ):
        assert statuses(post(client, token, [keyless(**kw)])) == ["created"]
    assert len({r.source_key for r in rows(db, user.id)}) == 3


def test_omitted_source_key_without_url_is_rejected(client, token):
    res = results(post(client, token, [item(source_key=...)]))
    assert res[0]["status"] == "rejected"
    assert res[0]["errors"][0]["field"] == "source_key"


# --- already_tracked --------------------------------------------------------------------------


def test_url_differing_only_by_tracking_params_is_already_tracked(
    client, db, user, token
):
    add_app(
        db,
        user.id,
        company="Other Co",
        job_name="Other",
        url="https://jobs.example.com/view/7",
    )
    url = "https://jobs.example.com/view/7?utm_campaign=x&utm_source=y#apply"
    assert statuses(post(client, token, [item(job_url=url)])) == ["already_tracked"]
    assert rows(db, user.id) == []


@pytest.mark.parametrize("kind", ["new_application", "discovered_job"])
def test_company_and_title_in_another_case_is_already_tracked(
    client, db, user, token, kind
):
    add_app(db, user.id, company="ACME", job_name="DEVELOPER 0")
    assert statuses(
        post(client, token, [item(type=kind, company="acme", job_title="developer 0")])
    ) == ["already_tracked"]
    assert rows(db, user.id) == []


@pytest.mark.parametrize("kind", ["new_application", "discovered_job"])
def test_punctuation_and_spaces_do_not_hide_a_tracked_job(
    client, db, user, token, kind
):
    add_app(db, user.id, company="Webcast Technologies, Inc", job_name="Developer 0")
    posted = item(
        type=kind, company=" Webcast  Technologies, Inc. ", job_title="Developer, 0."
    )
    assert statuses(post(client, token, [posted])) == ["already_tracked"]
    assert rows(db, user.id) == []


@pytest.mark.parametrize(
    "company,title",
    [("C#", "Developer 0"), ("C", "Developer 0"), ("Acme", "Developer 1")],
)
def test_a_different_company_or_title_is_not_already_tracked(
    client, db, user, token, company, title
):
    add_app(db, user.id, company="C++", job_name="Developer 0")
    posted = item(company=company, job_title=title)
    assert statuses(post(client, token, [posted])) == ["created"]


def test_status_change_is_never_already_tracked(client, db, user, token):
    add_app(db, user.id)
    assert statuses(
        post(client, token, [item(type="status_change", proposed_status="offered")])
    ) == ["created"]


def test_other_users_application_does_not_make_it_already_tracked(
    client, db, user, token, other
):
    add_app(db, other.id, url="https://jobs.example.com/view/7")
    assert statuses(
        post(client, token, [item(job_url="https://jobs.example.com/view/7")])
    ) == ["created"]


# --- cap --------------------------------------------------------------------------------------


def test_cap_of_200_pending(client, db, user, token):
    add_pending(db, user.id, 199)
    assert statuses(post(client, token, [item(1), item(2), item(3)])) == [
        "created",
        "inbox_full",
        "inbox_full",
    ]
    assert len(rows(db, user.id, status=SuggestionStatus.PENDING)) == 200
    assert len([r for r in rows(db, user.id) if r.company == "Seed"]) == 199


def test_accepted_and_dismissed_rows_do_not_count(client, db, user, token):
    add_pending(db, user.id, 150, SuggestionStatus.ACCEPTED)
    add_pending(db, user.id, 150, SuggestionStatus.DISMISSED)
    assert statuses(post(client, token, [item(1)])) == ["created"]


def test_same_key_twice_at_the_cap_is_inbox_full_both_times(client, db, user, token):
    add_pending(db, user.id, 200)
    assert statuses(post(client, token, [item(1), item(1)])) == [
        "inbox_full",
        "inbox_full",
    ]


def test_duplicate_beats_already_tracked(client, db, user, token):
    post(client, token, [item()])
    add_app(db, user.id)  # Acme / Developer 0, which item() now matches
    assert statuses(post(client, token, [item()])) == ["duplicate"]


def test_a_duplicate_is_duplicate_even_when_full(client, db, user, token):
    post(client, token, [item()])
    add_pending(db, user.id, 199)
    assert statuses(post(client, token, [item(), item(5)])) == [
        "duplicate",
        "inbox_full",
    ]


# --- matching ---------------------------------------------------------------------------------


def change(**kw):
    return item(type="status_change", proposed_status="interviewing", **kw)


def matched(db, r):
    return db.get(Suggestion, results(r)[0]["id"]).application_id


def test_url_match_beats_company_and_title(client, db, user, token):
    by_url = add_app(
        db,
        user.id,
        company="Beta",
        job_name="Ops",
        url="https://jobs.example.com/view/9",
    )
    add_app(db, user.id)  # Acme / Developer 0
    assert (
        matched(
            db,
            post(
                client,
                token,
                [change(job_url="https://jobs.example.com/view/9?utm_x=1")],
            ),
        )
        == by_url
    )


def test_two_url_matches_attach_none_without_fallback(client, db, user, token):
    add_app(
        db,
        user.id,
        company="Beta",
        job_name="Ops",
        url="https://jobs.example.com/view/9",
    )
    add_app(
        db,
        user.id,
        company="Gamma",
        job_name="Ops",
        url="https://jobs.example.com/view/9",
    )
    add_app(db, user.id)  # a unique company and title match, which must not be used
    assert (
        matched(
            db, post(client, token, [change(job_url="https://jobs.example.com/view/9")])
        )
        is None
    )


def test_two_company_and_title_matches_attach_none(client, db, user, token):
    add_app(db, user.id)
    add_app(db, user.id, company="acme")
    assert matched(db, post(client, token, [change()])) is None


def test_a_punctuation_variant_attaches_the_status_change(client, db, user, token):
    app_id = add_app(db, user.id, company="Acme, Inc", job_name="Developer 0")
    assert matched(db, post(client, token, [change(company="Acme, Inc.")])) == app_id


def test_two_punctuation_variants_attach_none(client, db, user, token):
    add_app(db, user.id, company="Acme, Inc", job_name="Developer 0")
    add_app(db, user.id, company="Acme, Inc.", job_name="Developer 0")
    assert matched(db, post(client, token, [change(company="Acme, Inc")])) is None


def test_a_twin_deleted_after_the_names_were_read_is_the_one_match(
    client, db, user, token, monkeypatch
):
    older = add_app(db, user.id, company="Acme, Inc", job_name="Developer 0")
    newer = add_app(db, user.id, company="Acme, Inc.", job_name="Developer 0")
    real = suggestions_router.near_index

    def read_then_delete_the_older(*args):
        index = real(*args)
        db.execute(text("DELETE FROM job_applications WHERE id = :id"), {"id": older})
        return index

    monkeypatch.setattr(suggestions_router, "near_index", read_then_delete_the_older)
    assert matched(db, post(client, token, [change(company="Acme Inc")])) == newer


def test_one_company_and_title_match_attaches_it(client, db, user, token):
    app_id = add_app(db, user.id, company="ACME", job_name="developer 0")
    assert matched(db, post(client, token, [change()])) == app_id


def test_url_with_no_match_falls_back_to_company_and_title(client, db, user, token):
    app_id = add_app(db, user.id)
    assert (
        matched(
            db, post(client, token, [change(job_url="https://jobs.example.com/view/1")])
        )
        == app_id
    )


def test_other_users_application_never_matches(client, db, user, token, other):
    add_app(db, other.id, url="https://jobs.example.com/view/9")
    add_app(db, other.id)
    assert (
        matched(
            db, post(client, token, [change(job_url="https://jobs.example.com/view/9")])
        )
        is None
    )


def test_response_has_no_private_keys_with_every_result_kind(client, db, user, token):
    add_app(db, user.id, company="Tracked", job_name="Job")
    add_pending(db, user.id, 198)
    r = post(
        client,
        token,
        [
            item(1),
            item(1),
            item(2, company="Tracked", job_title="Job"),
            item(3, company=""),
            item(4),
            item(5),
        ],
    )
    assert statuses(r) == [
        "created",
        "duplicate",
        "already_tracked",
        "rejected",
        "created",
        "inbox_full",
    ]
    assert_no_private_keys(r.json())
    assert "msg-1" not in r.text


def test_dates_and_fields_are_stored(client, db, user, token):
    post(
        client,
        token,
        [
            item(
                type="status_change",
                proposed_status="offered",
                event_date="2026-06-10",
                job_url=" https://jobs.example.com/x ",
                source="discord",
                company="  Acme  ",
            )
        ],
    )
    (row,) = rows(db, user.id)
    assert row.type is SuggestionType.STATUS_CHANGE
    assert row.proposed_status is ApplicationStatus.OFFERED
    assert row.event_date == NOW.date() - timedelta(days=5)
    assert (row.job_url, row.source, row.company, row.status) == (
        "https://jobs.example.com/x",
        "discord",
        "Acme",
        SuggestionStatus.PENDING,
    )


def test_a_rejected_item_lists_at_most_50_errors(client, token):
    junk = {f"k{i}": 0 for i in range(500)}
    r = client.post(URL, json={"items": [junk]}, headers=bearer(token))
    assert r.status_code == 200, r.text[:200]
    [result] = r.json()["results"]
    assert result["status"] == "rejected"
    assert len(result["errors"]) == 50

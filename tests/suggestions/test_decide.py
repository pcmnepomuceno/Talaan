"""GET /suggestions, GET /suggestions/count, POST /suggestions/{id}/accept and /dismiss: cookie
only, scoped to the caller. Accept is the only path that changes job_applications."""

import hashlib
import itertools
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import Depends, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.auth.dependencies import get_current_user
from app.config import MANILA
from app.database import get_db
from app.main import app
from app.suggestions import matching
from app.suggestions import router as suggestions_router
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.users.models import User
from tests.conftest import as_user
from tests.suggestions.helpers import URL, add_token, bearer, keys

NOW = datetime(2026, 6, 15, 2, 0, tzinfo=timezone.utc)
FORBIDDEN = {
    "user_id",
    "source_key",
    "job_url_key",
    "token_hash",
    "password_hash",
    "subject",
    "body",
}
_keys = itertools.count()


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(suggestions_router, "_now", lambda: NOW)


@pytest.fixture
def authed(client, make_session):
    make_session("tok")
    as_user(client, "tok")
    return client


@pytest.fixture
def other(db):
    u = User(email="other@example.com", password_hash="x", account_name="Other")
    db.add(u)
    db.commit()
    return u


def add_sug(db, user_id, type=SuggestionType.NEW_APPLICATION, **kw):
    row = Suggestion(
        user_id=user_id,
        type=type,
        company=kw.pop("company", "Acme"),
        job_title=kw.pop("job_title", "Developer"),
        source="api",
        source_key=kw.pop("source_key", f"key-{next(_keys)}"),
        **kw,
    )
    db.add(row)
    db.commit()
    return row.id


def change(db, user_id, app_id=None, proposed=ApplicationStatus.INTERVIEWING, **kw):
    return add_sug(
        db,
        user_id,
        SuggestionType.STATUS_CHANGE,
        proposed_status=proposed,
        application_id=app_id,
        **kw,
    )


def add_app(
    db,
    owner_id,
    status=ApplicationStatus.APPLIED,
    company="Acme",
    date_applied=None,
    job_name="Developer",
    job_url_key=None,
):
    row = JobApplication(
        date_applied=date_applied,
        company=company,
        job_name=job_name,
        job_url_key=job_url_key,
        status=status,
        mode_of_work=ModeOfWork.REMOTE,
        created_by=owner_id,
    )
    db.add(row)
    db.commit()
    return row.id


def accept(c, sid, **kw):
    return c.post(f"{URL}/{sid}/accept", **kw)


def dismiss(c, sid):
    return c.post(f"{URL}/{sid}/dismiss")


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def sug(db, sid):
    db.expire_all()
    return db.get(Suggestion, sid)


def application(db, app_id):
    db.expire_all()
    return db.get(JobApplication, app_id)


def apps(db, user_id):
    db.expire_all()
    return db.query(JobApplication).filter_by(created_by=user_id).all()


# --- list and count ---------------------------------------------------------------------------


def test_list_default_is_pending_newest_first(authed, db, user):
    old = add_sug(db, user.id, created_at=NOW - timedelta(hours=2))
    tie_a = add_sug(db, user.id, created_at=NOW - timedelta(hours=1))
    tie_b = add_sug(db, user.id, created_at=NOW - timedelta(hours=1))
    new = add_sug(db, user.id, created_at=NOW)
    add_sug(db, user.id, status=SuggestionStatus.DISMISSED, created_at=NOW)
    body = ok(authed.get(URL))
    assert [x["id"] for x in body["items"]] == [new, tie_b, tie_a, old]
    assert {x["status"] for x in body["items"]} == {"pending"}
    assert body["pending_count"] == 4


def test_list_dismissed(authed, db, user):
    add_sug(db, user.id)
    gone = add_sug(db, user.id, status=SuggestionStatus.DISMISSED)
    body = ok(authed.get(URL, params={"status": "dismissed"}))
    assert [x["id"] for x in body["items"]] == [gone]
    assert body["pending_count"] == 1


def test_list_bogus_status_is_422(authed):
    assert authed.get(URL, params={"status": "bogus"}).status_code == 422


def test_list_item_fields_and_matched_application(authed, db, user):
    app_id = add_app(db, user.id)
    sid = add_sug(
        db,
        user.id,
        SuggestionType.STATUS_CHANGE,
        proposed_status=ApplicationStatus.OFFERED,
        event_date=date(2026, 6, 1),
        job_url="https://jobs.example.com/view/1",
        rule_label="Offer",
        from_domain="example.com",
        application_id=app_id,
    )
    db.execute(
        text("UPDATE job_applications SET status = 'interviewing' WHERE id = :id"),
        {"id": app_id},
    )
    db.commit()
    (item,) = ok(authed.get(URL))["items"]
    assert set(item) == {
        "id",
        "type",
        "status",
        "company",
        "job_title",
        "proposed_status",
        "event_date",
        "job_url",
        "source",
        "rule_label",
        "from_domain",
        "created_at",
        "decided_at",
        "accepted_application_id",
        "application",
        "near",
    }
    assert item["id"] == sid
    assert item["type"] == "status_change"
    assert item["proposed_status"] == "offered"
    assert item["event_date"] == "2026-06-01"
    assert item["rule_label"] == "Offer"
    assert item["application"] == {
        "id": app_id,
        "company": "Acme",
        "job_name": "Developer",
        "status": "interviewing",  # the current status, read at list time
    }


def test_list_never_shows_other_users_suggestions(authed, db, user, other):
    add_sug(db, other.id)
    assert ok(authed.get(URL)) == {"items": [], "pending_count": 0}
    assert ok(authed.get(f"{URL}/count")) == {"pending": 0}


def test_list_application_deleted_after_matching_is_null(authed, db, user):
    app_id = add_app(db, user.id)
    change(db, user.id, app_id)
    db.execute(text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id})
    db.commit()
    (item,) = ok(authed.get(URL))["items"]
    assert item["application"] is None


def test_list_never_joins_another_users_application(authed, db, user, other):
    # The FK allows any application id; the join must still filter by created_by.
    change(db, user.id, add_app(db, other.id, company="Secret"))
    (item,) = ok(authed.get(URL))["items"]
    assert item["application"] is None
    assert "Secret" not in authed.get(URL).text


@pytest.mark.parametrize(
    "kind", [SuggestionType.NEW_APPLICATION, SuggestionType.DISCOVERED_JOB]
)
def test_list_flags_near_for_pending_new_application(authed, db, user, kind):
    app_id = add_app(db, user.id, company="Acme Inc")
    add_sug(db, user.id, kind, company="Acme Corporation")
    (item,) = ok(authed.get(URL))["items"]
    assert item.get("near") == {
        "id": app_id,
        "company": "Acme Inc",
        "job_name": "Developer",
        "kind": "near",
    }


def test_list_flags_exact_after_a_twin_was_accepted(authed, db, user):
    first = add_sug(db, user.id)
    second = add_sug(db, user.id)
    ok(accept(authed, first))
    (created,) = apps(db, user.id)
    (item,) = ok(authed.get(URL))["items"]
    assert item["id"] == second
    assert item["near"] == {
        "id": created.id,
        "company": "Acme",
        "job_name": "Developer",
        "kind": "exact",
    }


def test_list_exact_beats_an_older_near(authed, db, user):
    add_app(db, user.id, company="Acme Inc")
    exact_id = add_app(db, user.id, company="Acme")
    add_sug(db, user.id)
    (item,) = ok(authed.get(URL))["items"]
    assert item["near"] == {
        "id": exact_id,
        "company": "Acme",
        "job_name": "Developer",
        "kind": "exact",
    }


def test_list_url_key_match_is_exact_whatever_the_title(authed, db, user):
    app_id = add_app(
        db, user.id, company="Other", job_name="Staff Role", job_url_key="k1"
    )
    add_sug(db, user.id, job_url_key="k1")
    (item,) = ok(authed.get(URL))["items"]
    assert item["near"] == {
        "id": app_id,
        "company": "Other",
        "job_name": "Staff Role",
        "kind": "exact",
    }
    assert "job_url_key" not in item and "k1" not in authed.get(URL).text


def test_list_never_shows_other_users_exact_application(authed, db, user, other):
    add_app(db, other.id, company="Acme", job_url_key="k1")
    add_sug(db, user.id, job_url_key="k1")
    (item,) = ok(authed.get(URL))["items"]
    assert "near" in item and item["near"] is None


def test_list_status_change_has_no_near(authed, db, user):
    add_app(db, user.id, company="Acme Inc")
    change(db, user.id, company="Acme Corporation")
    (item,) = ok(authed.get(URL))["items"]
    assert "near" in item and item["near"] is None


def test_list_near_never_shows_other_users_application(authed, db, user, other):
    add_app(db, other.id, company="Acme Secret Inc")
    add_sug(db, user.id, company="Acme Secret Corp")
    (item,) = ok(authed.get(URL))["items"]
    assert "near" in item and item["near"] is None
    assert "Acme Secret Inc" not in authed.get(URL).text


@pytest.mark.parametrize(
    "decide,status", [(accept, "accepted"), (dismiss, "dismissed")]
)
def test_accept_response_near_is_null(authed, db, user, decide, status):
    add_app(db, user.id, company="Acme Inc")
    sid = add_sug(db, user.id, company="Acme Corporation")
    body = ok(decide(authed, sid))
    assert "near" in body and body["near"] is None
    (item,) = ok(authed.get(f"{URL}?status={status}"))["items"]
    assert item["near"] is None


def test_count(authed, db, user, other):
    add_sug(db, user.id)
    add_sug(db, user.id)
    add_sug(db, user.id, status=SuggestionStatus.ACCEPTED)
    add_sug(db, other.id)
    assert ok(authed.get(f"{URL}/count")) == {"pending": 2}


# --- accept -----------------------------------------------------------------------------------


def test_accept_new_application(authed, db, user, clock):
    url = "https://jobs.example.com/view/1"
    sid = add_sug(
        db,
        user.id,
        proposed_status=ApplicationStatus.INTERVIEWING,
        event_date=date(2026, 6, 1),
        job_url=url,
    )
    body = ok(accept(authed, sid))
    (row,) = apps(db, user.id)
    assert (row.company, row.job_name, row.status) == (
        "Acme",
        "Developer",
        ApplicationStatus.INTERVIEWING,
    )
    assert row.date_applied == date(2026, 6, 1)
    assert row.mode_of_work == ModeOfWork.ON_SITE
    assert row.job_url == url and row.job_url_key == job_url.key(url)
    assert body["status"] == "accepted"
    assert body["accepted_application_id"] == row.id
    assert body["decided_at"] == "2026-06-15T02:00:00Z"
    s = sug(db, sid)
    assert s.status == SuggestionStatus.ACCEPTED
    assert s.decided_at == NOW
    assert s.accepted_application_id == row.id


def test_accept_new_application_defaults_to_applied_today_pht(authed, db, user):
    before = datetime.now(MANILA).date()
    sid = add_sug(db, user.id)
    ok(accept(authed, sid, json={}))  # an empty object is the same as no body
    after = datetime.now(MANILA).date()
    (row,) = apps(db, user.id)
    assert row.status == ApplicationStatus.APPLIED
    assert row.date_applied in {before, after}


def test_accept_discovered_job_is_saved_without_a_date(authed, db, user):
    sid = add_sug(
        db, user.id, SuggestionType.DISCOVERED_JOB, event_date=date(2026, 6, 1)
    )
    ok(accept(authed, sid))
    (row,) = apps(db, user.id)
    assert row.status == ApplicationStatus.SAVED
    assert row.date_applied is None


def test_accept_saved_new_application_gets_no_date(authed, db, user):
    sid = add_sug(
        db,
        user.id,
        proposed_status=ApplicationStatus.SAVED,
        event_date=date(2026, 6, 1),
    )
    ok(accept(authed, sid))
    (row,) = apps(db, user.id)
    assert row.status == ApplicationStatus.SAVED
    assert row.date_applied is None


def test_status_change_from_saved_uses_the_event_date(authed, db, user):
    app_id = add_app(db, user.id, ApplicationStatus.SAVED)
    sid = change(
        db, user.id, app_id, ApplicationStatus.APPLIED, event_date=date(2026, 6, 1)
    )
    ok(accept(authed, sid))
    assert application(db, app_id).date_applied == date(2026, 6, 1)


def test_status_change_from_saved_without_event_date_uses_today_pht(authed, db, user):
    app_id = add_app(db, user.id, ApplicationStatus.SAVED)
    sid = change(db, user.id, app_id, ApplicationStatus.APPLIED)
    before = datetime.now(MANILA).date()
    ok(accept(authed, sid))
    after = datetime.now(MANILA).date()
    assert application(db, app_id).date_applied in {before, after}


def test_status_change_never_overwrites_an_existing_date(authed, db, user):
    app_id = add_app(db, user.id, date_applied=date(2026, 5, 1))
    sid = change(db, user.id, app_id, event_date=date(2026, 6, 1))
    ok(accept(authed, sid))
    assert application(db, app_id).date_applied == date(2026, 5, 1)


def test_status_change_to_saved_keeps_the_date_empty(authed, db, user):
    app_id = add_app(db, user.id, ApplicationStatus.SAVED)
    sid = change(
        db, user.id, app_id, ApplicationStatus.SAVED, event_date=date(2026, 6, 1)
    )
    ok(accept(authed, sid))
    assert application(db, app_id).date_applied is None


def test_accept_matched_status_change_updates_the_application(authed, db, user):
    app_id = add_app(db, user.id)
    sid = change(db, user.id, app_id)
    body = ok(accept(authed, sid))
    assert application(db, app_id).status == ApplicationStatus.INTERVIEWING
    assert body["accepted_application_id"] == app_id
    assert body["application"]["status"] == "interviewing"
    assert len(apps(db, user.id)) == 1


def test_accept_with_another_chosen_application_stores_the_one_acted_on(
    authed, db, user
):
    matched = add_app(db, user.id, company="Acme")
    chosen = add_app(db, user.id, company="Other")
    sid = change(db, user.id, matched)
    body = ok(accept(authed, sid, json={"application_id": chosen}))
    assert body["accepted_application_id"] == chosen
    assert body["application"]["id"] == chosen
    (listed,) = ok(authed.get(f"{URL}?status=accepted"))["items"]
    assert listed["application"]["id"] == chosen


def test_accepted_new_application_shows_the_application_it_created(authed, db, user):
    sid = add_sug(db, user.id)
    body = ok(accept(authed, sid))
    (row,) = apps(db, user.id)
    assert body["application"]["id"] == row.id
    (listed,) = ok(authed.get(f"{URL}?status=accepted"))["items"]
    assert listed["application"]["id"] == row.id


def test_accept_unmatched_status_change_with_a_chosen_application(authed, db, user):
    app_id = add_app(db, user.id)
    sid = change(db, user.id)
    body = ok(accept(authed, sid, json={"application_id": app_id}))
    assert application(db, app_id).status == ApplicationStatus.INTERVIEWING
    assert body["accepted_application_id"] == app_id


def test_status_change_with_no_target_is_422_and_nothing_changes(authed, db, user):
    app_id = add_app(db, user.id)
    sid = change(db, user.id)
    r = accept(authed, sid)
    assert r.status_code == 422
    assert r.json() == {"detail": "Choose an application."}
    assert sug(db, sid).status == SuggestionStatus.PENDING
    assert application(db, app_id).status == ApplicationStatus.APPLIED


def test_status_change_with_another_users_application_is_404(authed, db, user, other):
    theirs = add_app(db, other.id)
    sid = change(db, user.id)
    r = accept(authed, sid, json={"application_id": theirs})
    assert r.status_code == 404
    assert r.json() == {"detail": "Application not found."}
    assert application(db, theirs).status == ApplicationStatus.APPLIED
    s = sug(db, sid)
    assert (s.status, s.decided_at, s.accepted_application_id) == (
        SuggestionStatus.PENDING,
        None,
        None,
    )


@pytest.mark.parametrize("app_id", [0, -1, 2**31, 999_999_999])
def test_body_application_id_out_of_range_or_missing_is_404(authed, db, user, app_id):
    sid = change(db, user.id)
    r = accept(authed, sid, json={"application_id": app_id})
    assert r.status_code == 404
    assert r.json() == {"detail": "Application not found."}


@pytest.mark.parametrize(
    "body", [{"application_id": "1"}, {"application_id": 1.0}, {"other": 1}]
)
def test_bad_accept_body_is_422(authed, db, user, body):
    sid = change(db, user.id, add_app(db, user.id))
    assert accept(authed, sid, json=body).status_code == 422
    assert sug(db, sid).status == SuggestionStatus.PENDING


@pytest.mark.parametrize(
    "kind", [SuggestionType.NEW_APPLICATION, SuggestionType.DISCOVERED_JOB]
)
def test_body_application_id_on_another_type_is_422(authed, db, user, kind):
    app_id = add_app(db, user.id)
    sid = add_sug(db, user.id, kind)
    r = accept(authed, sid, json={"application_id": app_id})
    assert r.status_code == 422
    assert [a.id for a in apps(db, user.id)] == [app_id]
    assert sug(db, sid).status == SuggestionStatus.PENDING


def test_deleted_matched_application_is_422(authed, db, user):
    app_id = add_app(db, user.id)
    sid = change(db, user.id, app_id)
    db.execute(text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id})
    db.commit()
    r = accept(authed, sid)
    assert r.status_code == 422
    assert r.json() == {"detail": "Choose an application."}


def test_proposed_equal_to_current_is_still_accepted(authed, db, user):
    app_id = add_app(db, user.id, status=ApplicationStatus.INTERVIEWING)
    sid = change(db, user.id, app_id)
    body = ok(accept(authed, sid))
    assert body["status"] == "accepted"
    assert application(db, app_id).status == ApplicationStatus.INTERVIEWING


def test_second_accept_is_409(authed, db, user):
    sid = add_sug(db, user.id)
    ok(accept(authed, sid))
    r = accept(authed, sid)
    assert r.status_code == 409
    assert r.json() == {"detail": "Already decided."}
    assert len(apps(db, user.id)) == 1


def test_accept_after_dismiss_is_409(authed, db, user):
    sid = add_sug(db, user.id)
    ok(dismiss(authed, sid))
    assert accept(authed, sid).status_code == 409
    assert apps(db, user.id) == []


@pytest.mark.parametrize("path", ["accept", "dismiss"])
def test_another_users_or_missing_suggestion_is_404(authed, db, user, other, path):
    theirs = add_sug(db, other.id)
    for sid in (theirs, 999_999_999, 2**31, 0, -1):
        r = authed.post(f"{URL}/{sid}/{path}")
        assert r.status_code == 404, sid
        assert r.json() == {"detail": "Suggestion not found."}
    assert sug(db, theirs).status == SuggestionStatus.PENDING
    assert apps(db, other.id) == []


def test_a_row_the_application_validators_reject_is_422_and_nothing_changes(
    authed, db, user
):
    """A row written straight to the table (not through POST /suggestions) still meets the
    ApplicationCreate validators on accept: a 201-character company is refused."""
    sid = add_sug(db, user.id, company="C" * 201)
    r = accept(authed, sid)
    assert r.status_code == 422
    assert r.json() == {"detail": "This suggestion cannot be accepted."}
    assert apps(db, user.id) == []
    row = sug(db, sid)
    assert (row.status, row.decided_at) == (SuggestionStatus.PENDING, None)


def test_a_pending_suggestion_changes_nothing(authed, db, user):
    """Pushed through the token and listed: the matched application is untouched until accept."""
    app_id = add_app(db, user.id)
    token = add_token(db, user.id)
    item = {
        "type": "status_change",
        "proposed_status": "rejected",
        "company": "Acme",
        "job_title": "Developer",
        "source": "api",
        "source_key": "pending-1",
    }
    r = authed.post(URL, json={"items": [item]}, headers=bearer(token))
    assert r.json()["results"][0]["status"] == "created"
    (listed,) = ok(authed.get(URL))["items"]
    assert listed["application"]["status"] == "applied"
    assert application(db, app_id).status == ApplicationStatus.APPLIED


def test_user_row_gone_before_the_lock_is_401(authed, db, user, monkeypatch):
    """Amendment 4: the account is deleted after step 1 read the suggestion but before the user
    row lock. The lock finds no row: 401, never a 500."""
    real = suggestions_router._lock_user

    def delete_then_lock(session, user_id, *rest):
        session.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
        return real(session, user_id, *rest)

    monkeypatch.setattr(suggestions_router, "_lock_user", delete_then_lock)
    sid = add_sug(db, user.id)
    r = accept(authed, sid)
    assert r.status_code == 401
    assert r.json() == {"detail": "Not authenticated"}


def test_user_deleted_after_the_cookie_check_is_never_a_500(authed, db, user):
    """The account is deleted after get_current_user (not committed here: a commit would expire the
    returned user, which a real concurrent delete never does). The suggestions cascaded away, so
    step 1 finds nothing: 404."""

    def user_then_delete(request: Request, session: Session = Depends(get_db)):
        found = get_current_user(request, session)
        session.execute(text("DELETE FROM users WHERE id = :id"), {"id": found.id})
        return found

    sid = add_sug(db, user.id)
    app.dependency_overrides[get_current_user] = user_then_delete
    r = accept(authed, sid)
    assert r.status_code == 404
    assert r.json() == {"detail": "Suggestion not found."}


# --- dismiss ----------------------------------------------------------------------------------


def test_dismiss_is_idempotent(authed, db, user, monkeypatch):
    monkeypatch.setattr(suggestions_router, "_now", lambda: NOW)
    sid = add_sug(db, user.id)
    body = ok(dismiss(authed, sid))
    assert body["status"] == "dismissed"
    assert body["decided_at"] == "2026-06-15T02:00:00Z"
    monkeypatch.setattr(suggestions_router, "_now", lambda: NOW + timedelta(days=1))
    again = ok(dismiss(authed, sid))
    assert again == body  # decided_at unchanged
    assert sug(db, sid).decided_at == NOW
    assert apps(db, user.id) == []


def test_dismiss_after_accept_is_409(authed, db, user):
    sid = add_sug(db, user.id)
    ok(accept(authed, sid))
    r = dismiss(authed, sid)
    assert r.status_code == 409
    assert r.json() == {"detail": "Already decided."}
    assert sug(db, sid).status == SuggestionStatus.ACCEPTED


def test_a_dismissed_source_key_stays_a_duplicate(authed, db, user):
    token = add_token(db, user.id)
    item = {
        "type": "new_application",
        "company": "Acme",
        "job_title": "Developer",
        "source": "api",
        "source_key": "dismissed-1",
    }
    first = authed.post(URL, json={"items": [item]}, headers=bearer(token))
    sid = first.json()["results"][0]["id"]
    ok(dismiss(authed, sid))
    again = authed.post(URL, json={"items": [item]}, headers=bearer(token))
    assert again.json()["results"][0]["status"] == "duplicate"


# --- leaks ------------------------------------------------------------------------------------


def id_values(obj, parent=None):
    """(kind, value) for every id at any depth: "application" under an `application` object or
    `accepted_application_id`, else "suggestion" (ids of different tables can be equal)."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == "accepted_application_id" or (
                k == "id" and parent == "application"
            ):
                yield "application", v
            elif k == "id":
                yield "suggestion", v
            yield from id_values(v, k)
    elif isinstance(obj, list):
        for v in obj:
            yield from id_values(v, parent)


def test_no_response_leaks_private_keys_or_other_users_ids(authed, db, user, other):
    mine = add_app(db, user.id)
    theirs_app = add_app(db, other.id)
    theirs_sug = add_sug(
        db,
        other.id,
        SuggestionType.STATUS_CHANGE,
        proposed_status=ApplicationStatus.REJECTED,
        application_id=theirs_app,
    )
    token = add_token(db, user.id)
    raw_keys = ["leak-key-1", "leak-key-2"]
    items = [
        {
            "type": "status_change",
            "proposed_status": "interviewing",
            "company": "Acme",
            "job_title": "Developer",
            "source": "api",
            "source_key": raw_keys[0],
        },
        {
            "type": "new_application",
            "company": "Beta",
            "job_title": "Ops",
            "source": "api",
            "source_key": raw_keys[1],
        },
    ]
    posted = authed.post(URL, json={"items": items}, headers=bearer(token))
    a, b = (x["id"] for x in posted.json()["results"])
    responses = [
        posted,
        authed.get(URL),
        authed.get(f"{URL}/count"),
        accept(authed, a),
        dismiss(authed, b),
        authed.get(URL, params={"status": "accepted"}),
        authed.get(URL, params={"status": "dismissed"}),
    ]
    assert [r.status_code for r in responses] == [200] * len(responses)
    assert sug(db, a).application_id == mine
    hashed = {hashlib.sha256(k.encode()).hexdigest() for k in raw_keys}
    for r in responses:
        body = r.json()
        assert FORBIDDEN.isdisjoint(keys(body)), body
        assert not any(k in r.text for k in raw_keys + sorted(hashed)), r.text
        found = set(id_values(body))
        assert ("application", theirs_app) not in found, body
        assert ("suggestion", theirs_sug) not in found, body


# --- accept never creates a duplicate ---------------------------------------------------------

JOB_URL = "https://jobs.example.com/view/42"


def url_sug(db, user_id, type=SuggestionType.NEW_APPLICATION, url=JOB_URL, **kw):
    return add_sug(db, user_id, type, job_url=url, job_url_key=job_url.key(url), **kw)


def add_url_app(db, owner_id, url, company="Acme", job_name="Developer"):
    row = JobApplication(
        company=company,
        job_name=job_name,
        status=ApplicationStatus.APPLIED,
        mode_of_work=ModeOfWork.REMOTE,
        created_by=owner_id,
        job_url=url,
        job_url_key=job_url.key(url),
    )
    db.add(row)
    db.commit()
    return row.id


def test_second_accept_of_the_same_job_links_instead_of_creating(authed, db, user):
    first, second = url_sug(db, user.id), url_sug(db, user.id)
    one = ok(accept(authed, first))
    (row,) = apps(db, user.id)
    two = ok(accept(authed, second))
    assert len(apps(db, user.id)) == 1
    assert two["accepted_application_id"] == row.id
    assert one["already_tracked"] is False
    assert two["already_tracked"] is True


def test_accept_links_to_an_application_added_by_hand(authed, db, user):
    sid = url_sug(db, user.id)
    r = authed.post(
        "/api/v1/applications",
        json={
            "company": "Acme",
            "job_name": "Developer",
            "job_url": JOB_URL,
            "status": "applied",
            "mode_of_work": "remote",
        },
    )
    assert r.status_code == 201, r.text
    body = ok(accept(authed, sid))
    assert body["already_tracked"] is True
    assert body["accepted_application_id"] == r.json()["id"]
    assert len(apps(db, user.id)) == 1


def test_another_users_identical_application_never_matches(authed, db, user, other):
    add_url_app(db, other.id, JOB_URL)
    sid = url_sug(db, user.id)
    body = ok(accept(authed, sid))
    assert body["already_tracked"] is False
    assert len(apps(db, user.id)) == 1


def test_accepted_discovered_job_links_to_a_tracked_application(authed, db, user):
    app_id = add_app(db, user.id, ApplicationStatus.SAVED)  # same company and title
    sid = add_sug(db, user.id, SuggestionType.DISCOVERED_JOB)
    body = ok(accept(authed, sid))
    assert body["already_tracked"] is True
    assert body["accepted_application_id"] == app_id
    assert len(apps(db, user.id)) == 1


def test_accept_links_a_punctuation_variant_instead_of_creating(authed, db, user):
    app_id = add_app(db, user.id, company="Webcast Technologies, Inc")
    sid = add_sug(db, user.id, company=" Webcast  Technologies, Inc. ")
    body = ok(accept(authed, sid))
    assert body["already_tracked"] is True
    assert body["accepted_application_id"] == app_id
    assert len(apps(db, user.id)) == 1


def test_accept_does_not_link_a_different_company_or_title(authed, db, user):
    add_app(db, user.id, company="C++")
    add_app(db, user.id, company="Corp")
    for company, title in [
        ("C#", "Developer"),
        ("Corporation", "Developer"),
        ("C++", "Tester"),
    ]:
        body = ok(
            accept(authed, add_sug(db, user.id, company=company, job_title=title))
        )
        assert body["already_tracked"] is False
    assert len(apps(db, user.id)) == 5


def test_inbox_card_for_a_punctuation_variant_is_exact(authed, db, user):
    app_id = add_app(db, user.id, company="Acme, Inc")
    add_sug(db, user.id, company="Acme, Inc.")
    (item,) = ok(authed.get(URL))["items"]
    assert item["near"] == {
        "id": app_id,
        "company": "Acme, Inc",
        "job_name": "Developer",
        "kind": "exact",
    }


def delete_after_reading_names(monkeypatch, db, *ids):
    """The application ids vanish after tracked_application read the names and before it locks."""
    real = matching.near_index

    def read_then_delete(*args):
        index = real(*args)
        for app_id in ids:
            db.execute(
                text("DELETE FROM job_applications WHERE id = :id"), {"id": app_id}
            )
        return index

    monkeypatch.setattr(matching, "near_index", read_then_delete)


def test_application_deleted_after_the_names_were_read_is_created_anew(
    authed, db, user, monkeypatch
):
    gone = add_app(db, user.id, company="Acme, Inc")
    delete_after_reading_names(monkeypatch, db, gone)
    body = ok(accept(authed, add_sug(db, user.id, company="Acme, Inc.")))
    assert body["already_tracked"] is False
    (created,) = apps(db, user.id)
    assert body["accepted_application_id"] == created.id != gone


def test_oldest_twin_deleted_after_the_names_were_read_links_the_next(
    authed, db, user, monkeypatch
):
    oldest = add_app(db, user.id, company="Acme, Inc")
    next_one = add_app(db, user.id, company="Acme, Inc.")
    delete_after_reading_names(monkeypatch, db, oldest)
    body = ok(accept(authed, add_sug(db, user.id, company="Acme Inc")))
    assert body["already_tracked"] is True
    assert body["accepted_application_id"] == next_one
    assert [a.id for a in apps(db, user.id)] == [next_one]


def test_url_match_beats_company_and_title(authed, db, user):
    add_url_app(
        db, user.id, "https://other.example.com/a"
    )  # same company and title, older
    by_url = add_url_app(db, user.id, JOB_URL, company="Other", job_name="Other")
    sid = url_sug(db, user.id)
    body = ok(accept(authed, sid))
    assert body["accepted_application_id"] == by_url
    assert len(apps(db, user.id)) == 2


def test_two_applications_with_the_same_url_link_the_older_one(authed, db, user):
    older = add_url_app(db, user.id, JOB_URL)
    add_url_app(db, user.id, JOB_URL)
    body = ok(accept(authed, url_sug(db, user.id)))
    assert body["accepted_application_id"] == older
    assert len(apps(db, user.id)) == 2

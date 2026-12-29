"""POST /restore/preview and POST /restore. Like tests/export/test_export.py these commit through the
app's real `get_db`: the round trips call POST /export, which needs a fresh transaction. The rows are
deleted afterwards. Synthetic data only."""

import copy
import json
import subprocess
import sys
import threading
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select

from app import config
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.database import SessionLocal, engine
from app.imports import restore
from app.interviews.models import Interview
from app.main import app
from app.suggestions.matching import name_key
from tests.concurrency import join_all, purge, spawn, wait_for_lock_waiter
from tests.conftest import as_user

PREVIEW = "/api/v1/restore/preview"
RESTORE = "/api/v1/restore"
SENTINEL = "ZqxSentinel"
WHEN = datetime(2026, 11, 1, 8, 0, 0, 123456, tzinfo=timezone.utc)
SAMPLE = Path(__file__).parent / "fixtures" / "backup_v1.json"
BOTH = pytest.mark.parametrize("url", [PREVIEW, RESTORE])


@pytest.fixture(autouse=True)
def roomy_limits(monkeypatch):
    for name in ("EXPORT_USER_LIMIT", "IMPORT_USER_LIMIT", "IMPORT_PREVIEW_USER_LIMIT"):
        monkeypatch.setattr(config, name, 50)


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
        purge(
            ("DELETE FROM users", {}),
            ("DELETE FROM invite_codes", {}),
            ("DELETE FROM rate_limit_events", {}),
        )


@pytest.fixture
def client(db):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def me(client, users):
    as_user(client, "tok-a")
    return users[0].id


def interview(**over):
    base = {
        "interviewer": None,
        "scheduled_at": "2026-11-10T02:00:00Z",
        "mode": "online",
        "outcome": "pending",
        "remarks": None,
        "created_at": "2026-11-01T08:00:00Z",
        "updated_at": "2026-11-01T08:00:00Z",
    }
    return {k: v for k, v in {**base, **over}.items() if v is not ...}


def record(n=0, **over):  # a value of ... drops the key
    base = {
        "company": "Acme Test Co",
        "job_name": f"Engineer {n}",
        "contact_website": None,
        "job_url": f"https://jobs.example.test/{n}",
        "contact_email": None,
        "status": "applied",
        "salary": None,
        "mode_of_work": "remote",
        "remarks": None,
        "date_applied": "2026-06-10",
        "created_at": "2026-11-01T08:00:00Z",
        "updated_at": "2026-11-01T08:00:00Z",
        "interviews": [],
    }
    return {k: v for k, v in {**base, **over}.items() if v is not ...}


def backup(*records, **options):
    return {
        "schema_version": 1,
        "exported_at": "2026-12-01T00:00:00Z",
        "options": {
            "active_only": False,
            "include_salary": True,
            "include_contacts": True,
            **options,
        },
        "applications": list(records),
    }


APPLICATION = {"company": "Acme Test Co", "job_name": "Engineer", "status": "saved"}


def ok(client, body, url=RESTORE):
    r = client.post(url, json=body)
    assert r.status_code in (200, 201), r.text
    return r.json()


def export(client):
    r = client.post("/api/v1/export", params={"format": "json"})
    assert r.status_code == 200, r.text
    return r.json()


def apps(db, user_id):
    db.rollback()
    return (
        db.query(JobApplication)
        .filter_by(created_by=user_id)
        .order_by(JobApplication.id)
        .all()
    )


def total(db, model=JobApplication):
    db.rollback()
    return db.scalar(select(func.count()).select_from(model))


def seed(db, user_id):
    """Every status, set and null work modes, null dates, twins sharing a created_at, unicode."""
    modes = [None, *ModeOfWork]
    rows = [
        JobApplication(
            company="Straße, Inc.",
            job_name=f"Role {i}",
            status=s,
            mode_of_work=modes[i % 4],
            salary=[None, 0, 50000][i % 3],
            date_applied=None if i % 2 else date(2026, 10, 1),
            remarks=[None, "", "Salamat po, ñ 🎉\r\n\ttab\u2028end "][i % 3],
            contact_email="hr@acme.example" if i % 2 else None,
            contact_website="https://acme.example/" if i % 2 else None,
            job_url=f"https://Jobs.example.test/{i}/?utm_source=x" if i % 2 else None,
            created_by=user_id,
            created_at=WHEN + timedelta(minutes=i),
            updated_at=WHEN + timedelta(days=i, microseconds=i),
        )
        for i, s in enumerate(ApplicationStatus)
    ]
    rows += [
        JobApplication(
            company="Twin Co",
            job_name="Same",
            status="applied",
            remarks=f"twin {n}",
            created_by=user_id,
            created_at=WHEN,
        )
        for n in range(3)
    ]
    db.add_all(rows)
    db.flush()
    for i, row in enumerate(rows):
        db.add_all(
            Interview(
                job_application_id=row.id,
                scheduled_at=WHEN + timedelta(days=n // 2),  # pairs at the same time
                mode=["online", "on_site", "async"][n % 3],
                outcome=["pending", "good", "bad"][n % 3],
                interviewer=f"P{n}" if n % 2 else None,
                remarks=f"r{i}-{n}",
                created_at=WHEN + timedelta(seconds=n),
                updated_at=WHEN + timedelta(seconds=n + 1),
            )
            for n in range(i % 5)
        )
    db.commit()


# ---- round trip ----------------------------------------------------------------------------------


@pytest.mark.parametrize("target", ["same account", "another account"])
def test_backup_restore_backup_is_identical(client, db, users, me, target):
    seed(db, me)
    first = export(client)
    assert len(first["applications"]) == 12
    if target == "same account":
        db.query(JobApplication).delete()
        db.commit()
    else:
        as_user(client, "tok-b")
    out = ok(client, first)
    assert out["new_applications"] == 12 and out["existing_applications"] == 0
    assert out["new_interviews"] == sum(len(a["interviews"]) for a in first["applications"])
    assert export(client)["applications"] == first["applications"]


@pytest.mark.parametrize(
    "at", ["1900-01-01T00:00:00+08:00", "2200-12-31T23:00:00-08:00"]
)
def test_an_interview_at_the_edge_of_the_allowed_years_restores(client, db, users, me, at):
    app_id = ok(client, APPLICATION, "/api/v1/applications")["id"]
    body = {"scheduled_at": at, "mode": "online"}
    ok(client, body, f"/api/v1/applications/{app_id}/interviews")
    file = export(client)  # in UTC, where the year is 1899 or 2201
    as_user(client, "tok-b")
    assert ok(client, file)["new_interviews"] == 1
    assert export(client)["applications"] == file["applications"]


@pytest.mark.parametrize("at", ["1899-12-30T23:59:59Z", "2201-01-02T00:00:00Z"])
def test_a_date_no_interview_could_have_is_refused(client, db, me, at):
    r = client.post(RESTORE, json=backup(record(interviews=[interview(scheduled_at=at)])))
    assert r.status_code == 422
    assert r.json()["detail"][0]["loc"][-1] == "scheduled_at"


def test_restoring_twice_adds_nothing_and_touches_nothing(client, db, me):
    seed(db, me)
    file = export(client)
    db.query(JobApplication).delete()
    db.commit()
    ok(client, file)
    before = [(a.id, a.updated_at) for a in apps(db, me)]
    interviews = total(db, Interview)
    out = ok(client, file)
    assert (out["new_applications"], out["new_interviews"]) == (0, 0)
    assert (out["existing_applications"], out["interviews_not_added"]) == (12, 0)
    assert [(a.id, a.updated_at) for a in apps(db, me)] == before
    assert total(db, Interview) == interviews


def test_restore_never_deletes_what_the_file_lacks(client, db, me):
    ok(client, backup(record(1)))
    ok(client, backup(record(2)))
    assert [a.job_name for a in apps(db, me)] == ["Engineer 1", "Engineer 2"]


def test_the_committed_v1_sample_restores(client, db, me):
    file = json.loads(SAMPLE.read_text())
    assert ok(client, file)["new_applications"] == 2
    got = export(client)["applications"]
    # the sample writes .5 seconds; the export writes six digits
    file["applications"][0]["interviews"][0]["created_at"] = "2026-11-21T01:00:00.500000Z"
    assert got == file["applications"]


def test_a_null_work_mode_and_a_null_date_stay_null(client, db, me):
    ok(client, backup(record(mode_of_work=None, date_applied=None, status="applied")))
    row = apps(db, me)[0]
    assert row.mode_of_work is None and row.date_applied is None


# ---- one to one matching -------------------------------------------------------------------------


def twins(n):
    return [
        record(remarks=f"twin {i}", created_at=f"2026-11-0{i + 1}T08:00:00Z")
        for i in range(n)
    ]


def test_two_twins_in_the_file_and_one_in_the_account_gives_one_new(client, db, me):
    a, b = twins(2)
    ok(client, backup(a))
    out = ok(client, backup(a, b))
    assert (out["new_applications"], out["existing_applications"]) == (1, 1)
    assert [r.remarks for r in apps(db, me)] == ["twin 0", "twin 1"]
    assert ok(client, backup(a, b))["new_applications"] == 0


@pytest.mark.parametrize(
    "over",
    [{}, {"job_name": "Renamed"}, {"job_url": None}],
    ids=["url and name", "url only", "name only"],
)
def test_one_existing_row_satisfies_one_record_under_every_rule(client, db, me, over):
    """No shared created_at here, so each looser rule has to keep count by itself."""
    ok(client, backup(record(created_at="2026-01-01T00:00:00Z")))
    file = backup(*(record(**over, created_at=t["created_at"]) for t in twins(2)))
    out = ok(client, file)
    assert (out["new_applications"], out["existing_applications"]) == (1, 1)
    assert ok(client, file)["new_applications"] == 0


def test_the_deleted_twin_comes_back_not_a_copy_of_the_one_kept(client, db, me):
    """created_at tells identical twins apart: the kept one is the second in the file."""
    a, b = twins(2)
    a["interviews"] = [interview(remarks="of twin 0")]
    ok(client, backup(b))
    out = ok(client, backup(a, b))
    assert (out["new_applications"], out["new_interviews"]) == (1, 1)
    assert sorted(r.remarks for r in apps(db, me)) == ["twin 0", "twin 1"]


def test_a_loose_match_cannot_take_an_exact_partner(client, db, me):
    """The first record matches the account's row by name only; the second is that row."""
    exact = record(1, job_name="Dev")
    loose = record(2, job_name="dev", job_url=None)
    ok(client, backup(exact))
    out = ok(client, backup(loose, exact), PREVIEW)
    assert out["new_applications"] == 1
    assert [i["match"] is None for i in out["items"]] == [True, False]


def test_a_name_match_cannot_take_a_url_partner(client, db, me):
    by_url = record(1, job_name="Renamed since")
    by_name = record(2, job_name="Dev", job_url=None)
    ok(client, backup(record(1, job_name="Dev")))
    out = ok(client, backup(by_name, by_url), PREVIEW)
    assert [i["match"] is None for i in out["items"]] == [True, False]


@pytest.mark.parametrize(
    "over",
    [
        {"job_name": "Other", "job_url": "https://JOBS.example.test/0/?utm_source=a"},
        {"company": "ACME  test, co.", "job_url": None},
        {"company": "ACME  test, co.", "job_url": "https://other.example.test/9"},
    ],
)
def test_the_existing_duplicate_rule_decides(client, db, me, over):
    ok(client, backup(record()))
    out = ok(client, backup(record(**over, created_at="2026-05-05T00:00:00Z")))
    assert out["new_applications"] == 0
    match = out["items"][0]["match"]
    assert match == {
        "id": apps(db, me)[0].id,
        "company": "Acme Test Co",
        "job_name": "Engineer 0",
    }


def test_a_might_be_the_same_job_is_not_a_match(client, db, me):
    ok(client, backup(record(company="Acme", job_url=None)))
    assert ok(client, backup(record(company="Acme Inc", job_url=None)))["new_applications"] == 1


def test_the_rule_is_the_one_in_matching():
    assert restore.name_key is name_key


# ---- existing applications are skipped whole -----------------------------------------------------


def test_an_existing_application_is_never_touched(client, db, me):
    kept = interview()
    ok(client, backup(record(interviews=[kept], remarks="mine")))
    file = backup(
        record(
            remarks="from the file",
            status="rejected",
            interviews=[kept, interview(scheduled_at="2026-11-12T02:00:00Z")],
        ),
        record(5, interviews=[kept]),
    )
    for url in (PREVIEW, RESTORE):
        out = ok(client, file, url)
        assert out["interviews_not_added"] == 1 and out["new_interviews"] == 1
    row = apps(db, me)[0]
    assert (row.remarks, row.status) == ("mine", ApplicationStatus.APPLIED)
    assert db.query(Interview).filter_by(job_application_id=row.id).count() == 1


# ---- all or nothing ------------------------------------------------------------------------------


def test_one_bad_record_writes_nothing(client, db, me):
    r = client.post(RESTORE, json=backup(record(1), record(2), record(3, status=SENTINEL)))
    assert r.status_code == 422 and SENTINEL not in r.text
    assert [e["loc"] for e in r.json()["detail"]] == [["body", "applications", 2, "status"]]
    assert total(db) == 0


def test_a_database_error_after_the_applications_rolls_everything_back(db, client, me):
    def boom(conn, cursor, statement, *_):
        if statement.startswith("INSERT INTO interviews"):
            raise RuntimeError("boom")

    event.listen(engine, "before_cursor_execute", boom)
    try:
        with pytest.raises(RuntimeError, match="boom"):
            client.post(RESTORE, json=backup(record(1, interviews=[interview()])))
    finally:
        event.remove(engine, "before_cursor_execute", boom)
    assert total(db) == 0


# ---- bad, partial and old files ------------------------------------------------------------------


@BOTH
@pytest.mark.parametrize(
    "raw",
    [b"", json.dumps(backup(record())).encode()[:-40], b"\xff\xfe", b"[" * 15_000, b"9" * 5000],
)
def test_not_json(client, db, me, url, raw):
    r = client.post(url, content=raw)
    assert r.status_code == 422
    assert r.json()["detail"][0]["msg"] == "This file is not valid JSON. It may be cut off."
    assert total(db) == 0


@BOTH
@pytest.mark.parametrize(
    "body",
    [[], {}, 5, None, {"items": []}]
    + [{**backup(record()), "schema_version": v} for v in (True, "1", 1.0, 0, -1, None)],
)
def test_not_a_backup(client, db, me, url, body):
    r = client.post(url, content=json.dumps(body))
    assert r.status_code == 422
    assert r.json()["detail"][0]["msg"] == "This is not a Talaan backup."
    assert total(db) == 0


@BOTH
def test_a_newer_version_says_so(client, db, me, url):
    r = client.post(url, json={**backup(), "schema_version": 2, "new_key": SENTINEL})
    assert r.status_code == 422 and SENTINEL not in r.text
    assert r.json()["detail"][0]["msg"] == (
        "This backup was made by a newer version of Talaan."
    )


KEYS = [k for k in record() if k not in ("salary", "contact_email")]


@pytest.mark.parametrize("key", KEYS)
def test_a_missing_application_key_is_refused(client, db, me, key):
    r = client.post(RESTORE, json=backup(record(**{key: ...})))
    assert r.status_code == 422
    assert r.json()["detail"][0]["loc"] == ["body", "applications", 0, key]
    assert total(db) == 0


@pytest.mark.parametrize("key", list(interview()))
def test_a_missing_interview_key_is_refused(client, db, me, key):
    r = client.post(RESTORE, json=backup(record(interviews=[interview(**{key: ...})])))
    assert r.status_code == 422
    loc = ["body", "applications", 0, "interviews", 0, key]
    assert r.json()["detail"][0]["loc"] == loc


@pytest.mark.parametrize(
    "key, option", [("salary", "include_salary"), ("contact_email", "include_contacts")]
)
def test_a_left_out_key_needs_the_option_that_says_so(client, db, me, key, option):
    bad = client.post(RESTORE, json=backup(record(1), record(2, **{key: ...})))
    assert bad.status_code == 422
    assert bad.json()["detail"][0]["loc"] == ["body", "applications", 1, key]
    out = ok(client, backup(record(1, **{key: ...}), **{option: False}))
    assert out["new_applications"] == 1 and out["options"][option] is False
    assert getattr(apps(db, me)[0], key) is None


def test_an_active_only_file_is_accepted_and_reported(client, me):
    out = ok(client, backup(record(), active_only=True), PREVIEW)
    assert out["options"]["active_only"] is True
    assert out["exported_at"] == "2026-12-01T00:00:00Z"


@pytest.mark.parametrize(
    "where, over",
    [
        ("company", {"company": " "}),
        ("company", {"company": SENTINEL * 50}),
        ("contact_email", {"contact_email": f"{SENTINEL}(@x"}),
        ("contact_website", {"contact_website": f"javascript:{SENTINEL}"}),
        ("job_url", {"job_url": f"ftp://{SENTINEL}"}),
        ("salary", {"salary": -1}),
        ("salary", {"salary": True}),
        ("salary", {"salary": 2**31}),
        ("mode_of_work", {"mode_of_work": ""}),
        ("remarks", {"remarks": f"{SENTINEL}\x00"}),
        ("remarks", {"remarks": "x" * 5001}),
        ("date_applied", {"date_applied": f"2026-13-01{SENTINEL}"}),
        ("created_at", {"created_at": "2026-01-01T00:00:00"}),
        ("created_at", {"created_at": "0001-01-01T00:00:00+14:00"}),
        ("updated_at", {"updated_at": None}),
        ("interviews", {"interviews": None}),
    ],
)
def test_bad_values_are_named_without_echo(client, db, me, where, over):
    r = client.post(RESTORE, json=backup(record(**over)))
    assert r.status_code == 422, r.text
    assert SENTINEL.lower() not in r.text.lower()
    assert [e["loc"] for e in r.json()["detail"]] == [["body", "applications", 0, where]]
    assert all(e["input"] is None for e in r.json()["detail"])
    assert total(db) == 0


def test_a_long_error_list_is_cut_to_fifty(client, me):
    r = client.post(PREVIEW, json=backup(*(record(i, status="x") for i in range(60))))
    assert r.status_code == 422 and len(r.json()["detail"]) == 50


def test_an_empty_backup_is_fine(client, me):
    assert ok(client, backup())["new_applications"] == 0


# ---- limits --------------------------------------------------------------------------------------


@BOTH
@pytest.mark.parametrize("streamed", [False, True])
def test_body_size(client, me, monkeypatch, url, streamed):
    raw = json.dumps(backup(record())).encode()

    def send():
        body = iter([raw[:100], raw[100:]]) if streamed else raw
        return client.post(url, content=body).status_code

    monkeypatch.setattr(restore, "MAX_BODY", len(raw))
    assert send() == 200
    monkeypatch.setattr(restore, "MAX_BODY", len(raw) - 1)
    assert send() == 413


def test_the_body_limit_is_under_vercels_4_mb():
    assert restore.MAX_BODY < 4_000_000


@BOTH
def test_application_cap(client, db, me, monkeypatch, url):
    ok(client, backup(record(1)))
    monkeypatch.setattr(restore, "APPLICATION_CAP", 2)
    r = client.post(url, json=backup(record(1), record(2), record(3)))
    assert r.status_code == 409 and "2 applications" in r.json()["detail"]
    assert total(db) == 1
    assert ok(client, backup(record(1), record(2)), url)["new_applications"] == 1


@BOTH
def test_interview_cap(client, db, me, monkeypatch, url):
    ok(client, backup(record(1, interviews=[interview()])))
    monkeypatch.setattr(restore, "INTERVIEW_CAP", 2)
    r = client.post(url, json=backup(record(2, interviews=[interview()] * 2)))
    assert r.status_code == 409 and "2 interviews" in r.json()["detail"]
    assert total(db) == 1
    ok(client, backup(record(2, interviews=[interview()])), url)


# ---- a hostile file must stay cheap (the API has 512 MB for everyone) -----------------------------


def filled(unit, size=restore.MAX_BODY - 2000):
    return ",".join([unit] * (size // (len(unit) + 1)))


def wide(size=restore.MAX_BODY - 2000):
    return "".join(f',"{n:06x}":0' for n in range(size // 11))


def raw_backup(applications="", tail=""):
    return json.dumps(backup())[:-2] + applications + "]" + tail + "}"


def raw_record(interviews="", tail="", remarks="null"):
    text = json.dumps(record(remarks=SENTINEL))
    assert text.endswith('"interviews": []}')
    return text[:-2].replace(f'"{SENTINEL}"', remarks) + interviews + "]" + tail + "}"


HOSTILE = {
    "empty records": lambda: raw_backup(filled("{}")),
    "unknown keys in a record": lambda: raw_backup(raw_record(tail=wide())),
    "unknown keys in an interview": lambda: raw_backup(
        raw_record(json.dumps(interview())[:-1] + wide() + "}")
    ),
    "unknown keys at the top": lambda: raw_backup(tail=wide()),
    "empty interviews in one record": lambda: raw_backup(raw_record(filled("{}"))),
    "numbers as interviews": lambda: raw_backup(raw_record(filled("0"))),
    "nested lists": lambda: raw_backup(
        raw_record(remarks="[" + filled("[" * 400 + "]" * 400) + "]")
    ),
}
# VmHWM is this process's own peak. RLIMIT_AS keeps a regression from taking the machine down.
MEASURE = """
import resource, sys
resource.setrlimit(resource.RLIMIT_AS, (3 << 30, 3 << 30))
import app.main
from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError
from app.imports import restore

def kib(key):
    return next(int(l.split()[1]) for l in open("/proc/self/status") if l.startswith(key))

raw = bytearray(sys.stdin.buffer.read())
before = kib("VmRSS")
try:
    restore._parse(raw)
except (HTTPException, RequestValidationError):
    print((kib("VmHWM") - before) // 1024)
"""


@pytest.mark.parametrize("name", HOSTILE)
def test_a_hostile_file_is_refused_in_little_memory(name):
    raw = HOSTILE[name]().encode()
    assert 3_000_000 < len(raw) <= restore.MAX_BODY
    r = subprocess.run(
        [sys.executable, "-c", MEASURE],
        input=raw,
        capture_output=True,
        timeout=60,
        check=False,
    )
    assert r.returncode == 0, r.stderr[-300:]
    assert int(r.stdout) < 100, "MB over the idle API"


@BOTH
def test_a_file_over_the_caps_is_refused_before_its_records_are_checked(
    client, db, me, monkeypatch, url
):
    monkeypatch.setattr(restore, "APPLICATION_CAP", 2)
    monkeypatch.setattr(restore, "INTERVIEW_CAP", 2)
    r = client.post(url, json=backup({}, {}, {}))
    assert r.status_code == 409 and "2 applications" in r.json()["detail"]
    r = client.post(url, json=backup({"interviews": [{}]}, {"interviews": [{}, {}]}))
    assert r.status_code == 409 and "2 interviews" in r.json()["detail"]
    assert total(db) == 0


def test_brackets_and_quotes_inside_text_do_not_count(client, db, me):
    text = '[{"\\' * 1000
    many = [record(n, remarks=text) for n in range(20)]
    assert ok(client, backup(*many))["new_applications"] == 20
    assert {a.remarks for a in apps(db, me)} == {text}


@pytest.mark.parametrize(
    "text",
    ["[" * 5000, "{" * 5000, "[]{}:," * 800, '{"a":[1]},' * 500, '\\"[{:' * 1000]
    + ["[\n{\t:\u2028\U0001f600" * 700, "[" * 4999 + "\\", '"' + "[" * 4999],
    ids=["[", "{", "mixed", "json", "escapes", "unicode", "ends in \\", "one quote"],
)
def test_a_real_backup_full_of_brackets_in_text_restores(client, db, users, me, text):
    """Far more brackets than MAX_CONTAINERS, all inside text, through the real export."""
    db.add_all(
        JobApplication(
            created_by=me,
            company="[{:" * 60,
            job_name=f"{n} }}]:{{[",
            status=ApplicationStatus.SAVED,
            remarks=text,
        )
        for n in range(60)
    )
    db.commit()
    r = client.post("/api/v1/export", params={"format": "json"})
    # as the browser sends it (JSON.stringify), and as the file was downloaded
    compact = json.dumps(r.json(), separators=(",", ":"), ensure_ascii=False).encode()
    assert sum(r.text.count(c) for c in "[{:") > restore.MAX_CONTAINERS
    as_user(client, "tok-b")
    for url, body in ((PREVIEW, r.content), (RESTORE, compact)):
        answer = client.post(url, content=body)
        assert answer.status_code == 200, answer.text
        assert answer.json()["new_applications"] == 60
    assert {a.remarks for a in apps(db, users[1].id)} == {text}


def test_checking_stops_after_fifty_errors(client, me, monkeypatch):
    checked = []
    real = restore._error
    monkeypatch.setattr(restore, "_error", lambda e: checked.append(1) or real(e))
    r = client.post(PREVIEW, json=backup(*(record(i, status="x") for i in range(500))))
    assert r.status_code == 422 and len(r.json()["detail"]) == 50
    assert len(checked) == 50


def test_a_file_as_large_as_an_export_can_be_is_accepted():
    many = [record(n, interviews=[interview()] * (3 if n < 1000 else 2)) for n in range(2000)]
    raw = json.dumps(backup(*many), separators=(",", ":")).encode()
    assert len(raw) <= restore.MAX_BODY
    assert len(restore._parse(bytearray(raw)).applications) == 2000


def test_rate_limits_are_shared_with_import(client, me, monkeypatch):
    monkeypatch.setattr(config, "IMPORT_USER_LIMIT", 1)
    ok(client, backup())
    assert client.post(RESTORE, json=backup()).status_code == 429
    r = client.post("/api/v1/import", json={"items": [{}]})
    assert r.status_code == 429


# ---- one user cannot write into another's data ---------------------------------------------------


def test_another_users_same_job_neither_matches_nor_changes(client, db, users, me):
    ok(client, backup(record(remarks="a's", interviews=[interview()])))
    as_user(client, "tok-b")
    out = ok(client, backup(record(remarks="b's")))
    assert out["new_applications"] == 1 and out["items"][0]["match"] is None
    assert [r.remarks for r in apps(db, me)] == ["a's"]
    assert [r.remarks for r in apps(db, users[1].id)] == ["b's"]


@pytest.mark.parametrize("key", ["id", "created_by", "job_url_key", SENTINEL])
def test_ids_and_unknown_application_keys_are_refused(client, db, users, me, key):
    r = client.post(RESTORE, json=backup(record(**{key: users[1].id})))
    assert r.status_code == 422 and SENTINEL not in r.text
    assert total(db) == 0


@pytest.mark.parametrize("key", ["id", "job_application_id"])
def test_ids_on_an_interview_are_refused(client, db, me, key):
    r = client.post(RESTORE, json=backup(record(interviews=[interview(**{key: 1})])))
    assert r.status_code == 422
    assert total(db) == 0


@BOTH
def test_needs_a_session_and_blocks_other_sites(client, db, me, url):
    r = client.post(url, json=backup(record()), headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    client.cookies.clear()
    assert client.post(url, json=backup(record())).status_code == 401
    assert total(db) == 0


# ---- preview -------------------------------------------------------------------------------------


def test_preview_writes_nothing_and_agrees_with_the_restore(client, db, me):
    ok(client, backup(record(1)))
    file = backup(record(1, interviews=[interview()]), record(2, interviews=[interview()]))
    seen = ok(client, file, PREVIEW)
    assert (total(db), total(db, Interview)) == (1, 0)
    assert ok(client, file) == seen


# ---- drift guard ---------------------------------------------------------------------------------


def test_every_column_is_backed_up_and_restored(client, db, me):
    """A new column fails here until the export writes it and restore reads it, or it is listed."""
    skip = {"id", "created_by", "job_url_key", "job_application_id"}
    seed(db, me)
    exported = export(client)["applications"]
    pairs = [
        (JobApplication, restore.BackupApplication, exported[0], {"interviews"}),
        (
            Interview,
            restore.BackupInterview,
            next(a for a in exported if a["interviews"])["interviews"][0],
            set(),
        ),
    ]
    for model, schema, row, nested in pairs:
        columns = {c.name for c in model.__table__.columns} - skip
        assert set(row) - nested == columns
        assert set(schema.model_fields) - nested == columns


# ---- two at once ---------------------------------------------------------------------------------


def test_two_restores_at_once_create_one_copy(client, db, me, monkeypatch):
    file = backup(*(record(i, interviews=[interview()]) for i in range(5)))
    holding, release, second_done = (threading.Event() for _ in range(3))
    real, calls, out = restore._pair, [], {}

    def hold(*args):
        found = real(*args)
        calls.append(1)
        if len(calls) == 1:
            holding.set()
            assert release.wait(timeout=10)
        return found

    monkeypatch.setattr(restore, "_pair", hold)

    def send(key, done):
        try:
            with TestClient(app) as c:
                as_user(c, "tok-a")
                r = c.post(RESTORE, json=copy.deepcopy(file))
                out[key] = (r.status_code, r.json().get("new_applications"))
        finally:
            done.set()

    threads = [spawn(send, "a", threading.Event())]
    try:
        assert holding.wait(timeout=10)
        threads.append(spawn(send, "b", second_done))
        wait_for_lock_waiter(done=second_done)
        assert not second_done.is_set()
    finally:
        release.set()
    join_all(threads)
    assert out == {"a": (200, 5), "b": (200, 0)}
    assert (total(db), total(db, Interview)) == (5, 5)

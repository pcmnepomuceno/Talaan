"""Whatever ImportRow accepts, ApplicationCreate must accept too: the commit builds an
ApplicationCreate from each row after validating it, so a mismatch would be a 500 in the middle of
the insert. ImportRow is stricter on purpose (the date window, a date for non-saved rows)."""

from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from app.applications.models import ApplicationStatus, ModeOfWork
from app.applications.schemas import ApplicationCreate
from app.imports.schemas import ImportRow
from app.suggestions import schemas
from tests.conftest import as_user
from tests.imports.helpers import COMMIT, row

# 2026-06-15 10:00 in Manila.
NOW = datetime(2026, 6, 15, 2, 0, tzinfo=timezone.utc)
URL = "https://jobs.example.test/"


@pytest.fixture(autouse=True)
def pinned_clock(monkeypatch):
    monkeypatch.setattr(schemas, "_now", lambda: NOW)


def fields(**over):
    base = {
        "company": "Acme Test Co",
        "job_name": "Engineer",
        "status": "applied",
        "mode_of_work": "remote",
        "job_url": None,
        "date_applied": "2026-06-10",
        "remarks": None,
    }
    return {**base, **over}


def accepts(model, data) -> bool:
    try:
        model(**data)
    except ValidationError:
        return False
    return True


CASES = [
    # (id, fields, ImportRow accepts?)
    ("company 1", fields(company="x"), True),
    ("company 200", fields(company="x" * 200), True),
    ("company 201", fields(company="x" * 201), False),
    ("company empty", fields(company=""), False),
    ("company spaces", fields(company="   "), False),
    ("company NUL", fields(company="a\x00b"), False),
    ("company surrogate", fields(company="a\ud800b"), False),
    ("company padded", fields(company="  Acme Test Co  "), True),
    ("company 200 padded", fields(company=" " + "x" * 200 + " "), True),
    ("job_name 1", fields(job_name="x"), True),
    ("job_name 200", fields(job_name="x" * 200), True),
    ("job_name 201", fields(job_name="x" * 201), False),
    ("job_name empty", fields(job_name=""), False),
    ("job_name spaces", fields(job_name=" \t "), False),
    ("job_name NUL", fields(job_name="\x00"), False),
    ("job_name surrogate", fields(job_name="\udfff"), False),
    ("job_name padded", fields(job_name="  Engineer\t"), True),
    ("url None", fields(job_url=None), True),
    ("url empty", fields(job_url=""), True),
    ("url blank", fields(job_url="   "), True),
    ("url https", fields(job_url=URL + "1"), True),
    ("url http", fields(job_url="http://jobs.example.test/1"), True),
    ("url upper scheme", fields(job_url="HTTPS://JOBS.EXAMPLE.TEST/1"), True),
    ("url port", fields(job_url="https://jobs.example.test:8443/1"), True),
    ("url query utm", fields(job_url=URL + "1?id=7&utm_source=x&fbclid=y"), True),
    ("url fragment", fields(job_url=URL + "1#apply"), True),
    ("url trailing slash", fields(job_url=URL), True),
    ("url padded", fields(job_url="  " + URL + "1 "), True),
    ("url 2000", fields(job_url=URL + "a" * (2000 - len(URL))), True),
    ("url 2001", fields(job_url=URL + "a" * (2001 - len(URL))), False),
    ("url space", fields(job_url="https://jobs.example.test/a b"), False),
    ("url ftp", fields(job_url="ftp://jobs.example.test/1"), False),
    ("url javascript", fields(job_url="javascript:alert(1)"), False),
    ("url userinfo", fields(job_url="https://user:pw@jobs.example.test/1"), False),
    ("url no host", fields(job_url="https:///1"), False),
    ("url bad port", fields(job_url="https://jobs.example.test:99999/1"), False),
    ("remarks None", fields(remarks=None), True),
    ("remarks empty", fields(remarks=""), True),
    ("remarks 5000", fields(remarks="x" * 5000), True),
    ("remarks 5001", fields(remarks="x" * 5001), False),
    ("remarks NUL", fields(remarks="a\x00b"), False),
    ("remarks surrogate", fields(remarks="a\ud800b"), False),
    ("remarks newlines", fields(remarks="a\nb\r\nc\t"), True),
    ("saved no date", fields(status="saved", date_applied=None), True),
    ("saved with date", fields(status="saved"), True),
    ("applied with date", fields(status="applied"), True),
    ("applied no date", fields(status="applied", date_applied=None), False),
    ("window low edge", fields(date_applied="2000-01-01"), True),
    ("window below", fields(date_applied="1999-12-31"), False),
    ("window tomorrow", fields(date_applied="2026-06-16"), True),
    ("window after tomorrow", fields(date_applied="2026-06-17"), False),
    ("bad date text", fields(date_applied="16/06/2026"), False),
    ("bad status", fields(status="under review"), False),
    ("bad mode", fields(mode_of_work="onsite"), False),
    ("empty mode", fields(mode_of_work=""), False),
    ("mode null", fields(mode_of_work=None), True),
    ("missing mode", {k: v for k, v in fields().items() if k != "mode_of_work"}, False),
    *[
        (f"status {s.value}", fields(status=s.value, date_applied="2026-06-10"), True)
        for s in ApplicationStatus
    ],
    *[(f"mode {m.value}", fields(mode_of_work=m.value), True) for m in ModeOfWork],
]


@pytest.mark.parametrize(
    "data, expected", [c[1:] for c in CASES], ids=[c[0] for c in CASES]
)
def test_import_row_accepts_implies_application_create_accepts(data, expected):
    assert accepts(ImportRow, data) is expected
    if expected:
        # Compare what is stored: the same trimmed values from both models.
        imported = ImportRow(**data).model_dump(exclude={"allow_duplicate"})
        created = ApplicationCreate(**imported)
        assert created.company == imported["company"]
        assert created.job_name == imported["job_name"]
        assert created.job_url == imported["job_url"]
        assert created.remarks == imported["remarks"]
        assert created.company == data["company"].strip()
        assert created.job_name == data["job_name"].strip()


def test_every_import_field_is_an_application_field():
    allowed = set(ApplicationCreate.model_fields)
    assert set(ImportRow.model_fields) - {"allow_duplicate"} <= allowed


def test_the_accepted_url_and_remarks_edges_commit_through_the_route(client, db, users):
    as_user(client, "tok-a")
    urls = [
        "HTTPS://JOBS.EXAMPLE.TEST/upper",
        "https://jobs.example.test:8443/port",
        "https://jobs.example.test/query?id=7&utm_source=x",
        "https://jobs.example.test/fragment#apply",
        "https://jobs.example.test/trailing/",
        URL + "a" * (2000 - len(URL)),
    ]
    rows = [row(i, job_url=u, remarks="x" * 5000) for i, u in enumerate(urls)]
    rows.append(row(len(urls), job_url=..., remarks="a\nb\r\n\t"))
    r = client.post(COMMIT, json={"items": rows})
    assert r.status_code == 200, r.text
    assert r.json()["created"] == len(rows)

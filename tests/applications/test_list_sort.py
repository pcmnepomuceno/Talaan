import pytest

from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from tests.conftest import as_user

URL = "/api/v1/applications"


@pytest.fixture
def a(client, users):
    as_user(client, "tok-a")
    return client


def create(client, **over):
    r = client.post(
        URL,
        json={
            "company": "Acme",
            "job_name": "Dev",
            "status": "applied",
            "mode_of_work": "remote",
            **over,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def ids(client, **params):
    r = client.get(URL, params=params)
    assert r.status_code == 200, r.text
    return [i["id"] for i in r.json()["items"]]


def undated_applied(db, user, company="Acme"):
    """The API always dates a non-saved row, so an undated one goes straight into the DB."""
    row = JobApplication(
        company=company,
        job_name="Dev",
        status=ApplicationStatus.APPLIED,
        mode_of_work=ModeOfWork.REMOTE,
        created_by=user.id,
    )
    db.add(row)
    db.commit()
    return row.id


def test_default_is_newest_applied_first_undated_last(a):
    jan2 = create(a, date_applied="2026-01-02")
    jan5 = create(a, date_applied="2026-01-05")
    none = create(a, status="saved")
    jan5b = create(a, date_applied="2026-01-05")
    jan1 = create(a, date_applied="2026-01-01")
    assert ids(a) == [jan5b, jan5, jan2, jan1, none]


def test_sort_status_is_pipeline_order(a):
    made = {
        s.value: create(a, status=s.value) for s in reversed(list(ApplicationStatus))
    }
    want = [
        "saved",
        "applied",
        "screening",
        "interviewing",
        "offered",
        "accepted",
        "rejected",
        "withdrawn",
        "ghosted",
    ]
    assert ids(a, sort="status", order="asc") == [made[s] for s in want]
    assert ids(a, sort="status", order="desc") == [made[s] for s in reversed(want)]


def test_sort_company_ignores_case(a):
    beta = create(a, company="beta")
    acme = create(a, company="acme")
    alpha = create(a, company="Alpha")
    assert ids(a, sort="company", order="asc") == [acme, alpha, beta]


def test_sort_updated_at_puts_the_last_edit_first(a):
    first, second, third = create(a), create(a), create(a)
    assert a.patch(f"{URL}/{first}", json={"remarks": "x"}).status_code == 200
    assert ids(a, sort="updated_at") == [first, third, second]


def test_sort_date_asc_keeps_undated_last(a):
    jan5 = create(a, date_applied="2026-01-05")
    none = create(a, status="saved")
    jan1 = create(a, date_applied="2026-01-01")
    assert ids(a, sort="date_applied", order="asc") == [jan1, jan5, none]


@pytest.mark.parametrize("order", ["asc", "desc"])
def test_ties(a, order):
    old = create(a, date_applied="2026-01-01")
    none = create(a, status="saved")
    new1 = create(a, date_applied="2026-02-01")
    new2 = create(a, date_applied="2026-02-01")
    same_day = [new1, new2] if order == "asc" else [new2, new1]
    # Same company: newest applied first in both directions, then id in the chosen direction.
    assert ids(a, sort="company", order=order) == [*same_day, old, none]
    by_date = [old, *same_day] if order == "asc" else [*same_day, old]
    assert ids(a, sort="date_applied", order=order) == [*by_date, none]


@pytest.mark.parametrize("order", ["asc", "desc"])
def test_paging_is_stable(a, order):
    rows = {}
    for status in ("offered", "saved", "applied"):
        for day in ("2026-01-02", "2026-01-03", "2026-01-01"):
            rows[status, day] = create(a, status=status, date_applied=day)
    # Same status and date: only id can order these two, and they land on both sides of a page break.
    twins = [create(a, status="applied", date_applied="2026-01-04") for _ in range(2)]
    statuses = ["saved", "applied", "offered"]
    if order == "desc":
        statuses.reverse()
        twins.reverse()
    want = []
    for status in statuses:
        if status == "applied":
            want += twins
        want += [rows[status, f"2026-01-0{d}"] for d in (3, 2, 1)]
    assert want[3:5] == twins  # offsets 2-3 and 4-5 are different pages
    assert ids(a, sort="status", order=order) == want
    paged = [
        i
        for off in range(0, len(want), 2)
        for i in ids(a, sort="status", order=order, limit=2, offset=off)
    ]
    assert paged == want


@pytest.mark.parametrize(
    "params",
    [
        {"sort": "created_at"},
        {"order": "up"},
        {"sort": "company", "follow_up": "true"},
        {"order": "asc", "follow_up": "true"},
    ],
)
def test_bad_sort_params(a, params):
    assert a.get(URL, params=params).status_code == 422


@pytest.mark.parametrize("order", ["asc", "desc"])
def test_same_status_lists_newest_applied_first(a, db, users, order):
    old = create(a, date_applied="2026-01-01")
    new = create(a, date_applied="2026-02-01")
    none = undated_applied(db, users[0])
    assert ids(a, status="applied", sort="status", order=order) == [new, old, none]

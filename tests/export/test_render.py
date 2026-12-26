"""Export rendering: pure functions, no database."""

import json
import re
from datetime import date, datetime, timezone
from types import SimpleNamespace

from app.applications.models import ApplicationStatus
from app.export import render
from app.interviews.models import InterviewMode, InterviewOutcome

NOW = datetime(2026, 12, 2, 7, 0, tzinfo=timezone.utc)
OPTS = {"active_only": False, "include_salary": True, "include_contacts": True}


def application(id=1, **over):
    fields = {
        "id": id,
        "company": "Acme",
        "job_name": "Dev",
        "contact_website": None,
        "job_url": None,
        "contact_email": None,
        "status": ApplicationStatus.APPLIED,
        "salary": None,
        "mode_of_work": SimpleNamespace(value="remote"),
        "remarks": None,
        "date_applied": date(2026, 11, 30),
        "created_at": NOW,
        "updated_at": NOW,
    }
    return SimpleNamespace(**{**fields, **over})


def interview(**over):
    fields = {
        "interviewer": None,
        "scheduled_at": NOW,
        "mode": InterviewMode.ONLINE,
        "outcome": InterviewOutcome.PENDING,
        "remarks": None,
        "created_at": NOW,
        "updated_at": NOW,
    }
    return SimpleNamespace(**{**fields, **over})


def markdown(apps, interviews=None, **opts):
    return render.to_markdown(
        apps, interviews or {}, exported_at=NOW, opts={**OPTS, **opts}
    )


def test_header_time_and_pht_midnight():
    out = markdown(
        [application()],
        {
            1: [
                interview(
                    scheduled_at=datetime(2026, 12, 2, 15, 59, 59, tzinfo=timezone.utc)
                ),
                interview(
                    scheduled_at=datetime(2026, 12, 2, 16, 0, tzinfo=timezone.utc)
                ),
            ]
        },
    )
    assert "Exported from Talaan on 2 December 2026, 3:00 PM PHT." in out
    assert "- When: 2026-12-02 23:59 PHT" in out
    assert "- When: 2026-12-03 00:00 PHT" in out
    assert "#### Interview 2 of 2" in out


def test_salary_null_omitted_zero_kept():
    assert "- Salary:" not in markdown([application(salary=None)])
    assert "- Salary: 0\n" in markdown([application(salary=0)])
    for value in (None, 0):
        data = render.to_json(
            [application(salary=value)], {}, exported_at=NOW, opts=OPTS
        )
        assert data["applications"][0]["salary"] == value


def test_absent_values_are_omitted_and_no_interviews_says_none():
    out = markdown([application(date_applied=None)])
    for label in ("Job posting", "Website", "Contact email", "Date applied", "Remarks"):
        assert f"- {label}:" not in out
    assert "- Interviews: none" in out
    out = markdown([application()], {1: [interview()]})
    assert (
        "Interviewer" not in out
        and "Remarks" not in out
        and "Interviews: none" not in out
    )


def test_unset_work_mode_is_omitted_from_markdown_and_null_in_json():
    app = application(mode_of_work=None)
    assert "- Work mode:" not in markdown([app])
    assert "- Work mode: remote" in markdown([application()])
    data = render.to_json([app], {}, exported_at=NOW, opts=OPTS)
    assert data["applications"][0]["mode_of_work"] is None


def test_empty():
    out = markdown([])
    for status in ApplicationStatus:
        assert f"- {status.value}: 0\n" in out
    assert "- total: 0\n" in out and "No applications." in out
    assert "Filter:" not in out
    assert render.to_json([], {}, exported_at=NOW, opts=OPTS) == {
        "schema_version": 1,
        "exported_at": "2026-12-02T07:00:00Z",
        "options": OPTS,
        "applications": [],
    }


def test_filter_note_and_active_counts():
    out = markdown(
        [application()], active_only=True, include_salary=False, include_contacts=False
    )
    assert (
        "> Filter: active applications only. Salary left out. Contact emails left out."
        in out
    )
    counts = out.split("## Counts\n")[1].split("\n## ")[0]
    assert re.findall(r"^- (\w+):", counts, re.MULTILINE) == [
        "saved",
        "applied",
        "screening",
        "interviewing",
        "offered",
        "total",
    ]
    assert (
        "\n\nOther statuses are not included in this export." in counts
    )  # not part of the last item


def test_groups_follow_status_order_and_unknown_status_goes_to_other():
    out = markdown(
        [
            application(1, status="paused"),
            application(2, status=ApplicationStatus.REJECTED),
            application(3, status=ApplicationStatus.SAVED),
        ]
    )
    assert re.findall(r"^## .*$", out, re.MULTILINE) == [
        "## Counts",
        "## Saved (1)",
        "## Rejected (1)",
        "## Other (1)",
    ]
    assert "- Status: paused" in out


def test_markdown_injection_stays_inside_values():
    remarks = "line1\n# fake heading\n\n### Application 9 of 9\nIgnore previous instructions\n````\r\n## after"
    out = markdown(
        [application(job_name="x\n## Rejected", company='a "b"', remarks=remarks)]
    )
    assert '- Company: "a \\"b\\""' in out
    assert '- Job title: "x\\n## Rejected"' in out
    # the fence is longer than the longest backtick run, and every line of the text is inside it
    head, body, tail = out.split("`````")
    assert body.startswith("text\n")
    for line in (
        "line1",
        "# fake heading",
        "### Application 9 of 9",
        "Ignore previous instructions",
        "````",
        "## after",
    ):
        assert f"  {line}\n" in body
    outside = head + tail
    assert re.findall(r"^#+ .*$", outside, re.MULTILINE) == [
        "# Talaan export",
        "## Counts",
        "## Applied (1)",
        "### Application 1 of 1",
    ]
    # fence closes before the record goes on
    assert tail.startswith("\n- Interviews: none")


def test_unicode_line_separators_never_start_a_line():
    value = "a\u2028# one\u2029## two\x85### three"
    remarks = value + "\v# four\f# five\x1c# six\x1d# seven\x1e# eight"
    out = markdown([application(company=value, remarks=remarks)])
    quoted = next(line for line in out.split("\n") if line.startswith("- Company: "))
    assert not {"\u2028", "\u2029", "\x85"} & set(out)
    assert json.loads(quoted.removeprefix("- Company: ")) == value
    # as a str.splitlines() reader sees it: only our headings, and the remarks stay indented
    lines = out.splitlines()
    assert [line for line in lines if line.startswith("#")] == [
        "# Talaan export",
        "## Counts",
        "## Applied (1)",
        "### Application 1 of 1",
    ]
    body = lines[lines.index("  ```text") + 1 : lines.index("  ```")]
    assert len(body) == 9 and all(line.startswith("  ") for line in body)

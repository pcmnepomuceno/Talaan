"""Shared helpers for the import tests. Synthetic data only."""

from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork

PREVIEW = "/api/v1/import/preview"
COMMIT = "/api/v1/import"
SENTINEL = "ZqxSentinel"


def add_app(db, owner, **over):
    fields = {
        "company": "Acme Test Co",
        "job_name": "Engineer",
        "status": ApplicationStatus.APPLIED,
        "mode_of_work": ModeOfWork.REMOTE,
        "created_by": owner.id,
        **over,
    }
    row = JobApplication(**fields)
    db.add(row)
    db.commit()
    return row


def row(n=0, **over):  # a value of ... drops the key
    """One commit row (every required field of ImportRow)."""
    base = {
        "company": "Acme Test Co",
        "job_name": f"Engineer {n}",
        "status": "applied",
        "mode_of_work": "remote",
        "job_url": f"https://jobs.example.test/{n}",
        "date_applied": "2026-06-10",
    }
    return {k: v for k, v in {**base, **over}.items() if v is not ...}


def pre(n=0, **over):
    """One preview row (identity fields only)."""
    base = {
        "company": "Acme Test Co",
        "job_name": f"Engineer {n}",
        "job_url": f"https://jobs.example.test/{n}",
    }
    return {k: v for k, v in {**base, **over}.items() if v is not ...}

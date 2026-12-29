"""Restore a JSON backup (POST /export?format=json): POST /restore/preview says what would be added,
POST /restore adds it. Session cookie only. Adds what is missing, skips what exists, never changes
or deletes a row. All or nothing: one bad record and nothing is written. Nothing here logs.

The file carries no ids and `extra="forbid"` refuses any: rows belong to the session's user, and an
interview goes only under the application created from the same record.

Lock order: as in the import (app/imports/router.py), whose limits this shares."""

import json
from collections import defaultdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StrictBool,
    StrictInt,
    ValidationError,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.applications import job_url
from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.applications.router import _to_columns
from app.applications.schemas import INT4_MAX, JobUrl, Name, Remarks, Website
from app.database import get_db
from app.export.router import APPLICATION_CAP, INTERVIEW_CAP
from app.imports.router import import_user, lock_user, preview_user
from app.interviews.models import Interview, InterviewMode, InterviewOutcome
from app.interviews.schemas import Interviewer, ScheduledAt
from app.suggestions.matching import name_key
from app.suggestions.router import read_body

router = APIRouter(tags=["restore"])

# 3.5 MiB: Vercel refuses a body over 4 MB on its way through frontend/src/proxy.ts.
# frontend/src/lib/restore.ts mirrors this.
MAX_BODY = 3_670_016
MAX_ERRORS = 50
VERSION = 1

Timestamp = ScheduledAt  # aware, years 1900 to 2200


class BackupInterview(BaseModel):
    """The export always writes every key, so a missing one means a damaged file: no defaults."""

    model_config = ConfigDict(extra="forbid")

    interviewer: Interviewer | None
    scheduled_at: ScheduledAt
    mode: InterviewMode
    outcome: InterviewOutcome
    remarks: Remarks | None
    created_at: Timestamp
    updated_at: Timestamp


class BackupApplication(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: Name
    job_name: Name
    contact_website: Website | None
    job_url: JobUrl
    # May be absent, but only when the file's options say they were left out (see _parse).
    contact_email: EmailStr | None = None
    salary: Annotated[StrictInt, Field(ge=0, le=INT4_MAX)] | None = None
    status: ApplicationStatus
    mode_of_work: ModeOfWork | None  # null is Not set
    remarks: Remarks | None
    date_applied: date | None
    created_at: Timestamp
    updated_at: Timestamp
    interviews: list[BackupInterview]


class BackupOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    active_only: StrictBool
    include_salary: StrictBool
    include_contacts: StrictBool


class Backup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: int
    exported_at: Timestamp
    options: BackupOptions
    applications: list[BackupApplication]


_FIELDS = {
    name
    for model in (Backup, BackupOptions, BackupApplication, BackupInterview)
    for name in model.model_fields
}


def _refuse(*errors: tuple[tuple, str]) -> RequestValidationError:
    return RequestValidationError(
        [
            {"type": "value_error", "loc": ("body", *loc), "msg": msg, "input": None}
            for loc, msg in errors[:MAX_ERRORS]
        ]
    )


def _error(err: dict) -> tuple[tuple, str]:
    # An unknown key is the file's own text, so it is left out.
    loc = tuple(p for p in err["loc"] if isinstance(p, int) or p in _FIELDS)
    # The email validator quotes characters of the address.
    email = loc[-1:] == ("contact_email",)
    return loc, "Enter a valid email address." if email else err["msg"]


def _parse(raw: bytearray) -> Backup:
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        raise _refuse(((), "This file is not valid JSON. It may be cut off.")) from None
    version = data.get("schema_version") if isinstance(data, dict) else None
    if type(version) is int and version > VERSION:
        raise _refuse(((), "This backup was made by a newer version of Talaan."))
    if type(version) is not int or version != VERSION:
        raise _refuse(((), "This is not a Talaan backup."))
    try:
        backup = Backup.model_validate(data)
    except ValidationError as e:
        errors = e.errors(include_url=False, include_input=False, include_context=False)
        raise _refuse(*map(_error, errors)) from None
    required = [
        key
        for key, kept in (
            ("salary", backup.options.include_salary),
            ("contact_email", backup.options.include_contacts),
        )
        if kept
    ]
    missing = [
        (("applications", i, key), "Field required")
        for i, a in enumerate(backup.applications)
        for key in required
        if key not in a.model_fields_set
    ]
    if missing:
        raise _refuse(*missing)
    return backup


# "Already exists" is the rule of app/suggestions/matching.py (URL key, else name_key), used one to
# one: the exact partners first, so a looser match cannot take one. created_at only tells identical
# twins apart; on its own it never matches anything.
_RULES = (
    lambda url, name, created: (url, name, created),
    lambda url, name, created: (url, name),
    lambda url, name, created: url,
    lambda url, name, created: name,
)


def _pair(rows: list, records: list[BackupApplication]) -> list:
    """For each record the existing row it is, or None (new). Each row (oldest first) is used once."""
    row_keys = [
        (r.job_url_key, name_key(r.company, r.job_name), r.created_at) for r in rows
    ]
    record_keys = [
        (
            job_url.key(a.job_url) if a.job_url else None,
            name_key(a.company, a.job_name),
            a.created_at,
        )
        for a in records
    ]
    found: list = [None] * len(records)
    taken: set[int] = set()
    for rule in _RULES:
        free = defaultdict(list)
        for row, keys in reversed(list(zip(rows, row_keys, strict=True))):
            if row.id not in taken:
                free[rule(*keys)].append(row)  # pop() gives the oldest
        for i, keys in enumerate(record_keys):
            key = rule(*keys)
            if found[i] is None and key is not None and free.get(key):
                found[i] = free[key].pop()
                taken.add(found[i].id)
    return found


def _plan(db: Session, user_id: int, backup: Backup) -> tuple[dict, list]:
    """What a restore does now: the answer of both routes, and the records to create."""
    rows = db.execute(
        select(
            JobApplication.id,
            JobApplication.company,
            JobApplication.job_name,
            JobApplication.job_url_key,
            JobApplication.created_at,
        )
        .where(JobApplication.created_by == user_id)
        .order_by(JobApplication.id)
    ).all()
    times = defaultdict(set)
    interviews = 0
    for app_id, at in db.execute(
        select(Interview.job_application_id, Interview.scheduled_at)
        .join(JobApplication, Interview.job_application_id == JobApplication.id)
        .where(JobApplication.created_by == user_id)
    ):
        times[app_id].add(at)
        interviews += 1

    records = backup.applications
    found = _pair(rows, records)
    new = [a for a, row in zip(records, found, strict=True) if row is None]
    new_interviews = sum(len(a.interviews) for a in new)
    # The export's caps, so a restored account can always be backed up again.
    for adding, have, cap, what in (
        (len(new), len(rows), APPLICATION_CAP, "applications"),
        (new_interviews, interviews, INTERVIEW_CAP, "interviews"),
    ):
        if adding and have + adding > cap:
            raise HTTPException(
                status_code=409,
                detail=f"You can have at most {cap} {what}. This backup would go over that.",
            )
    return {
        "exported_at": backup.exported_at,
        "options": backup.options,
        "new_applications": len(new),
        "new_interviews": new_interviews,
        "existing_applications": len(records) - len(new),
        # In the file under an application that is skipped, and at a time it has no interview.
        "interviews_not_added": sum(
            i.scheduled_at not in times[row.id]
            for a, row in zip(records, found, strict=True)
            if row is not None
            for i in a.interviews
        ),
        "items": [
            {
                "index": i,
                "match": row
                and {"id": row.id, "company": row.company, "job_name": row.job_name},
            }
            for i, row in enumerate(found)
        ],
    }, new


async def backup_body(request: Request) -> bytearray:
    return await read_body(request, MAX_BODY)


@router.post("/restore/preview")
def preview(
    # Auth, then the limit, then the body: declared in that order. The JSON is parsed here, in the
    # worker thread, so a large file does not hold up the event loop.
    user_id: int = Depends(preview_user),
    raw: bytearray = Depends(backup_body),
    db: Session = Depends(get_db),
) -> dict:
    return _plan(db, user_id, _parse(raw))[0]


@router.post("/restore")
def restore(
    user_id: int = Depends(import_user),
    raw: bytearray = Depends(backup_body),
    db: Session = Depends(get_db),
) -> dict:
    backup = _parse(raw)
    lock_user(db, user_id)
    answer, new = _plan(db, user_id, backup)
    # Not create_row: it would fill an empty date_applied with today. File order is kept, because
    # rows of one CSV import share a created_at and the export breaks ties by id.
    rows = [
        JobApplication(
            **_to_columns(a.model_dump(exclude={"interviews"})), created_by=user_id
        )
        for a in new
    ]
    db.add_all(rows)
    db.flush()
    db.add_all(
        Interview(**i.model_dump(), job_application_id=row.id)
        for a, row in zip(new, rows, strict=True)
        for i in a.interviews
    )
    db.commit()
    return answer

"""Restore a JSON backup (POST /export?format=json): POST /restore/preview says what would be added,
POST /restore adds it. Session cookie only. Adds what is missing, skips what exists, never changes
or deletes a row. All or nothing: one bad record and nothing is written. Nothing here logs.

The file carries no ids and `extra="forbid"` refuses any: rows belong to the session's user, and an
interview goes only under the application created from the same record.

Lock order: as in the import (app/imports/router.py), whose limits this shares."""

import json
import re
import threading
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    FailFast,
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
from app.body_limit import read_body
from app.database import get_db
from app.export.router import APPLICATION_CAP, INTERVIEW_CAP
from app.imports.router import import_user, lock_user, preview_user
from app.interviews.models import Interview, InterviewMode, InterviewOutcome
from app.interviews.schemas import Interviewer
from app.suggestions.matching import name_key
from app.suggestions.router import MAX_ERRORS

router = APIRouter(tags=["restore"])

# 3.5 MiB: Vercel refuses a body over 4 MB on its way through frontend/src/proxy.ts.
# frontend/src/lib/restore.ts mirrors this.
MAX_BODY = 3_670_016
VERSION = 1
# A small body can still cost gigabytes once parsed, and the API has 512 MB for everyone. The largest
# file an export can write has about 9000 objects and lists, and 13 keys in one object.
MAX_CONTAINERS = 20_000
MAX_KEYS = 50
_NOT_A_BACKUP = "This is not a Talaan backup."
# A whole string, or an opening bracket outside one. The closing quote is optional, so an unfinished
# string is one match and the scan stays linear.
_TOKENS = re.compile(r'"(?:[^"\\]|\\.)*+"?|[\[{]', re.DOTALL)
# One file is parsed at a time: 30 at once from one user would otherwise add up.
_parsing = threading.Lock()

_FIRST = datetime(1899, 12, 31, tzinfo=timezone.utc)
_END = datetime(2201, 1, 2, tzinfo=timezone.utc)


def _sane_range(v: datetime) -> datetime:
    """The interview rule (years 1900 to 2200) plus a day at each end: that rule reads the year in
    the offset it was sent in, and the export writes UTC."""
    if not _FIRST <= v < _END:
        raise ValueError("The year must be between 1900 and 2200")
    return v


Timestamp = Annotated[AwareDatetime, AfterValidator(_sane_range)]


class BackupInterview(BaseModel):
    """The export always writes every key, so a missing one means a damaged file: no defaults."""

    model_config = ConfigDict(extra="forbid")

    interviewer: Interviewer | None
    scheduled_at: Timestamp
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
    # FailFast: only the first bad interview of a record is reported, not one error for each.
    interviews: Annotated[list[BackupInterview], FailFast()]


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


def _object(pairs: list[tuple]) -> dict:
    if len(pairs) > MAX_KEYS:  # each unknown key would be an error of its own
        raise _refuse(((), _NOT_A_BACKUP))
    return dict(pairs)


def _load(raw: bytearray):
    """json.loads, refusing first what no backup has: the parsed tree is what takes the memory."""
    try:
        text = raw.decode("utf-8-sig")
        containers = 0
        for token in _TOKENS.finditer(text):
            containers += text[token.start()] != '"'
            if containers > MAX_CONTAINERS:
                raise _refuse(((), _NOT_A_BACKUP))
        return json.loads(text, object_pairs_hook=_object)
    except (ValueError, RecursionError):  # bad UTF-8, bad JSON, a huge number, too deep
        raise _refuse(((), "This file is not valid JSON. It may be cut off.")) from None


def _over(cap: int, what: str) -> HTTPException:
    return HTTPException(
        status_code=409,
        detail=f"You can have at most {cap} {what}. This backup would go over that.",
    )


def _validate(model: type[BaseModel], data, *loc) -> tuple:
    """(the model, no errors) or (None, its errors)."""
    try:
        return model.model_validate(data), []
    except ValidationError as e:
        errors = e.errors(include_url=False, include_input=False, include_context=False)
        return None, [((*loc, *at), msg) for at, msg in map(_error, errors)]


def _parse(raw: bytearray) -> Backup:
    with _parsing:
        return _checked(_load(raw))


def _checked(data) -> Backup:
    version = data.get("schema_version") if isinstance(data, dict) else None
    if type(version) is int and version > VERSION:
        raise _refuse(((), "This backup was made by a newer version of Talaan."))
    if type(version) is not int or version != VERSION:
        raise _refuse(((), _NOT_A_BACKUP))
    # The caps first, then record by record, so the errors held are never many more than MAX_ERRORS.
    records = data.get("applications")
    if isinstance(records, list):
        if len(records) > APPLICATION_CAP:
            raise _over(APPLICATION_CAP, "applications")
        lists = (a.get("interviews") for a in records if isinstance(a, dict))
        if sum(len(x) for x in lists if isinstance(x, list)) > INTERVIEW_CAP:
            raise _over(INTERVIEW_CAP, "interviews")
        data["applications"] = []
    backup, errors = _validate(Backup, data)
    for i, item in enumerate(records if isinstance(records, list) else ()):
        if len(errors) >= MAX_ERRORS:
            break
        application, bad = _validate(BackupApplication, item, "applications", i)
        errors += bad
        if backup and application:
            backup.applications.append(application)
    if errors:
        raise _refuse(*errors)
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
            raise _over(cap, what)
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

"""Pydantic schemas: one item of POST /suggestions, and the inbox responses. Items carry extracted
fields only: there is no email subject, body or address field, and `extra="forbid"` rejects them.
Every error message is fixed text, so a rejected item never echoes what was sent. The read models
never carry `user_id`, `source_key` or `job_url_key`."""

import re
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StringConstraints,
    ValidationInfo,
    field_validator,
)

from app import text
from app.applications import job_url
from app.applications.models import ApplicationStatus
from app.applications.schemas import JobUrl, Name
from app.config import MANILA
from app.suggestions.models import SOURCES, SuggestionStatus, SuggestionType

MIN_EVENT_DATE = date(2000, 1, 1)
_HOST = re.compile(r"^(?=.{1,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")


def _now() -> datetime:
    """The event_date window's clock (a function so tests can pin it)."""
    return datetime.now(timezone.utc)


def check_event_window(v: date | None) -> date | None:
    """2000-01-01 to tomorrow (Manila date); shared by event_date and the import's date_applied."""
    if v is not None:
        latest = _now().astimezone(MANILA).date() + timedelta(days=1)
        if not MIN_EVENT_DATE <= v <= latest:
            raise ValueError("Must be between 2000-01-01 and tomorrow.")
    return v


def _domain(v: str) -> str:
    if not _HOST.fullmatch(v):
        raise ValueError("Must be a domain name such as example.com.")
    return v


SourceKey = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
    AfterValidator(text.check),
]
RuleLabel = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60),
    AfterValidator(text.check),
]
Domain = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True),
    AfterValidator(text.check),
    AfterValidator(_domain),
]


class SuggestionIn(BaseModel):
    # Field order matters: the validators below read `type` and `job_url` from info.data.
    model_config = ConfigDict(extra="forbid")

    type: SuggestionType
    company: Name
    job_title: Name
    proposed_status: ApplicationStatus | None = Field(None, validate_default=True)
    event_date: date | None = None
    job_url: JobUrl = None
    source: Literal[SOURCES]
    source_key: SourceKey | None = Field(None, validate_default=True)
    rule_label: RuleLabel | None = None
    from_domain: Domain | None = None

    @field_validator("proposed_status")
    @classmethod
    def _status_for_type(cls, v, info: ValidationInfo):
        kind = info.data.get("type")
        if kind is SuggestionType.STATUS_CHANGE and v is None:
            raise ValueError("Required for a status change.")
        if kind is SuggestionType.DISCOVERED_JOB and v is not None:
            raise ValueError("Not allowed for a discovered job.")
        return v

    @field_validator("event_date")
    @classmethod
    def _in_window(cls, v):
        return check_event_window(v)

    @field_validator("source_key")
    @classmethod
    def _derive_key(cls, v, info: ValidationInfo):
        """Omitted: derived from the job URL (normalized, so tracking parameters do not matter)."""
        # job_url absent from info.data: it failed, and that error is already reported.
        if v is None and "job_url" in info.data:
            url = info.data["job_url"]
            if not url:
                raise ValueError("Required when there is no job_url.")
            # The type and status keep different events for one job apart; the event date is
            # deliberately not part of the key.
            kind = info.data.get("type")
            status = (
                info.data.get("proposed_status")
                if kind is SuggestionType.STATUS_CHANGE
                else None
            )
            v = f"url:{kind.value if kind else ''}:{status.value if status else ''}:{job_url.key(url)}"
        return v


class SuggestionApplication(BaseModel):
    """The matched application as it is now (read at list time)."""

    id: int
    company: str
    job_name: str
    status: ApplicationStatus


class NearApplication(BaseModel):
    """One of the caller's applications that might be the same job. A flag only."""

    id: int
    company: str
    job_name: str
    kind: Literal["exact", "near"]  # exact: an accept would link to it


class SuggestionRead(BaseModel):
    id: int
    type: SuggestionType
    status: SuggestionStatus
    company: str
    job_title: str
    proposed_status: ApplicationStatus | None
    event_date: date | None
    job_url: str | None
    source: str
    rule_label: str | None
    from_domain: str | None
    created_at: datetime
    decided_at: datetime | None
    accepted_application_id: int | None
    application: SuggestionApplication | None
    near: NearApplication | None = None  # filled by the list, for pending new jobs only


class AcceptRead(SuggestionRead):
    already_tracked: bool


class SuggestionList(BaseModel):
    items: list[SuggestionRead]
    pending_count: int


class SuggestionCount(BaseModel):
    pending: int


class AcceptBody(BaseModel):
    """Optional on accept: the application a status change is about, overriding the match."""

    model_config = ConfigDict(extra="forbid")

    application_id: StrictInt | None = None

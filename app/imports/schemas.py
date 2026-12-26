"""Rows of the import: the preview sends identity fields only; the commit sends the whole row.
`extra="forbid"` rejects anything else. Every message is fixed text, so a rejected row never echoes
what was pasted."""

from datetime import date

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    ValidationInfo,
    field_validator,
)

from app.applications.models import ApplicationStatus, ModeOfWork
from app.applications.schemas import JobUrl, Name, Remarks
from app.suggestions.schemas import check_event_window


class PreviewRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: Name
    job_name: Name
    job_url: JobUrl = None


class ImportRow(PreviewRow):
    # Field order matters: _dated reads `status` from info.data.
    status: ApplicationStatus
    mode_of_work: ModeOfWork | None  # no default: the browser sends it; null is Not set
    date_applied: date | None = Field(None, validate_default=True)
    remarks: Remarks | None = None
    allow_duplicate: StrictBool = False

    @field_validator("date_applied")
    @classmethod
    def _dated(cls, v, info: ValidationInfo):
        v = check_event_window(v)
        # A non-saved row always has a date, so create_row's _fill_date never fires on an import.
        # `status` absent from info.data: it failed, and that error is already reported.
        status = info.data.get("status")
        if v is None and status is not None and status is not ApplicationStatus.SAVED:
            raise ValueError("Required unless the status is saved.")
        return v

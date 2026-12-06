"""SQLAlchemy model: Suggestions (job events pushed by an API token, awaiting accept or dismiss).

`source_key` holds the SHA-256 hex of the client's key (unique per user). Deleting the user cascades
the suggestions away; deleting an application sets `application_id` and `accepted_application_id`
to NULL. Must match alembic/versions/2026-12-04_suggestions.py (`alembic check`).
"""

import enum

from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ENUM

from app.applications.models import ApplicationStatus, _values
from app.database import Base


class SuggestionType(str, enum.Enum):
    NEW_APPLICATION = "new_application"
    STATUS_CHANGE = "status_change"
    DISCOVERED_JOB = "discovered_job"


class SuggestionStatus(str, enum.Enum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DISMISSED = "dismissed"


SOURCES = ("gmail_script", "job_alert", "discord", "api")


class Suggestion(Base):
    __tablename__ = "suggestions"
    __table_args__ = (
        CheckConstraint(
            f"source IN ({','.join(repr(s) for s in SOURCES)})",
            name="ck_suggestions_source",
        ),
        CheckConstraint(
            "char_length(rule_label) <= 60", name="ck_suggestions_rule_label_length"
        ),
        CheckConstraint(
            "char_length(from_domain) <= 100", name="ck_suggestions_from_domain_length"
        ),
        UniqueConstraint(
            "user_id", "source_key", name="uq_suggestions_user_source_key"
        ),
        Index("ix_suggestions_user_status_created", "user_id", "status", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", name="fk_suggestions_user_id", ondelete="CASCADE"),
        nullable=False,
    )
    type = Column(
        Enum(SuggestionType, name="suggestion_type", values_callable=_values),
        nullable=False,
    )
    status = Column(
        Enum(SuggestionStatus, name="suggestion_status", values_callable=_values),
        nullable=False,
        server_default=SuggestionStatus.PENDING.value,
    )
    company = Column(Text, nullable=False)
    job_title = Column(Text, nullable=False)
    proposed_status = Column(
        ENUM(
            ApplicationStatus,
            name="application_status",
            values_callable=_values,
            create_type=False,
        ),
        nullable=True,
    )
    event_date = Column(Date, nullable=True)
    job_url = Column(Text, nullable=True)
    job_url_key = Column(Text, nullable=True)
    source = Column(Text, nullable=False)
    source_key = Column(Text, nullable=False)
    rule_label = Column(Text, nullable=True)
    from_domain = Column(Text, nullable=True)
    application_id = Column(
        Integer,
        ForeignKey(
            "job_applications.id",
            name="fk_suggestions_application_id",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
    accepted_application_id = Column(
        Integer,
        ForeignKey(
            "job_applications.id",
            name="fk_suggestions_accepted_application_id",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    decided_at = Column(DateTime(timezone=True), nullable=True)

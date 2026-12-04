"""suggestions

Suggested job events pushed by a personal API token, waiting for the user to accept or dismiss.
`source_key` holds the SHA-256 hex of the client's key, unique per user. Deleting the user cascades
the suggestions away; deleting an application sets the two links to NULL and keeps the suggestion.

Revision ID: d5f2b8c41a96
Revises: c9e4a7b2d153
Create Date: 2026-12-04 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d5f2b8c41a96"
down_revision: Union[str, Sequence[str], None] = "c9e4a7b2d153"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

suggestion_type = postgresql.ENUM(
    "new_application", "status_change", "discovered_job", name="suggestion_type"
)
suggestion_status = postgresql.ENUM(
    "pending", "accepted", "dismissed", name="suggestion_status"
)
application_status = postgresql.ENUM(name="application_status", create_type=False)


def upgrade() -> None:
    op.create_table(
        "suggestions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey(
                "users.id", name="fk_suggestions_user_id", ondelete="CASCADE"
            ),
            nullable=False,
        ),
        sa.Column("type", suggestion_type, nullable=False),
        sa.Column(
            "status", suggestion_status, nullable=False, server_default="pending"
        ),
        sa.Column("company", sa.Text(), nullable=False),
        sa.Column("job_title", sa.Text(), nullable=False),
        sa.Column("proposed_status", application_status, nullable=True),
        sa.Column("event_date", sa.Date(), nullable=True),
        sa.Column("job_url", sa.Text(), nullable=True),
        sa.Column("job_url_key", sa.Text(), nullable=True),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("source_key", sa.Text(), nullable=False),
        sa.Column("rule_label", sa.Text(), nullable=True),
        sa.Column("from_domain", sa.Text(), nullable=True),
        sa.Column(
            "application_id",
            sa.Integer(),
            sa.ForeignKey(
                "job_applications.id",
                name="fk_suggestions_application_id",
                ondelete="SET NULL",
            ),
            nullable=True,
        ),
        sa.Column(
            "accepted_application_id",
            sa.Integer(),
            sa.ForeignKey(
                "job_applications.id",
                name="fk_suggestions_accepted_application_id",
                ondelete="SET NULL",
            ),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "source IN ('gmail_script','job_alert','discord','api')",
            name="ck_suggestions_source",
        ),
        sa.CheckConstraint(
            "char_length(rule_label) <= 60", name="ck_suggestions_rule_label_length"
        ),
        sa.CheckConstraint(
            "char_length(from_domain) <= 100", name="ck_suggestions_from_domain_length"
        ),
        sa.UniqueConstraint(
            "user_id", "source_key", name="uq_suggestions_user_source_key"
        ),
    )
    op.create_index(
        "ix_suggestions_user_status_created",
        "suggestions",
        ["user_id", "status", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_suggestions_user_status_created", table_name="suggestions")
    op.drop_table("suggestions")
    suggestion_status.drop(op.get_bind(), checkfirst=True)
    suggestion_type.drop(op.get_bind(), checkfirst=True)

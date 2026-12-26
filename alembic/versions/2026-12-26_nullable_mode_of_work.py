"""nullable_mode_of_work

A NULL mode_of_work means "Not set". Existing rows are not changed. The downgrade refuses while
any row is NULL: filling them with a made-up mode would invent the data this change removes.

Revision ID: f3a9c6d2b714
Revises: d5f2b8c41a96
Create Date: 2026-12-26 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f3a9c6d2b714"
down_revision: Union[str, Sequence[str], None] = "d5f2b8c41a96"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("job_applications", "mode_of_work", nullable=True)


def downgrade() -> None:
    bad = (
        op.get_bind()
        .execute(
            sa.text("SELECT count(*) FROM job_applications WHERE mode_of_work IS NULL")
        )
        .scalar()
    )
    if bad:
        raise RuntimeError(
            f"Cannot downgrade: {bad} job_applications row(s) have a NULL mode_of_work. "
            "Set a real work mode on them, then retry."
        )
    op.alter_column("job_applications", "mode_of_work", nullable=False)

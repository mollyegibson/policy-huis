"""row_filter on the load manifest

The manifest records the rule that narrowed a national source to the city, so an audit can see what was left out
without re-reading the loader's commit.

Revision ID: 0005
Revises: 0004
"""

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE raw_ams_data.load_manifest ADD COLUMN row_filter text")


def downgrade() -> None:
    raise NotImplementedError("Migrations are append-only once applied")

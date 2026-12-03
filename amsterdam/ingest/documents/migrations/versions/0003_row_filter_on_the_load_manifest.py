"""row_filter on the load manifest

The manifest records the rule that narrowed a source, so an audit can see what was left out without re-reading the
loader's commit.

Revision ID: 0003
Revises: 0002
"""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE raw_ams_docs.load_manifest ADD COLUMN row_filter text")


def downgrade() -> None:
    raise NotImplementedError("Migrations are append-only once applied")

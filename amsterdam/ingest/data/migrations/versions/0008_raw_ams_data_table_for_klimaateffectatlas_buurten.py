"""raw_ams_data table for the Klimaateffectatlas buurten source

Revision ID: 0008
Revises: 0007
"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE raw_ams_data.klimaateffectatlas_buurten (
            load_id    uuid NOT NULL REFERENCES raw_ams_data.load_manifest,
            row_number integer NOT NULL,
            record     jsonb NOT NULL,
            geom       geometry(Geometry, 4326),
            PRIMARY KEY (load_id, row_number)
        )
        """
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are append-only once applied")

"""energy schema and the cleer_factors table

Revision ID: 0001
Revises:
"""

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA energy")
    op.execute(
        """
        CREATE TABLE energy.cleer_factors (
            release                text NOT NULL,
            cleer_model            text NOT NULL,
            input_wh_per_token     numeric NOT NULL CHECK (input_wh_per_token > 0),
            input_sd_wh_per_token  numeric CHECK (input_sd_wh_per_token >= 0),
            output_wh_per_token    numeric NOT NULL CHECK (output_wh_per_token > 0),
            output_sd_wh_per_token numeric CHECK (output_sd_wh_per_token >= 0),
            source_sha256          char(64) NOT NULL,
            received               text NOT NULL,
            loader_version         text NOT NULL,
            loaded_at              timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (release, cleer_model)
        )
        """
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are append-only once applied")

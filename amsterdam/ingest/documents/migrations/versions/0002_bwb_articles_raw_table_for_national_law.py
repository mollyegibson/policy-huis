"""bwb_articles raw table for national law

One row per article of a regulation's state, from the Basiswetten Bestand: the article's label, the path that locates
it in the regulation, its text and its numbered subdivisions. `document_pages` holds a PDF, whose unit is the page;
an article is the unit a law is cited by, and a state's XML is not paginated.

Revision ID: 0002
Revises: 0001

"""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE raw_ams_docs.bwb_articles (
            load_id    uuid NOT NULL REFERENCES raw_ams_docs.load_manifest,
            row_number integer NOT NULL,
            record     jsonb NOT NULL,
            geom       geometry(Geometry, 4326),
            PRIMARY KEY (load_id, row_number)
        )
        """
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are append-only once applied")

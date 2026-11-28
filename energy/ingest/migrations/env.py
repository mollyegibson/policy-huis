from alembic import context
from policyhuis_ingest.settings import sqlalchemy_url
from sqlalchemy import create_engine

from energy_ingest.settings import Settings

config = context.config
url = config.attributes.get("database_url") or Settings().app_database_url.get_secret_value()

engine = create_engine(sqlalchemy_url(url))
with engine.connect() as connection:
    context.configure(connection=connection, version_table_schema="public")
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()

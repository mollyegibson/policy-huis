from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from testcontainers.community.postgres import PostgresContainer

PROJECT = Path(__file__).resolve().parents[1]
POSTGRES_IMAGE = "postgres:17"


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    with PostgresContainer(POSTGRES_IMAGE, driver=None) as container:
        yield container.get_connection_url()


@pytest.fixture
def migrated_url(database_url: str) -> Iterator[str]:
    """A database with the migrations applied, reset before each test."""
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute("DROP SCHEMA IF EXISTS energy CASCADE")
        conn.execute("DROP TABLE IF EXISTS public.alembic_version")
    config = Config(str(PROJECT / "alembic.ini"))
    config.attributes["database_url"] = database_url
    command.upgrade(config, "head")
    yield database_url

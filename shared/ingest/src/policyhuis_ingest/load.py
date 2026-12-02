import json
import subprocess
import uuid
from dataclasses import dataclass
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from policyhuis_ingest.archive import Archive, sha256
from policyhuis_ingest.source_types import (
    EpOnlineSource,
    Fetcher,
    Source,
    ZipCsvDownloadSource,
    download,
    iter_rows,
    parse_metadata,
    raw_table,
)


@dataclass(frozen=True)
class LoadResult:
    source_key: str
    load_id: uuid.UUID | None
    row_count: int
    skipped: bool


BATCH_SIZE = 10_000
"""Rows sent per insert statement, so a large load holds one batch rather than every row in memory."""


def _replaces_previous_load(source: Source) -> bool:
    """Whether a load keeps only its own rows: a full register snapshot supersedes the source's earlier loads."""
    return isinstance(source, (EpOnlineSource, ZipCsvDownloadSource)) and source.retention == "latest"


def loader_version(directory: Path) -> str:
    """The git commit of the repo containing `directory`, marked `-dirty` when the working tree has changes."""
    commit = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=directory, capture_output=True, text=True, check=True
    ).stdout.strip()
    status = subprocess.run(
        ["git", "status", "--porcelain"], cwd=directory, capture_output=True, text=True, check=True
    ).stdout
    return f"{commit}-dirty" if status.strip() else commit


def ingest(
    source_key: str,
    source: Source,
    fetcher: Fetcher,
    archive: Archive,
    conn: psycopg.Connection,
    raw_schema: str,
    version: str,
    api_key: str | None = None,
) -> LoadResult:
    """Download a source, archive it, then load the archived bytes into `raw_schema` in one transaction.

    The schema holds a `load_manifest` table and one table per source key, or the shared table a source names (see
    `raw_table`), with the columns `load_id`, `row_number`, `record` (jsonb) and `geom` (PostGIS geometry). Rows are
    streamed from the source and inserted in batches. A download whose data hash matches an earlier load of the same
    source is not loaded again. A source with `retention: latest` replaces the rows of its earlier loads, in the same
    transaction, and needs a raw table of its own. `api_key` is a source's secret, from settings, for the kinds that
    authenticate.
    """
    manifest = sql.Identifier(raw_schema, "load_manifest")
    downloaded = download(source, fetcher, api_key)
    data_hash = sha256(downloaded.data)
    already = conn.execute(
        sql.SQL("SELECT 1 FROM {} WHERE source_key = %s AND archive_sha256 = %s").format(manifest),
        (source_key, data_hash),
    ).fetchone()
    if already:
        return LoadResult(source_key=source_key, load_id=None, row_count=0, skipped=True)

    table_name = raw_table(source_key, source)
    if _replaces_previous_load(source) and table_name != source_key:
        raise ValueError(f"{source_key}: retention latest needs a raw table of its own, not the shared {table_name}")
    meta = parse_metadata(source, downloaded.metadata)
    prefix = f"{raw_schema}/{source_key}/{meta.source_version.isoformat()}/{data_hash}"
    archive_key = f"{prefix}.{downloaded.data_extension}"
    metadata_key = f"{prefix}.metadata.json"
    archive.put(archive_key, downloaded.data)
    archive.put(metadata_key, downloaded.metadata)

    rows = iter_rows(source, downloaded.data)
    load_id = uuid.uuid4()
    insert_row = sql.SQL(
        "INSERT INTO {} (load_id, row_number, record, geom) VALUES "
        "(%s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))"
    ).format(sql.Identifier(raw_schema, table_name))
    with conn.transaction():
        if _replaces_previous_load(source):
            conn.execute(sql.SQL("TRUNCATE {}").format(sql.Identifier(raw_schema, table_name)))
        conn.execute(
            sql.SQL(
                """
            INSERT INTO {} (
                load_id, source_key, source_url, data_url, source_version, archive_key, archive_sha256,
                metadata_archive_key, license, source_title, publisher, publisher_description,
                row_filter, row_count, loader_version
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """
            ).format(manifest),
            (
                load_id,
                source_key,
                meta.source_url,
                downloaded.data_url,
                meta.source_version,
                archive_key,
                data_hash,
                metadata_key,
                meta.license,
                meta.title,
                meta.publisher,
                meta.description,
                meta.row_filter,
                0,
                version,
            ),
        )
        count = 0
        batch: list[tuple[uuid.UUID, int, Jsonb, str | None]] = []
        with conn.cursor() as cur:
            for count, row in enumerate(rows, start=1):
                batch.append(
                    (
                        load_id,
                        count,
                        Jsonb(row.record),
                        json.dumps(row.geometry) if row.geometry is not None else None,
                    )
                )
                if len(batch) >= BATCH_SIZE:
                    cur.executemany(insert_row, batch)
                    batch.clear()
            if batch:
                cur.executemany(insert_row, batch)
        if count == 0 and _replaces_previous_load(source):
            raise ValueError(f"{source_key}: the load kept no rows, so the previous load is left in place")
        conn.execute(
            sql.SQL("UPDATE {} SET row_count = %s WHERE load_id = %s").format(manifest),
            (count, load_id),
        )
    return LoadResult(source_key=source_key, load_id=load_id, row_count=count, skipped=False)

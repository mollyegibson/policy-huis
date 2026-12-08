"""Ingestion for pinned OpenBesluitvorming council documents.

This is a small, provenance-first loader for a declared list of Amsterdam entity IDs.
It archives the raw entity JSON and the original PDF, then loads PDF pages into
`raw_ams_docs.document_pages` so the existing passage pipeline can split them.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import httpx
import psycopg
import yaml
from policyhuis_ingest.archive import Archive, sha256
from policyhuis_ingest.source_types import RawRow, pdf_pages
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field


class ObTerms(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    status: str
    confirmed_by: str | None = None
    confirmed_at: str | None = None
    reference: str | None = None
    license: str | None = None
    scope: str
    notes: list[str] = Field(default_factory=list)


class ObDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    entity_id: str
    entity_type: str
    why: str
    document_id: str
    title: str
    organization: str
    date: date
    source_url: str
    pdf_url: str


class OpenBesluitvormingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    terms_confirmation: ObTerms
    documents: list[ObDocument]


@dataclass(frozen=True)
class ObLoadResult:
    document_id: str
    load_id: uuid.UUID | None
    row_count: int
    skipped: bool


def load_openbesluitvorming_config(path: Path) -> OpenBesluitvormingConfig:
    return OpenBesluitvormingConfig.model_validate(yaml.safe_load(path.read_text()))


def _fetch_bytes(client: httpx.Client, url: str) -> bytes:
    response = client.get(url, follow_redirects=True)
    response.raise_for_status()
    return response.content


def _fetch_json(client: httpx.Client, url: str) -> dict[str, Any]:
    response = client.get(url, follow_redirects=True, headers={"accept": "application/json"})
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError(f"{url} returned non-object JSON")
    return payload


def ingest_ob_document(
    doc: ObDocument,
    config: OpenBesluitvormingConfig,
    client: httpx.Client,
    archive: Archive,
    conn: psycopg.Connection,
    raw_schema: str,
    version: str,
) -> ObLoadResult:
    """Archive one OB entity's JSON and PDF, then load PDF pages into raw_ams_docs."""
    manifest = sql.Identifier(raw_schema, "load_manifest")
    entity = _fetch_json(client, doc.source_url)
    pdf = _fetch_bytes(client, doc.pdf_url)
    data_hash = sha256(pdf)
    already = conn.execute(
        sql.SQL("SELECT 1 FROM {} WHERE source_key = %s AND archive_sha256 = %s").format(manifest),
        (doc.document_id, data_hash),
    ).fetchone()
    if already:
        return ObLoadResult(document_id=doc.document_id, load_id=None, row_count=0, skipped=True)

    prefix = f"{raw_schema}/{doc.document_id}/{doc.date.isoformat()}/{data_hash}"
    archive_key = f"{prefix}.pdf"
    metadata = {
        "source": "openbesluitvorming",
        "terms_confirmation": config.terms_confirmation.model_dump(mode="json"),
        "selection": doc.model_dump(mode="json"),
        "entity": entity,
    }
    metadata_key = f"{prefix}.metadata.json"
    archive.put(archive_key, pdf)
    archive.put(metadata_key, json.dumps(metadata, ensure_ascii=False, indent=2).encode("utf-8"))

    pages = pdf_pages(pdf)
    if not pages:
        raise ValueError(f"{doc.document_id}: PDF produced no pages")
    rows = [RawRow(record={"page": n, "text": text}, geometry=None) for n, text in enumerate(pages, 1)]
    load_id = uuid.uuid4()
    insert_row = sql.SQL("INSERT INTO {} (load_id, row_number, record, geom) VALUES (%s, %s, %s, NULL)").format(
        sql.Identifier(raw_schema, "document_pages")
    )
    row_filter = f"openbesluitvorming entity_id={doc.entity_id}"
    with conn.transaction():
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
                doc.document_id,
                doc.source_url,
                doc.pdf_url,
                doc.date,
                archive_key,
                data_hash,
                metadata_key,
                config.terms_confirmation.license,
                doc.title,
                doc.organization,
                f"OpenBesluitvorming: {doc.why}",
                row_filter,
                0,
                version,
            ),
        )
        with conn.cursor() as cur:
            for n, row in enumerate(rows, 1):
                cur.execute(insert_row, (load_id, n, Jsonb(row.record)))
        conn.execute(
            sql.SQL("UPDATE {} SET row_count = %s WHERE load_id = %s").format(manifest),
            (len(rows), load_id),
        )
    return ObLoadResult(document_id=doc.document_id, load_id=load_id, row_count=len(rows), skipped=False)

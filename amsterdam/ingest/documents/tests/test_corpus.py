import hashlib
from collections.abc import Sequence
from pathlib import Path

import psycopg
import pytest
from policyhuis_ingest.archive import LocalArchive
from policyhuis_ingest.bwb import BwbSource
from policyhuis_ingest.load import ingest
from policyhuis_ingest.source_types import PdfSource, load_sources, raw_table
from policyhuis_ingest.testing import FakeFetcher, pdf
from pydantic import ValidationError

from ams_docs_ingest.corpus import SPLITTERS, CorpusEntry, build_passages, load_corpus, load_search_config
from ams_docs_ingest.openbesluitvorming import load_openbesluitvorming_config
from ams_docs_ingest.settings import (
    CORPUS_FILE,
    CORPUS_SCHEMA,
    PROJECT_DIR,
    RAW_SCHEMA,
    SEARCH_FILE,
    SOURCES_FILE,
)
from tests.fixtures import BWB_ID, ORDINANCE_PAGES, law_responses


class FakeTranslator:
    model_id = "fake/translator@host"

    def translate(self, texts: Sequence[str]) -> list[str]:
        return [f"EN: {text}" for text in texts]


class FakeEmbedder:
    """Deterministic 2,560-dimension vectors from each text's hash, so tests need no embedding API."""

    model_id = "fake/model@host"

    def __init__(self) -> None:
        self.calls = 0

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        self.calls += 1
        return [[(b + 1) / 256 for b in hashlib.sha256(t.encode()).digest()] * 80 for t in texts]


def ordinance_source() -> PdfSource:
    return PdfSource(
        kind="pdf",
        url="https://example.org/huisvestingsverordening.pdf",
        title="Huisvestingsverordening Amsterdam 2024",
        publisher="Gemeente Amsterdam",
        version_pattern=r"^\(([A-Z][a-z]+ \d{1,2}, \d{4})\)",
        version_format="%B %d, %Y",
        format="pdf",
        raw_table="document_pages",
    )


def load_ordinance(
    url: str, archive: Path, translator: FakeTranslator | None = None, embedder: FakeEmbedder | None = None
) -> int:
    source = ordinance_source()
    fetcher = FakeFetcher({source.url: pdf(ORDINANCE_PAGES)})
    entry = CorpusEntry(document_type="law", description="Amsterdam's housing ordinance.", splitter="housing_ordinance")
    with psycopg.connect(url, autocommit=True) as conn:
        ingest("housing_ordinance", source, fetcher, LocalArchive(archive), conn, RAW_SCHEMA, "v1")
    return build_passages(
        url,
        RAW_SCHEMA,
        CORPUS_SCHEMA,
        "housing_ordinance",
        entry,
        embedder or FakeEmbedder(),
        translator or FakeTranslator(),
        load_search_config(SEARCH_FILE).subtree_chars,
    )


def law_source() -> BwbSource:
    return BwbSource(
        kind="bwb",
        bwb_id=BWB_ID,
        title="Voorbeeldwet",
        publisher="Ministerie van Volkshuisvesting",
        format="xml",
        raw_table="bwb_articles",
    )


def load_law(
    url: str, archive: Path, translator: FakeTranslator | None = None, embedder: FakeEmbedder | None = None
) -> int:
    source = law_source()
    with psycopg.connect(url, autocommit=True) as conn:
        ingest("voorbeeldwet", source, FakeFetcher(law_responses()), LocalArchive(archive), conn, RAW_SCHEMA, "v1")
    entry = CorpusEntry(document_type="law", description="A national housing act.", splitter="law")
    return build_passages(
        url,
        RAW_SCHEMA,
        CORPUS_SCHEMA,
        "voorbeeldwet",
        entry,
        embedder or FakeEmbedder(),
        translator or FakeTranslator(),
        load_search_config(SEARCH_FILE).subtree_chars,
    )


def test_a_regulation_s_articles_become_passages_with_the_state_s_version(migrated_url: str, tmp_path: Path) -> None:
    count = load_law(migrated_url, tmp_path)
    with psycopg.connect(migrated_url) as conn:
        document = conn.execute(
            "SELECT document_type, version_date::text, publisher, language FROM ams_docs.documents"
        ).fetchone()
        passages = conn.execute(
            "SELECT provision, heading, context, text_nl FROM ams_docs.passages ORDER BY ordinal"
        ).fetchall()

    assert count == 1
    assert document == ("law", "2026-01-01", "Ministerie van Volkshuisvesting", "nl")
    assert passages == [
        (
            "1",
            "Artikel 1",
            "Hoofdstuk 1 Algemene bepalingen > § 1 Begripsbepalingen",
            "In deze wet wordt verstaan onder huurder: de huurder van een woonruimte.",
        )
    ]


def test_building_passages_from_a_table_the_document_did_not_fill_fails_loudly(
    migrated_url: str, tmp_path: Path
) -> None:
    """A PDF's pages are in `document_pages`, so a corpus entry that reads `bwb_articles` names the empty table rather
    than writing a document with no passages."""
    source = ordinance_source()
    with psycopg.connect(migrated_url, autocommit=True) as conn:
        ingest(
            "housing_ordinance",
            source,
            FakeFetcher({source.url: pdf(ORDINANCE_PAGES)}),
            LocalArchive(tmp_path),
            conn,
            RAW_SCHEMA,
            "v1",
        )
    entry = CorpusEntry(document_type="law", description="A national housing act.", splitter="law")
    with pytest.raises(ValueError, match="no rows in bwb_articles"):
        build_passages(
            migrated_url,
            RAW_SCHEMA,
            CORPUS_SCHEMA,
            "housing_ordinance",
            entry,
            FakeEmbedder(),
            FakeTranslator(),
            load_search_config(SEARCH_FILE).subtree_chars,
        )


def openbesluitvorming_documents() -> set[str]:
    config = load_openbesluitvorming_config(PROJECT_DIR / "config" / "openbesluitvorming.yaml")
    return {document.document_id for document in config.documents}


def test_every_document_in_the_corpus_is_a_source() -> None:
    declared = set(load_sources(SOURCES_FILE)) | openbesluitvorming_documents()
    assert set(load_corpus(CORPUS_FILE)) <= declared


def test_every_corpus_entry_reads_the_raw_table_its_source_loads_into() -> None:
    sources = load_sources(SOURCES_FILE)
    ob_documents = openbesluitvorming_documents()
    for key, entry in load_corpus(CORPUS_FILE).items():
        expected = "document_pages" if key in ob_documents else raw_table(key, sources[key])
        assert SPLITTERS[entry.splitter].raw_table == expected, key


def test_passages_come_from_the_loaded_pages_with_the_manifest_s_version(migrated_url: str, tmp_path: Path) -> None:
    count = load_ordinance(migrated_url, tmp_path)
    with psycopg.connect(migrated_url) as conn:
        document = conn.execute(
            "SELECT document_type, version_date::text, publisher, language FROM ams_docs.documents"
        ).fetchone()
        passages = conn.execute(
            "SELECT provision, text_nl, text_en, translation_model FROM ams_docs.passages ORDER BY ordinal"
        ).fetchall()

    assert count == 2
    assert document == ("law", "2026-06-05", "Gemeente Amsterdam", "nl")
    assert passages[0][1].startswith("In deze verordening")
    assert passages[0][2] == f"EN: {passages[0][1]}"
    assert {p[3] for p in passages} == {"fake/translator@host"}


def test_rebuilding_replaces_the_document_s_passages(migrated_url: str, tmp_path: Path) -> None:
    load_ordinance(migrated_url, tmp_path)
    load_ordinance(migrated_url, tmp_path)
    with psycopg.connect(migrated_url) as conn:
        assert conn.execute("SELECT count(*) FROM ams_docs.passages").fetchone() == (2,)


def test_every_passage_has_a_summary_and_an_own_search_entry(migrated_url: str, tmp_path: Path) -> None:
    load_ordinance(migrated_url, tmp_path)
    with psycopg.connect(migrated_url) as conn:
        summaries = dict(conn.execute("SELECT provision, summary FROM ams_docs.passages").fetchall())
        entries = conn.execute(
            "SELECT provision, kind, embedding_model, vector_dims(embedding::vector) FROM ams_docs.search_entries"
        ).fetchall()

    assert summaries["1.1"] == "Artikel 1.1 Begripsbepalingen"
    assert all(summaries.values())
    assert {p for p, kind, _, _ in entries} == set(summaries)
    assert all(kind == "own" for _, kind, _, _ in entries)
    assert {embedding_model for _, _, embedding_model, _ in entries} == {"fake/model@host"}
    assert {dims for _, _, _, dims in entries} == {2560}


def test_a_failed_embedding_leaves_the_stored_document_as_it_was(migrated_url: str, tmp_path: Path) -> None:
    load_ordinance(migrated_url, tmp_path)

    class FailingEmbedder(FakeEmbedder):
        def embed(self, texts: Sequence[str]) -> list[list[float]]:
            raise ValueError("unusable vector")

    with pytest.raises(ValueError, match="unusable vector"):
        load_ordinance(migrated_url, tmp_path, embedder=FailingEmbedder())
    with psycopg.connect(migrated_url) as conn:
        assert conn.execute("SELECT count(*) FROM ams_docs.passages").fetchone() == (2,)


def test_no_connection_is_held_while_embedding(migrated_url: str, tmp_path: Path) -> None:
    open_while_embedding: list[int] = []

    class CountingEmbedder(FakeEmbedder):
        def embed(self, texts: Sequence[str]) -> list[list[float]]:
            with psycopg.connect(migrated_url) as conn:
                row = conn.execute(
                    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() "
                    "AND backend_type = 'client backend' AND pid <> pg_backend_pid()"
                ).fetchone()
            assert row is not None
            open_while_embedding.append(row[0])
            return super().embed(texts)

    load_ordinance(migrated_url, tmp_path, embedder=CountingEmbedder())
    assert open_while_embedding == [0]


def test_reader_role_can_read_passages_and_search_entries_but_not_raw_pages(migrated_url: str) -> None:
    with psycopg.connect(migrated_url) as conn:
        passages = conn.execute(
            "SELECT has_table_privilege('ams_docs_reader', 'ams_docs.passages', 'SELECT')"
        ).fetchone()
        entries = conn.execute(
            "SELECT has_table_privilege('ams_docs_reader', 'ams_docs.search_entries', 'SELECT')"
        ).fetchone()
        raw = conn.execute("SELECT has_schema_privilege('ams_docs_reader', 'raw_ams_docs', 'USAGE')").fetchone()

    assert passages == (True,)
    assert entries == (True,)
    assert raw == (False,)


def test_a_corpus_description_with_a_digit_is_rejected() -> None:
    with pytest.raises(ValidationError, match="holds no digits; found 2024"):
        CorpusEntry(document_type="law", description="The 2024 housing ordinance.", splitter="housing_ordinance")

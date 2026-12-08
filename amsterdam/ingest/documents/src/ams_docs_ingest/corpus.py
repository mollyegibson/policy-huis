import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import psycopg
import yaml
from psycopg import sql
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ams_docs_ingest import council_document, housing_ordinance, huurcommissie_beleidsboek, law, woningbouwplan
from ams_docs_ingest.passages.embed import Embedder
from ams_docs_ingest.passages.outline import Passage
from ams_docs_ingest.passages.search_entries import search_entries
from ams_docs_ingest.passages.store import Document, EmbeddedEntry, write_document
from ams_docs_ingest.passages.translate import Translator, translate_passages


def _page_passages(
    rule: Callable[[Sequence[str]], list[Passage]],
) -> Callable[[Sequence[Mapping[str, Any]], str], list[Passage]]:
    """A rule over page text, applied to the rows a PDF's pages are stored in."""

    def split(rows: Sequence[Mapping[str, Any]], _title: str) -> list[Passage]:
        return rule([str(row["text"]) for row in rows])

    return split


@dataclass(frozen=True)
class Splitter:
    """How a document is split: the raw table its rows are in, and the rule that makes passages of them.

    The rule also takes the document's title from its load manifest, which a report needs to head the pages that come
    before its first bookmark."""

    raw_table: str
    passages: Callable[[Sequence[Mapping[str, Any]], str], list[Passage]]


def _page_passages_by_page(rows: Sequence[Mapping[str, Any]], title: str) -> list[Passage]:
    return [Passage(f"p{row['page']}", None, title, title, str(row["text"]), index) for index, row in enumerate(rows)]


SPLITTERS: dict[str, Splitter] = {
    "housing_ordinance": Splitter("document_pages", _page_passages(housing_ordinance.passages)),
    "woningbouwplan": Splitter("document_pages", woningbouwplan.passages),
    "huurcommissie_beleidsboek": Splitter("document_pages", _page_passages(huurcommissie_beleidsboek.passages)),
    "council_document": Splitter("document_pages", _page_passages(council_document.passages)),
    "council_document_pages": Splitter("document_pages", _page_passages_by_page),
    "law": Splitter("bwb_articles", lambda rows, _title: law.passages(rows)),
}


class CorpusEntry(BaseModel):
    """One document's place in the corpus: its type, what it covers, and the rule that splits it into passages."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    document_type: Literal["law", "report", "reference"]
    description: str = Field(min_length=1)
    splitter: Literal[
        "housing_ordinance",
        "woningbouwplan",
        "huurcommissie_beleidsboek",
        "council_document",
        "council_document_pages",
        "law",
    ]

    @field_validator("description")
    @classmethod
    def _no_digits(cls, description: str) -> str:
        """The docs server shows the description to the model, which would repeat a figure in it without a
        citation; figures, dates and article numbers belong in the passages."""
        digits = re.findall(r"\S*\d\S*", description)
        if digits:
            raise ValueError(f"a corpus description holds no digits; found {', '.join(digits)}")
        return description


class _CorpusFile(BaseModel):
    documents: dict[str, CorpusEntry]


class SearchConfig(BaseModel):
    """How search entries are built and passages translated: the embedding API, model and host, the translation
    model, and the size limit for a provision's entry with its descendants."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    embedding_api: str
    embedding_model: str
    embedding_host: str
    subtree_chars: int
    translation_model: str | None = None


def load_search_config(path: Path) -> SearchConfig:
    return SearchConfig.model_validate(yaml.safe_load(path.read_text()))


def load_corpus(path: Path) -> dict[str, CorpusEntry]:
    """The documents declared in a `corpus.yaml` file, keyed by document ID."""
    return dict(_CorpusFile.model_validate({"documents": yaml.safe_load(path.read_text())}).documents)


def build_passages(
    database_url: str,
    raw_schema: str,
    corpus_schema: str,
    document_id: str,
    entry: CorpusEntry,
    embedder: Embedder,
    translator: Translator,
    subtree_chars: int,
) -> int:
    """Splits the latest load of a document into passages, translates them, embeds their search entries, and
    replaces the document's passages and search entries with them.

    The document's title, publisher, version and source come from its load manifest row; its rows come from the raw
    table its splitter reads, in load order. Translation and embedding happen before the write, so a failure leaves
    the stored document as it was. No connection is held while translating or embedding, which takes minutes: a
    server may close an idle connection in that time (Neon suspends an idle compute). Returns the number of passages
    written.
    """
    with psycopg.connect(database_url, autocommit=True) as conn:
        document, passages = _read_document(conn, raw_schema, document_id, entry)
    translated = translate_passages(passages, translator)
    entries = search_entries(translated, subtree_chars)
    vectors = embedder.embed([e.text for e in entries])
    embedded = [EmbeddedEntry(e, v) for e, v in zip(entries, vectors, strict=True)]
    with psycopg.connect(database_url, autocommit=True) as conn:
        write_document(conn, corpus_schema, document, translated, embedded, translator.model_id, embedder.model_id)
    return len(passages)


def _read_document(
    conn: psycopg.Connection, raw_schema: str, document_id: str, entry: CorpusEntry
) -> tuple[Document, list[Passage]]:
    manifest = conn.execute(
        sql.SQL(
            "SELECT load_id, source_title, publisher, source_version, source_url, archive_sha256 FROM {} "
            "WHERE source_key = %s ORDER BY loaded_at DESC LIMIT 1"
        ).format(sql.Identifier(raw_schema, "load_manifest")),
        (document_id,),
    ).fetchone()
    if manifest is None:
        raise ValueError(f"{document_id} has not been loaded")
    load_id, title, publisher, version, source_url, digest = manifest
    if publisher is None:
        raise ValueError(f"{document_id} has no publisher in its load manifest row")
    splitter = SPLITTERS[entry.splitter]
    rows = [
        row[0]
        for row in conn.execute(
            sql.SQL("SELECT record FROM {} WHERE load_id = %s ORDER BY row_number").format(
                sql.Identifier(raw_schema, splitter.raw_table)
            ),
            (load_id,),
        ).fetchall()
    ]
    if not rows:
        raise ValueError(f"{document_id} has no rows in {splitter.raw_table}; load it before building its passages")
    passages = splitter.passages(rows, title)
    document = Document(
        document_id=document_id,
        title=title,
        document_type=entry.document_type,
        description=entry.description,
        publisher=publisher,
        version_date=version,
        source_url=source_url,
        language="nl",
        load_id=load_id,
        archive_sha256=digest,
    )
    return document, passages

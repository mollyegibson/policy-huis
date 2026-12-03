"""Generating an area-wide law catalogue from a pinned snapshot of the national search service.

The curated corpus is declared by hand, because each document there is a judgement. A legal area is a rule: every
national regulation the repository places in that area, in force on a date, minus the kinds and subjects the area
leaves out. This module turns that rule into config without typing it: the search service's answer is archived under
`config/sru/`, and the generated `config/sources.<area>.yaml` and `config/corpus.<area>.yaml` are rebuilt from that
snapshot, never edited.

The generated files are not part of the default catalogue. A run includes an area only when it names it, so the
curated corpus stays what `ingest` and `passages` load unless someone asks for more.
"""

import hashlib
import re
import shutil
import unicodedata
import urllib.parse
import xml.etree.ElementTree as ET
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import yaml
from policyhuis_ingest.bwb import BwbSource
from policyhuis_ingest.source_types import Fetcher, Source, load_sources
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ams_docs_ingest.corpus import CorpusEntry, load_corpus
from ams_docs_ingest.settings import CORPUS_FILE, PROJECT_DIR, SOURCES_FILE

AREAS_FILE = PROJECT_DIR / "config" / "areas.yaml"
SNAPSHOT_ROOT = PROJECT_DIR / "config" / "sru"

SERVICE = "https://zoekservice.overheid.nl/sru/Search"
PAGE_SIZE = 100
"""Records requested per SRU page; the service accepts a hundred."""

ACCEPT = {"Accept": "application/xml"}
"""The service answers 406 to a wildcard Accept, though it serves XML either way."""

NS = {
    "sru": "http://docs.oasis-open.org/ns/search-ws/sruResponse",
    "d": "http://purl.org/dc/terms/",
    "o": "http://standaarden.overheid.nl/owms/terms/",
    "b": "http://standaarden.overheid.nl/bwb/terms/",
}

TYPE_DESCRIPTIONS = {
    "wet": "An Act on {}.",
    "AMvB": "An order in council on {}.",
    "ministeriele-regeling": "A ministerial regulation on {}.",
}
"""How a regulation type reads in a corpus description; a type not listed fails the build rather than being guessed."""

_NAME = re.compile(r"^[a-z][a-z0-9-]*$")


class Exclusion(BaseModel):
    """What an area leaves out: regulation types, publishing authorities, regulation identifiers and title patterns."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    types: tuple[str, ...] = ()
    authorities: tuple[str, ...] = ()
    bwb_ids: tuple[str, ...] = ()
    title_patterns: tuple[str, ...] = ()

    @field_validator("title_patterns")
    @classmethod
    def _patterns_compile(cls, patterns: tuple[str, ...]) -> tuple[str, ...]:
        for pattern in patterns:
            re.compile(pattern, re.IGNORECASE)
        return patterns


class Area(BaseModel):
    """One legal area to generate from: the repository's name for it, the date to read, and what to leave out."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    legal_area: str = Field(min_length=1)
    as_of: date
    subject: str = Field(min_length=1)
    exclude: Exclusion = Field(default_factory=Exclusion)


@dataclass(frozen=True)
class Record:
    """One regulation as the search service describes it on the area's date."""

    bwb_id: str
    title: str
    kind: str
    authority: str
    in_force_from: date | None


@dataclass(frozen=True)
class Page:
    """One SRU response: its records, the total the query matched, and where the next page starts."""

    records: list[Record]
    number_of_records: int
    next_record: int | None


class PageRef(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    start_record: int
    url: str
    sha256: str
    records: int


class Snapshot(BaseModel):
    """The archived answer an area is generated from: the query, when it was read, and each page with its hash."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    query: str
    legal_area: str
    as_of: date
    fetched_at: str
    number_of_records: int
    pages: tuple[PageRef, ...]


def load_areas(path: Path = AREAS_FILE) -> dict[str, Area]:
    """The areas declared in `areas.yaml`, keyed by the name that selects them."""
    raw = yaml.safe_load(path.read_text()) or {}
    areas = {name: Area.model_validate(value) for name, value in raw.items()}
    for name in areas:
        if not _NAME.match(name):
            raise ValueError(f"{name}: an area name is lowercase letters, digits and hyphens")
    return areas


def sources_path(name: str) -> Path:
    return PROJECT_DIR / "config" / f"sources.{name}.yaml"


def corpus_path(name: str) -> Path:
    return PROJECT_DIR / "config" / f"corpus.{name}.yaml"


def snapshot_dir(name: str, area: Area, root: Path = SNAPSHOT_ROOT) -> Path:
    return root / name / area.as_of.isoformat()


def query(area: Area) -> str:
    return f'overheidbwb.rechtsgebied="{area.legal_area}" and overheidbwb.geldigheidsdatum={area.as_of.isoformat()}'


def page_url(area: Area, start_record: int) -> str:
    params = {
        "x-connection": "BWB",
        "operation": "searchRetrieve",
        "version": "2.0",
        "maximumRecords": PAGE_SIZE,
        "startRecord": start_record,
        "query": query(area),
    }
    return f"{SERVICE}?{urllib.parse.urlencode(params)}"


def _text(record: ET.Element, path: str) -> str:
    return " ".join((record.findtext(path, namespaces=NS) or "").split())


def _date(record: ET.Element, path: str) -> date | None:
    value = _text(record, path)
    return date.fromisoformat(value) if value else None


def parse_page(data: bytes) -> Page:
    """One SRU response as its regulations, the query's total, and the next page's start."""
    root = ET.fromstring(data)
    if root.tag != f"{{{NS['sru']}}}searchRetrieveResponse":
        raise ValueError(f"expected an SRU response, found <{root.tag}>")
    total = root.findtext("sru:numberOfRecords", namespaces=NS)
    if total is None:
        raise ValueError("the SRU response has no numberOfRecords")
    next_record = root.findtext("sru:nextRecordPosition", namespaces=NS)
    records: list[Record] = []
    for element in root.findall(".//sru:record", NS):
        bwb_id = _text(element, ".//d:identifier")
        title = _text(element, ".//d:title")
        kind = _text(element, ".//d:type")
        authority = _text(element, ".//o:authority") or _text(element, ".//d:creator")
        if not (bwb_id and title and kind and authority):
            raise ValueError("the SRU response holds a record without an identifier, title, type or authority")
        records.append(
            Record(
                bwb_id=bwb_id,
                title=title,
                kind=kind,
                authority=authority,
                in_force_from=_date(element, ".//b:geldigheidsperiode_startdatum"),
            )
        )
    return Page(
        records=records,
        number_of_records=int(total),
        next_record=int(next_record) if next_record and next_record.isdigit() else None,
    )


def fetch_area(
    name: str,
    area: Area,
    fetcher: Fetcher,
    now: datetime | None = None,
    root: Path = SNAPSHOT_ROOT,
) -> Snapshot:
    """Fetch every page of an area's query, check it, and archive it as the area's snapshot.

    The whole answer is held until it is complete, so a failed fetch leaves the previous snapshot untouched.
    """
    started = (now or datetime.now(UTC)).isoformat(timespec="seconds")
    fetched: list[tuple[int, str, bytes, Page]] = []
    records: list[Record] = []
    start = 1
    total: int | None = None
    while True:
        url = page_url(area, start)
        data = fetcher.get(url, headers=ACCEPT)
        page = parse_page(data)
        if total is None:
            total = page.number_of_records
        elif page.number_of_records != total:
            raise ValueError(f"the query's total changed between pages: {total} then {page.number_of_records}")
        fetched.append((start, url, data, page))
        records.extend(page.records)
        if len(records) >= page.number_of_records:
            break
        if page.next_record is None or page.next_record <= start:
            raise ValueError(
                f"page {start} holds {len(records)} of {page.number_of_records} records and names no next page"
            )
        start = page.next_record
    if len(records) != total:
        raise ValueError(f"the snapshot holds {len(records)} records, not the query's {total}")
    if len({record.bwb_id for record in records}) != len(records):
        raise ValueError("the query returned a regulation more than once")

    directory = snapshot_dir(name, area, root)
    if directory.exists():
        shutil.rmtree(directory)
    directory.mkdir(parents=True)
    pages: list[PageRef] = []
    for start_record, url, data, page in fetched:
        (directory / f"page-{start_record:04d}.xml").write_bytes(data)
        pages.append(
            PageRef(
                start_record=start_record,
                url=url,
                sha256=hashlib.sha256(data).hexdigest(),
                records=len(page.records),
            )
        )
    snapshot = Snapshot(
        query=query(area),
        legal_area=area.legal_area,
        as_of=area.as_of,
        fetched_at=started,
        number_of_records=total,
        pages=tuple(pages),
    )
    (directory / "manifest.json").write_text(snapshot.model_dump_json(indent=2) + "\n")
    return snapshot


def read_snapshot(name: str, area: Area, root: Path = SNAPSHOT_ROOT) -> tuple[Snapshot, list[Record]]:
    """The archived snapshot, after checking each page still hashes to the manifest and the records add up."""
    directory = snapshot_dir(name, area, root)
    manifest = directory / "manifest.json"
    if not manifest.exists():
        raise ValueError(f"{name}: no snapshot at {manifest}; run `ams-docs-ingest fetch-area {name}` first")
    snapshot = Snapshot.model_validate_json(manifest.read_text())
    if snapshot.query != query(area) or snapshot.as_of != area.as_of:
        raise ValueError(f"{name}: the snapshot was read for a different query or date; fetch it again")
    records: list[Record] = []
    for page in snapshot.pages:
        path = directory / f"page-{page.start_record:04d}.xml"
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != page.sha256:
            raise ValueError(f"{path}: hashes to {digest}, not the snapshot's {page.sha256}")
        parsed = parse_page(data)
        if len(parsed.records) != page.records:
            raise ValueError(f"{path}: holds {len(parsed.records)} records, not the snapshot's {page.records}")
        records.extend(parsed.records)
    if len(records) != snapshot.number_of_records:
        raise ValueError(f"{name}: the snapshot holds {len(records)} records, not its {snapshot.number_of_records}")
    return snapshot, records


def curated_ids(sources: dict[str, Source] | None = None) -> set[str]:
    """The regulation identifiers the curated sources already load, which an area must not generate again."""
    declared = load_sources(SOURCES_FILE) if sources is None else sources
    return {source.bwb_id for source in declared.values() if isinstance(source, BwbSource)}


def document_id(title: str) -> str:
    """A stable, readable corpus key from a regulation's title: its letters and digits, joined by underscores."""
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "_", ascii_title.lower()).strip("_")
    if not slug:
        raise ValueError(f"{title!r}: the title has no letters or digits for a document ID")
    return slug


def _kept(
    record: Record,
    area: Area,
    curated: set[str],
    patterns: Sequence[re.Pattern[str]],
) -> bool:
    return not (
        record.bwb_id in curated
        or record.bwb_id in area.exclude.bwb_ids
        or record.kind in area.exclude.types
        or record.authority in area.exclude.authorities
        or any(pattern.search(record.title) for pattern in patterns)
    )


@dataclass(frozen=True)
class Entries:
    """The catalogue an area's snapshot produces, keyed by document ID."""

    sources: dict[str, Source]
    corpus: dict[str, CorpusEntry]


def entries(
    name: str,
    area: Area,
    records: Iterable[Record],
    *,
    curated: set[str],
    reserved: set[str],
) -> Entries:
    """The kept regulations as source and corpus entries, with stable keys and descriptions that hold no digits.

    `curated` holds the regulation identifiers already declared by hand; `reserved` the document IDs the curated
    catalogue uses. A generated entry may collide with neither, because two sources cannot share one document ID.
    """
    patterns = [re.compile(pattern, re.IGNORECASE) for pattern in area.exclude.title_patterns]
    kept = sorted(
        (record for record in records if _kept(record, area, curated, patterns)),
        key=lambda record: (record.title.casefold(), record.bwb_id),
    )
    sources: dict[str, Source] = {}
    corpus: dict[str, CorpusEntry] = {}
    taken: dict[str, Record] = {}
    for record in kept:
        key = document_id(record.title)
        if key in reserved:
            raise ValueError(f"{name}: {record.title} would take the curated key {key}; exclude {record.bwb_id}")
        if key in taken:
            other = taken[key]
            raise ValueError(f"{name}: {other.bwb_id} and {record.bwb_id} would share the key {key}; exclude one")
        if record.kind not in TYPE_DESCRIPTIONS:
            raise ValueError(f"{record.bwb_id}: no corpus description for the regulation type {record.kind}")
        taken[key] = record
        sources[key] = BwbSource(
            kind="bwb",
            bwb_id=record.bwb_id,
            title=record.title,
            publisher=record.authority,
            raw_table="bwb_articles",
            format="xml",
        )
        corpus[key] = CorpusEntry(
            document_type="law",
            description=TYPE_DESCRIPTIONS[record.kind].format(area.subject),
            splitter="law",
        )
    return Entries(sources=sources, corpus=corpus)


def _header(name: str, area: Area, snapshot: Snapshot, count: int, root: Path) -> str:
    digest = hashlib.sha256((snapshot_dir(name, area, root) / "manifest.json").read_bytes()).hexdigest()
    return (
        f"# Generated by `uv run ams-docs-ingest build-area {name}`; do not edit.\n"
        f"# {count} national regulations in {area.legal_area}, in force on {area.as_of.isoformat()}, after the\n"
        f"# exclusions in config/areas.yaml and the curated sources.\n"
        f"# Snapshot: config/sru/{name}/{area.as_of.isoformat()} (manifest sha256 {digest}),"
        f" fetched {snapshot.fetched_at}.\n\n"
    )


def render(
    name: str,
    area: Area,
    snapshot: Snapshot,
    records: Iterable[Record],
    root: Path = SNAPSHOT_ROOT,
) -> tuple[str, str]:
    """The two config files an area's snapshot produces, as text."""
    produced = entries(
        name,
        area,
        records,
        curated=curated_ids(),
        reserved=set(load_sources(SOURCES_FILE)) | set(load_corpus(CORPUS_FILE)),
    )
    header = _header(name, area, snapshot, len(produced.sources), root)
    options: dict[str, Any] = {"sort_keys": False, "allow_unicode": True, "width": 1000}
    sources = header + yaml.safe_dump(
        {key: source.model_dump(mode="json") for key, source in produced.sources.items()}, **options
    )
    corpus = header + yaml.safe_dump(
        {key: entry.model_dump(mode="json") for key, entry in produced.corpus.items()}, **options
    )
    return sources, corpus


def build_area(
    name: str,
    area: Area,
    root: Path = SNAPSHOT_ROOT,
    sources_file: Path | None = None,
    corpus_file: Path | None = None,
    check: bool = False,
) -> int:
    """Rebuild an area's two config files from its snapshot, or with `check`, verify they are what it produces.

    Returns the number of regulations the catalogue holds.
    """
    snapshot, records = read_snapshot(name, area, root)
    sources, corpus = render(name, area, snapshot, records, root)
    written = sources_file or sources_path(name)
    written_corpus = corpus_file or corpus_path(name)
    if check:
        for path, expected in ((written, sources), (written_corpus, corpus)):
            if not path.exists() or path.read_text() != expected:
                raise ValueError(f"{path}: differs from what the snapshot produces; regenerate with build-area {name}")
    else:
        written.write_text(sources)
        written_corpus.write_text(corpus)
    return len(yaml.safe_load(sources) or {})


def catalogue(
    area_names: Sequence[str],
    *,
    sources_file: Path = SOURCES_FILE,
    corpus_file: Path = CORPUS_FILE,
    area_sources: Callable[[str], Path] = sources_path,
    area_corpus: Callable[[str], Path] = corpus_path,
) -> tuple[dict[str, Source], dict[str, CorpusEntry]]:
    """The curated catalogue plus the named areas' generated ones, failing if any two declare the same key."""
    sources = load_sources(sources_file)
    corpus = load_corpus(corpus_file)
    for name in area_names:
        generated_sources = load_sources(area_sources(name))
        generated_corpus = load_corpus(area_corpus(name))
        if set(generated_sources) != set(generated_corpus):
            raise ValueError(f"{name}: its sources and corpus do not declare the same documents")
        overlap = set(sources) & set(generated_sources)
        if overlap:
            raise ValueError(f"{name}: the generated catalogue repeats {', '.join(sorted(overlap))}")
        sources = {**sources, **generated_sources}
        corpus = {**corpus, **generated_corpus}
    return sources, corpus

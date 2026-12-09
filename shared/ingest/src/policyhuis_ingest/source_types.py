import csv
import gzip
import io
import json
import logging
import re
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Annotated, Any, Literal, Protocol
from urllib.parse import quote

import pdfplumber
import yaml
from pdfplumber.utils import cluster_objects
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from pypdf import PdfReader

from policyhuis_ingest.bwb import (
    LICENSE as BWB_LICENSE,
)
from policyhuis_ingest.bwb import (
    BwbSource,
    manifest_url,
    parse_manifest,
    parse_state,
    select_state,
    state_url,
    verify_state,
    work_url,
)


class SocrataSource(BaseModel):
    """A dataset on a Socrata open data portal, such as DataSF."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["socrata"]
    domain: Annotated[str, StringConstraints(pattern=r"^[a-z0-9.-]+\.[a-z]{2,}$")]
    dataset_id: str
    format: Literal["json", "geojson"]


class ArcGisLayerSource(BaseModel):
    """One layer of an ArcGIS FeatureServer."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["arcgis_layer"]
    layer_url: str
    format: Literal["geojson"]


class WfsSource(BaseModel):
    """A layer of an OGC Web Feature Service, read as GeoJSON.

    `endpoint` is the service URL and `type_name` the layer. The loader requests the layer in `srs_name` (WGS84 by
    default), narrowed by `filter`, a CQL filter, and pages through the matches with `count` and `startIndex` until
    the service's own match count is reached. `fields`, when given, keeps only those properties in each row's record;
    the downloaded GeoJSON is archived whole, and the selection is recorded in the load manifest's row filter.

    The layer is versioned by its name: `version_pattern` has one group capturing the version in `type_name` and
    `version_format` is the group's `strptime` format, so a new layer is a new version.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["wfs"]
    endpoint: str
    type_name: str
    title: str
    publisher: str
    license: str
    version_pattern: str
    version_format: str
    filter: str | None = None
    srs_name: str = "urn:ogc:def:crs:EPSG::4326"
    format: Literal["geojson"]
    fields: tuple[str, ...] = ()
    page_size: int = Field(default=1000, gt=0)

    @model_validator(mode="after")
    def _version_is_in_the_layer_name(self) -> WfsSource:
        if len(list(re.finditer(self.version_pattern, self.type_name))) != 1:
            raise ValueError("version_pattern must match exactly once in type_name")
        return self


class PdfSource(BaseModel):
    """A PDF document, loaded as one row per page of extracted text.

    A PDF's own metadata rarely names it, so `title` and `publisher` are declared, as printed in the document. The
    version is, by default, the date printed in it (`version_from: printed`): `version_pattern` is a regular expression
    with one group capturing that date, which must match exactly once in the text (`^` and `$` match at each line), and
    `version_format` is the group's `strptime` format. A document that prints no date declares
    `version_from: pdf_mod_date` instead: its version is the date of the `/ModDate` in its own info record, in the time
    zone written there, and a document without one fails to load. `raw_table` names the raw table its pages load into
    when several documents share one; each load's document is then its manifest row's `source_key`.

    A document that marks deletions by striking text through, as amending ordinances do, declares
    `strikethrough: marked`: each page row then also holds its `lines`, with every struck run of text flagged (see
    `pdf_marked_lines`), beside the text pypdf extracts.

    A document whose own bookmarks give its structure declares `outline: stored`: each page row then also holds its
    `sections`, the titles of the bookmarks in effect at that page, outermost first (see `pdf_sections`). A Dutch
    document that prints its version month in Dutch declares `version_locale: nl`, so `%B` matches `januari` and the
    other Dutch month names.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["pdf"]
    url: str
    title: str
    publisher: str
    version_from: Literal["printed", "pdf_mod_date"] = "printed"
    version_pattern: str | None = None
    version_format: str | None = None
    version_locale: Literal["en", "nl"] = "en"
    format: Literal["pdf"]
    raw_table: str | None = None
    strikethrough: Literal["ignored", "marked"] = "ignored"
    tables: Literal["ignored", "markdown"] = "ignored"
    outline: Literal["ignored", "stored"] = "ignored"

    @model_validator(mode="after")
    def _one_way_to_the_version(self) -> PdfSource:
        printed = self.version_pattern is not None and self.version_format is not None
        neither = self.version_pattern is None and self.version_format is None
        if self.version_from == "printed" and not printed:
            raise ValueError("a printed version needs version_pattern and version_format")
        if self.version_from == "pdf_mod_date" and not neither:
            raise ValueError("version_pattern and version_format apply only to a printed version")
        return self


class HtmlSource(BaseModel):
    """An HTML page, loaded as one row of extracted text for document splitting.

    The raw HTML is archived; the extracted text is what gets split into passages. `version_pattern` is a regular
    expression with one group capturing the version, matched in the HTML source, which must match exactly once
    (`^` and `$` match at each line); `version_format` is the group's `strptime` format. `version_locale: nl` matches
    Dutch month names in that captured text.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["html"]
    url: str
    title: str
    publisher: str
    version_pattern: str
    version_format: str
    version_locale: Literal["en", "nl"] = "en"
    format: Literal["html"]
    raw_table: str | None = None


class HalJsonApiSource(BaseModel):
    """A dataset on a HAL+JSON API, served as pages of records.

    The endpoint returns one page of records under `_embedded` and a `_links.next` until the last page. `version_field`
    names the record field that carries the source version; the version is the latest value found.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["hal_json_api"]
    url: str
    title: str
    publisher: str
    format: Literal["json"]
    version_field: str
    page_size: int = 1000


class CsvDownloadSource(BaseModel):
    """A CSV file downloaded from a URL, with its version read from the URL.

    `version_pattern` is a regular expression with one group capturing the version in the URL, and `version_format` is
    the group's `strptime` format. `latitude_field` and `longitude_field`, when both are given, build a point geometry
    for each row.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["csv_download"]
    url: str
    title: str
    publisher: str
    version_pattern: str
    version_format: str
    format: Literal["csv"]
    latitude_field: str | None = None
    longitude_field: str | None = None


class ZipCsvDownloadSource(BaseModel):
    """A ZIP file holding one CSV, downloaded from a stable URL.

    The version is the date of the CSV entry inside the ZIP, as recorded in the archive. `fields`, when given, keeps
    only those columns in each row's record; the downloaded ZIP is still archived whole, and the selection is recorded
    in the load manifest's row filter so the projection is auditable. `retention: latest` makes a load replace the rows
    of earlier loads of this source, as for a full register snapshot.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["zip_csv_download"]
    url: str
    title: str
    publisher: str
    format: Literal["zip"]
    license: str | None = None
    fields: tuple[str, ...] = ()
    retention: Literal["all", "latest"] = "all"


class EpOnlineSource(BaseModel):
    """A file from RVO's EP-Online public API for the Dutch energy label register.

    `url` is a `DownloadInfo` endpoint, such as the monthly register file with its query parameters. The API answers
    with a JSON envelope naming the current file (`bestandsnaam`, holding the version as `vYYYYMMDD`) and a tokenized
    `downloadUrl` for the ZIP of the file itself; the token is never stored. The API key is a secret: it is passed to
    `download` by the caller, from settings, and must not appear in config files. The file is one ZIP holding one CSV
    whose first lines are metadata records; the rows follow the header line that starts with `Registratiedatum;`.

    `bag_prefixes` keeps only the rows whose BAG verblijfsobject, ligplaats or standplaats ID starts with one of these
    municipality codes, which narrows the national register to the city; the downloaded file is archived whole.
    `retention: latest` makes a load
    replace the rows of earlier loads of this source: the file is the whole current register, so past months would be
    superseded snapshots in the raw table. The archived files still keep every load.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["ep_online"]
    url: str
    title: str
    publisher: str
    format: Literal["zip"]
    bag_prefixes: tuple[str, ...] = ()
    retention: Literal["all", "latest"] = "all"

    @field_validator("bag_prefixes")
    @classmethod
    def _prefixes_are_municipality_codes(cls, prefixes: tuple[str, ...]) -> tuple[str, ...]:
        for prefix in prefixes:
            if re.fullmatch(r"[0-9]{4}", prefix) is None:
                raise ValueError(f"{prefix!r}: a BAG prefix is four digits")
        return prefixes


class CbsOdataSource(BaseModel):
    """A table on CBS's StatLine OData service, the Netherlands' national statistics.

    CBS serves each table from two services: `ODataApi`, which caps a response at ten thousand cells, and
    `ODataFeed`, which has no cap; the feed is read here. `table` is the table's identifier and `entity_set` the
    part of it to read: `TypedDataSet` for its rows, or a dimension such as `WijkenEnBuurten` for the names of
    its region codes. `filter` narrows a national table to the city; it is sent with the request and kept as the
    load's data URL, so the manifest shows exactly what was filtered. `version` is the edition's reference date,
    declared: CBS gives each annual edition its own table identifier, so a new edition is a new `table` and
    `version` together.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["cbs_odata"]
    service: Annotated[str, StringConstraints(pattern=r"^https://[a-z0-9.-]+$")]
    table: Annotated[str, StringConstraints(pattern=r"^[0-9]{5}[A-Za-z]{3}$")]
    entity_set: Annotated[str, StringConstraints(pattern=r"^[A-Za-z]+$")] = "TypedDataSet"
    filter: str
    title: str
    publisher: str
    version: date
    format: Literal["json"]


type Source = (
    SocrataSource
    | ArcGisLayerSource
    | WfsSource
    | PdfSource
    | HtmlSource
    | HalJsonApiSource
    | CsvDownloadSource
    | ZipCsvDownloadSource
    | EpOnlineSource
    | CbsOdataSource
    | BwbSource
)


class _SourcesFile(BaseModel):
    sources: dict[
        str,
        SocrataSource
        | ArcGisLayerSource
        | WfsSource
        | PdfSource
        | HtmlSource
        | HalJsonApiSource
        | CsvDownloadSource
        | ZipCsvDownloadSource
        | EpOnlineSource
        | CbsOdataSource
        | BwbSource,
    ]


def load_sources(path: Path) -> dict[str, Source]:
    """The sources declared in a `sources.yaml` file, keyed by source key."""
    raw = yaml.safe_load(path.read_text())
    return dict(_SourcesFile.model_validate({"sources": raw}).sources)


class Fetcher(Protocol):
    def get(self, url: str, headers: dict[str, str] | None = None) -> bytes: ...


@dataclass(frozen=True)
class SourceMetadata:
    """What the publisher says about one version of a source, read from its archived metadata."""

    title: str
    publisher: str | None
    description: str | None
    license: str | None
    source_version: date
    source_url: str
    row_filter: str | None = None


@dataclass(frozen=True)
class Download:
    data: bytes
    data_extension: str
    metadata: bytes
    data_url: str


def _utc_date(epoch_seconds: float) -> date:
    return datetime.fromtimestamp(epoch_seconds, tz=UTC).date()


def _blank_to_none(value: object) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def raw_table(source_key: str, source: Source) -> str:
    """The raw table a source loads into: its own key, unless a source names a table several documents share."""
    if isinstance(source, (PdfSource, HtmlSource, BwbSource)) and source.raw_table is not None:
        return source.raw_table
    return source_key


def row_filter(source: Source) -> str | None:
    """The rule that narrows or projects a source at load, as the load manifest records it."""
    if isinstance(source, CbsOdataSource):
        return source.filter
    if isinstance(source, EpOnlineSource) and source.bag_prefixes:
        return f"a BAG object ID starts with one of {', '.join(source.bag_prefixes)}"
    if isinstance(source, WfsSource):
        rules = []
        if source.filter is not None:
            rules.append(f"CQL filter: {source.filter}")
        if source.fields:
            rules.append(f"columns: {', '.join(source.fields)}")
        return "; ".join(rules) or None
    if isinstance(source, ZipCsvDownloadSource) and source.fields:
        return f"columns: {', '.join(source.fields)}"
    return None


def pdf_pages(data: bytes) -> list[str]:
    """The text of each page of a PDF, in page order, as extracted by pypdf."""
    pypdf_logger = logging.getLogger("pypdf")
    level = pypdf_logger.level
    pypdf_logger.setLevel(logging.ERROR)
    try:
        return [page.extract_text() for page in PdfReader(io.BytesIO(data)).pages]
    finally:
        pypdf_logger.setLevel(level)


def _sections_by_page(entries: list[tuple[int, str, int]], page_count: int) -> list[list[str]]:
    """Each page's bookmark path from `entries` (level, title, 1-based page), outermost first.

    The bookmarks are in document order. A page takes the path of the last bookmark at or before it, so a section
    that starts on a page labels that page; pages before the first bookmark have no path."""
    pages: list[list[str]] = [[] for _ in range(page_count)]
    stack: list[tuple[int, str]] = []
    current = 1
    for level, title, page in sorted(entries, key=lambda entry: entry[2]):
        page = min(max(page, 1), page_count)
        while current < page:
            pages[current - 1] = [name for _, name in stack]
            current += 1
        while stack and stack[-1][0] >= level:
            stack.pop()
        stack.append((level, title))
        pages[page - 1] = [name for _, name in stack]
    while current <= page_count:
        pages[current - 1] = [name for _, name in stack]
        current += 1
    return pages


def pdf_sections(data: bytes) -> list[list[str]]:
    """Each page's path through the PDF's own bookmarks, outermost first, as `PdfSource.outline: stored` records."""
    reader = PdfReader(io.BytesIO(data))
    entries: list[tuple[int, str, int]] = []

    def walk(items: list[Any], level: int) -> None:
        for item in items:
            if isinstance(item, list):
                walk(item, level + 1)
            else:
                try:
                    page = reader.get_destination_page_number(item) + 1
                except KeyError, ValueError:
                    continue
                entries.append((level, str(item.title), page))

    walk(reader.outline, 0)
    return _sections_by_page(entries, len(reader.pages))


_DUTCH_MONTHS = {
    "januari": "January",
    "februari": "February",
    "maart": "March",
    "april": "April",
    "mei": "May",
    "juni": "June",
    "juli": "July",
    "augustus": "August",
    "september": "September",
    "oktober": "October",
    "november": "November",
    "december": "December",
}
_DUTCH_MONTH = re.compile(r"\b(" + "|".join(_DUTCH_MONTHS) + r")\b")


_STRIKE_BAND = (0.35, 0.75)
"""Where a drawn line must cross a character, as a share of its height from the top, to strike it: a strikethrough
crosses near the middle (0.55 in the ordinances measured), an underline near the baseline or below it (0.87 to 1.2), and
a table's border above the text."""

_MAX_RULE_HEIGHT = 1.5
_ROW_TOLERANCE = 2
_COLUMN_GAP = 18
"""Points of space between two words on one row that start a new line: wider than any gap between words of justified
text, narrower than the margin between a pleading-paper line number and its line."""


def _struck(rules: list[tuple[float, float, float]], char: dict[str, Any]) -> bool:
    """Whether one of `rules` (a drawn line's left, right and height on the page) crosses `char`, a pdfplumber
    character."""
    top, bottom = char["top"], char["bottom"]
    middle = (char["x0"] + char["x1"]) / 2
    low, high = top + _STRIKE_BAND[0] * (bottom - top), top + _STRIKE_BAND[1] * (bottom - top)
    return any(x0 <= middle <= x1 and low <= y <= high for x0, x1, y in rules)


def _spans(words: list[dict[str, Any]], rules: list[tuple[float, float, float]]) -> list[dict[str, object]]:
    """One line's text as runs that are all struck or all not; the space between two words is struck when both
    characters beside it are."""
    spans: list[dict[str, object]] = []
    previous: bool | None = None

    def add(text: str, struck: bool) -> None:
        if spans and spans[-1]["struck"] == struck:
            spans[-1]["text"] = f"{spans[-1]['text']}{text}"
        else:
            spans.append({"text": text, "struck": struck})

    for word in words:
        chars = word["chars"]
        flags = [_struck(rules, char) for char in chars]
        if previous is not None:
            add(" ", previous and flags[0])
        for char, flag in zip(chars, flags, strict=True):
            add(str(char["text"]), flag)
        previous = flags[-1]
    return spans


def pdf_marked_lines(data: bytes) -> list[list[list[dict[str, object]]]]:
    """Each page's lines of text, top to bottom, as runs of `{"text", "struck"}`.

    A character is struck when a thin drawn line (a line, or a rectangle under 1.5 points high) crosses it within
    `_STRIKE_BAND` of its height. Words are grouped into rows by their top, and a row is split into separate lines
    where words are more than `_COLUMN_GAP` points apart, so a margin line number is a line of its own.
    """
    pages: list[list[list[dict[str, object]]]] = []
    with pdfplumber.open(io.BytesIO(data)) as document:
        for page in document.pages:
            rules = [
                (min(o["x0"], o["x1"]), max(o["x0"], o["x1"]), (o["top"] + o["bottom"]) / 2)
                for o in [*page.lines, *page.rects]
                if o["bottom"] - o["top"] < _MAX_RULE_HEIGHT
            ]
            words = page.extract_words(return_chars=True, x_tolerance=1.5)
            lines: list[list[dict[str, object]]] = []
            for row in cluster_objects(words, "top", _ROW_TOLERANCE):
                row.sort(key=lambda word: word["x0"])
                current: list[dict[str, object]] = []
                for word in row:
                    if current and word["x0"] - current[-1]["x1"] > _COLUMN_GAP:
                        lines.append(_spans(current, rules))
                        current = []
                    current.append(word)
                lines.append(_spans(current, rules))
            pages.append(lines)
    return pages


def _table_markdown(table: list[list[object | None]]) -> str | None:
    """A pdfplumber table as markdown; None when it has no rows."""
    rows = [[("" if cell is None else " ".join(str(cell).split())) for cell in row] for row in table]
    rows = [row for row in rows if any(cell for cell in row)]
    if not rows:
        return None
    width = max(len(row) for row in rows)
    rows = [row + [""] * (width - len(row)) for row in rows]
    header = rows[0]
    body = rows[1:] or [[""] * width]
    lines = [
        "| " + " | ".join(header) + " |",
        "| " + " | ".join("---" for _ in header) + " |",
        *("| " + " | ".join(row) + " |" for row in body),
    ]
    return "\n".join(lines)


def pdf_tables(data: bytes) -> list[list[str]]:
    """Each page's extracted tables as markdown, in page order."""
    pages: list[list[str]] = []
    with pdfplumber.open(io.BytesIO(data)) as document:
        for page in document.pages:
            tables: list[str] = []
            for table in page.extract_tables() or []:
                markdown = _table_markdown(table)
                if markdown is not None:
                    tables.append(markdown)
            pages.append(tables)
    return pages


_HTML_BLOCKS = frozenset(
    {
        "address",
        "article",
        "aside",
        "blockquote",
        "br",
        "dd",
        "div",
        "dl",
        "dt",
        "figcaption",
        "figure",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "header",
        "li",
        "main",
        "ol",
        "p",
        "pre",
        "section",
        "table",
        "td",
        "th",
        "tr",
        "ul",
    }
)
_HTML_SKIP = frozenset({"script", "style", "noscript", "svg", "nav"})


class _HtmlText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._parts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, _attrs: list[tuple[str, str | None]]) -> None:
        if tag in _HTML_SKIP:
            self._skip += 1
            return
        if tag in _HTML_BLOCKS:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in _HTML_SKIP:
            self._skip = max(0, self._skip - 1)
            return
        if tag in _HTML_BLOCKS:
            self._parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip == 0:
            self._parts.append(data)

    def text(self) -> str:
        lines = [" ".join(line.split()) for line in "".join(self._parts).split("\n")]
        return "\n".join(line for line in lines if line)


def html_text(data: bytes) -> str:
    """The HTML's visible text, with block boundaries kept as line breaks.

    A lokaleregelgeving regulation page also carries a table of contents and an explanatory-notes section, both of
    which repeat article headings; they are removed before extraction so they do not duplicate provisions or mix
    commentary into law.
    """
    html = data.decode("utf-8", errors="replace")
    main = re.search(r"<main\b[^>]*>(.*)</main>", html, flags=re.DOTALL | re.IGNORECASE)
    body = main.group(1) if main is not None else html
    body = re.sub(
        r"<h2>Inhoudsopgave</h2>.*?(?=<section\b[^>]*\bid=\"intitule\")",
        "",
        body,
        flags=re.DOTALL | re.IGNORECASE,
    )
    body = re.sub(r'<section\b[^>]*id="nota-toelichting"[^>]*>.*', "", body, flags=re.DOTALL | re.IGNORECASE)
    parser = _HtmlText()
    parser.feed(body)
    parser.close()
    return parser.text()


def html_pages(data: bytes) -> list[str]:
    """An HTML page as one extracted-text page, the shape document splitters read."""
    return [html_text(data)]


def _printed_version(source: PdfSource | HtmlSource, pattern: str, texts: list[str]) -> str:
    matches = [m.group(1) for text in texts for m in re.finditer(pattern, text, re.MULTILINE)]
    if len(matches) != 1:
        raise ValueError(f"{source.url}: version_pattern matched {len(matches)} times, expected exactly once")
    return matches[0]


def _version_fields(source: PdfSource, reader: PdfReader, data: bytes) -> dict[str, str]:
    """What the version is read from, kept in the archived metadata: the printed date as printed, or the `/ModDate`
    date as an ISO date."""
    if source.version_from == "pdf_mod_date":
        modified = reader.metadata.modification_date if reader.metadata is not None else None
        if modified is None:
            raise ValueError(f"{source.url}: version_from is pdf_mod_date, but the PDF has no /ModDate")
        return {"pdf_mod_date": modified.date().isoformat()}
    if source.version_pattern is None:
        raise ValueError(f"{source.url}: a printed version needs version_pattern")
    return {"printed_version": _printed_version(source, source.version_pattern, pdf_pages(data))}


def download(source: Source, fetcher: Fetcher, api_key: str | None = None) -> Download:
    """Fetch a source's full data and its metadata. `api_key` carries a source's secret, from settings, for the source
    kinds that authenticate; it must never be a value from a config file."""
    match source:
        case SocrataSource(domain=domain, dataset_id=dataset_id, format=fmt):
            base = f"https://{domain}/resource/{dataset_id}"
            count = json.loads(fetcher.get(f"{base}.json?$select=count(*)%20as%20n"))[0]["n"]
            data_url = f"{base}.{fmt}?$limit={int(count) + 1}&$order=:id"
            data = fetcher.get(data_url)
            rows = len(json.loads(data)["features"]) if fmt == "geojson" else len(json.loads(data))
            if rows != int(count):
                raise ValueError(f"{dataset_id}: expected {count} rows, received {rows}")
            metadata = fetcher.get(f"https://{domain}/api/views/{dataset_id}.json")
            return Download(data=data, data_extension=fmt, metadata=metadata, data_url=data_url)
        case ArcGisLayerSource(layer_url=layer_url):
            data_url = f"{layer_url}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson"
            data = fetcher.get(data_url)
            metadata = fetcher.get(f"{layer_url}?f=json")
            return Download(data=data, data_extension="geojson", metadata=metadata, data_url=data_url)
        case WfsSource(
            endpoint=endpoint,
            type_name=type_name,
            title=title,
            publisher=publisher,
            license=license,
            version_pattern=version_pattern,
            version_format=version_format,
            filter=filter,
            srs_name=srs_name,
            page_size=page_size,
        ):
            base = (
                f"{endpoint}?service=WFS&version=2.0.0&request=GetFeature"
                f"&typeName={quote(type_name)}&outputFormat=application/json"
                f"&count={page_size}&srsName={quote(srs_name)}"
            )
            if filter is not None:
                base += f"&CQL_FILTER={quote(filter)}"
            features: list[dict[str, object]] = []
            matched: int | None = None
            previous: str | None = None
            while True:
                document = json.loads(fetcher.get(f"{base}&startIndex={len(features)}"))
                batch = document.get("features") or []
                page = json.dumps(batch)
                if batch and page == previous:
                    raise ValueError(
                        f"{type_name}: the service returned the same page again at startIndex={len(features)}"
                    )
                previous = page
                features.extend(batch)
                reported = document.get("numberMatched", document.get("totalFeatures"))
                if reported is not None:
                    matched = max(matched or 0, int(reported))
                if not batch or (matched is not None and len(features) >= matched):
                    break
            if matched is None:
                raise ValueError(f"{type_name}: the service reported no match count")
            if len(features) != matched:
                raise ValueError(f"{type_name}: expected {matched} rows, received {len(features)}")
            match = re.search(version_pattern, type_name)
            if match is None:
                raise ValueError(f"{type_name}: version_pattern matched no version")
            version = datetime.strptime(match.group(1), version_format).date().isoformat()
            metadata = json.dumps(
                {
                    "title": title,
                    "publisher": publisher,
                    "source_version": version,
                    "source_url": endpoint,
                    "license": license,
                    "type_name": type_name,
                    "filter": filter,
                    "fields": list(source.fields),
                }
            ).encode()
            return Download(
                data=json.dumps({"type": "FeatureCollection", "features": features}).encode(),
                data_extension="geojson",
                metadata=metadata,
                data_url=base,
            )
        case PdfSource(url=url):
            data = fetcher.get(url)
            reader = PdfReader(io.BytesIO(data))
            metadata = json.dumps(
                {
                    "pdf_info": {str(k): str(v) for k, v in (reader.metadata or {}).items()},
                    **_version_fields(source, reader, data),
                }
            ).encode()
            return Download(data=data, data_extension="pdf", metadata=metadata, data_url=url)
        case HtmlSource(url=url):
            data = fetcher.get(url)
            html = data.decode("utf-8", errors="replace")
            printed = _printed_version(source, source.version_pattern, [html])
            metadata = json.dumps({"printed_version": printed}).encode()
            return Download(data=data, data_extension="html", metadata=metadata, data_url=url)
        case HalJsonApiSource(
            url=url, title=title, publisher=publisher, version_field=version_field, page_size=page_size
        ):
            records: list[dict[str, object]] = []
            next_url: str | None = f"{url}?_pageSize={page_size}&page=1"
            while next_url is not None:
                document = json.loads(fetcher.get(next_url))
                embedded = document.get("_embedded") or {}
                records.extend(next(iter(embedded.values()), []))
                following = document.get("_links") or {}
                next_url = (following.get("next") or {}).get("href")
            versions = [str(record.get(version_field)) for record in records if record.get(version_field)]
            version = max(versions) if versions else date.today().isoformat()
            metadata = json.dumps(
                {"title": title, "publisher": publisher, "source_version": version, "source_url": url}
            ).encode()
            return Download(data=json.dumps(records).encode(), data_extension="json", metadata=metadata, data_url=url)
        case CsvDownloadSource(
            url=url, title=title, publisher=publisher, version_pattern=version_pattern, version_format=version_format
        ):
            downloaded = fetcher.get(url)
            data = gzip.decompress(downloaded) if url.endswith(".gz") else downloaded
            match = re.search(version_pattern, url)
            if match is None:
                raise ValueError(f"{url}: version_pattern matched no date in the URL")
            version = datetime.strptime(match.group(1), version_format).date().isoformat()
            metadata = json.dumps(
                {"title": title, "publisher": publisher, "source_version": version, "source_url": url}
            ).encode()
            return Download(data=data, data_extension="csv", metadata=metadata, data_url=url)
        case ZipCsvDownloadSource(url=url, title=title, publisher=publisher, license=license):
            data = fetcher.get(url)
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                csv_entries = [name for name in archive.namelist() if name.lower().endswith(".csv")]
                if not csv_entries:
                    raise ValueError(f"{url}: ZIP contains no CSV file")
                info = archive.getinfo(csv_entries[0])
            version = date(*info.date_time[:3]).isoformat()
            metadata = json.dumps(
                {
                    "title": title,
                    "publisher": publisher,
                    "source_version": version,
                    "source_url": url,
                    "license": license,
                    "csv_entry": info.filename,
                    "fields": list(source.fields),
                }
            ).encode()
            return Download(data=data, data_extension="zip", metadata=metadata, data_url=url)
        case EpOnlineSource(url=url, title=title, publisher=publisher):
            if api_key is None:
                raise ValueError(f"{url}: this source needs an EP-Online API key, read from settings")
            info = json.loads(fetcher.get(url, {"Authorization": api_key, "accept": "text/plain"}))
            match = re.search(r"v(\d{8})", str(info.get("bestandsnaam", "")))
            if match is None:
                raise ValueError(f"{url}: bestandsnaam {info.get('bestandsnaam')!r} holds no version date")
            version = datetime.strptime(match.group(1), "%Y%m%d").date().isoformat()
            metadata = json.dumps(
                {
                    "title": title,
                    "publisher": publisher,
                    "source_version": version,
                    "source_url": url,
                    "license": "EP-Online gebruiksvoorwaarden",
                    "bestandsnaam": info.get("bestandsnaam"),
                    "filter": row_filter(source),
                }
            ).encode()
            # The envelope's tokenized downloadUrl grants access and is never archived or recorded.
            return Download(
                data=fetcher.get(info["downloadUrl"]), data_extension="zip", metadata=metadata, data_url=url
            )
        case CbsOdataSource(
            service=service,
            table=table,
            entity_set=entity_set,
            filter=filter,
            title=title,
            publisher=publisher,
            version=version,
        ):
            data_url = f"{service}/ODataFeed/OData/{table}/{entity_set}?$filter={quote(filter)}&$format=json"
            records: list[dict[str, object]] = []
            next_url: str | None = data_url
            while next_url is not None:
                document = json.loads(fetcher.get(next_url))
                records.extend(document.get("value") or [])
                following = document.get("odata.nextLink") or document.get("@odata.nextLink")
                if following is None:
                    next_url = None
                else:
                    link = str(following)
                    next_url = link if link.startswith("http") else f"{service}{link}"
            metadata = json.dumps(
                {
                    "title": title,
                    "publisher": publisher,
                    "source_version": version.isoformat(),
                    "source_url": f"{service}/ODataApi/OData/{table}",
                    "license": "CC BY 4.0",
                    "entity_set": entity_set,
                    "filter": filter,
                }
            ).encode()
            return Download(
                data=json.dumps(records).encode(), data_extension="json", metadata=metadata, data_url=data_url
            )
        case BwbSource(bwb_id=bwb_id, expression=expression):
            metadata = fetcher.get(manifest_url(bwb_id))
            latest, states = parse_manifest(metadata)
            state = select_state(states, latest, expression)
            data_url = state_url(bwb_id, state)
            data = fetcher.get(data_url)
            verify_state(state, data)
            return Download(data=data, data_extension="xml", metadata=metadata, data_url=data_url)


def parse_metadata(source: Source, metadata: bytes) -> SourceMetadata:
    """Read title, publisher, description, license and version from a source's metadata, with the row filter its
    configuration declares."""
    return replace(_parse_metadata(source, metadata), row_filter=row_filter(source))


def _parse_metadata(source: Source, metadata: bytes) -> SourceMetadata:
    """Read title, publisher, description, license and version from a source's metadata."""
    if isinstance(source, BwbSource):
        latest, states = parse_manifest(metadata)
        state = select_state(states, latest, source.expression)
        return SourceMetadata(
            title=source.title,
            publisher=source.publisher,
            description=None,
            license=BWB_LICENSE,
            source_version=state.in_force_from,
            source_url=work_url(source.bwb_id),
        )
    doc = json.loads(metadata)
    match source:
        case SocrataSource(domain=domain, dataset_id=dataset_id):
            license_info = doc.get("license") or {}
            return SourceMetadata(
                title=doc["name"],
                publisher=_blank_to_none(doc.get("attribution")),
                description=_blank_to_none(doc.get("description")),
                license=_blank_to_none(license_info.get("name")),
                source_version=_utc_date(doc["rowsUpdatedAt"]),
                source_url=f"https://{domain}/d/{dataset_id}",
            )
        case ArcGisLayerSource(layer_url=layer_url):
            return SourceMetadata(
                title=doc["name"],
                publisher=_blank_to_none(doc.get("copyrightText")),
                description=_blank_to_none(doc.get("description")),
                license=None,
                source_version=_utc_date(doc["editingInfo"]["lastEditDate"] / 1000),
                source_url=layer_url,
            )
        case WfsSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=_blank_to_none(doc.get("license")),
                source_version=date.fromisoformat(doc["source_version"]),
                source_url=doc["source_url"],
            )
        case PdfSource(url=url, title=title, publisher=publisher):
            return SourceMetadata(
                title=title,
                publisher=publisher,
                description=None,
                license=None,
                source_version=_pdf_version(source, doc),
                source_url=url,
            )
        case HtmlSource(url=url, title=title, publisher=publisher):
            return SourceMetadata(
                title=title,
                publisher=publisher,
                description=None,
                license=None,
                source_version=_html_version(source, doc),
                source_url=url,
            )
        case HalJsonApiSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=None,
                source_version=date.fromisoformat(str(doc["source_version"])[:10]),
                source_url=doc["source_url"],
            )
        case CsvDownloadSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=None,
                source_version=date.fromisoformat(doc["source_version"]),
                source_url=doc["source_url"],
            )
        case ZipCsvDownloadSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=_blank_to_none(doc.get("license")),
                source_version=date.fromisoformat(doc["source_version"]),
                source_url=doc["source_url"],
            )
        case EpOnlineSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=_blank_to_none(doc.get("license")),
                source_version=date.fromisoformat(doc["source_version"]),
                source_url=doc["source_url"],
            )
        case CbsOdataSource():
            return SourceMetadata(
                title=doc["title"],
                publisher=doc["publisher"],
                description=None,
                license=_blank_to_none(doc.get("license")),
                source_version=date.fromisoformat(doc["source_version"]),
                source_url=doc["source_url"],
            )


def _printed_date(printed: str, version_format: str, version_locale: str) -> date:
    if version_locale == "nl":
        printed = _DUTCH_MONTH.sub(lambda match: _DUTCH_MONTHS[match.group(1)], printed)
    return datetime.strptime(printed, version_format).date()


def _pdf_version(source: PdfSource, doc: dict[str, str]) -> date:
    if source.version_from == "pdf_mod_date":
        return date.fromisoformat(doc["pdf_mod_date"])
    if source.version_format is None:
        raise ValueError(f"{source.url}: a printed version needs version_format")
    return _printed_date(doc["printed_version"], source.version_format, source.version_locale)


def _html_version(source: HtmlSource, doc: dict[str, str]) -> date:
    return _printed_date(doc["printed_version"], source.version_format, source.version_locale)


@dataclass(frozen=True)
class RawRow:
    record: dict[str, object]
    geometry: dict[str, object] | None


def iter_rows(source: Source, data: bytes) -> Iterator[RawRow]:
    """Split a source's data into rows: properties as the record, and the geometry when the format has one. A PDF
    gives one row per page, with its page number and text, and its marked lines when it declares
    `strikethrough: marked`; a regulation's state gives one row per article. Rows are yielded one at a time, so a
    large file is inserted without holding all of them in memory."""
    if isinstance(source, BwbSource):
        document = parse_state(data)
        for article in document.articles:
            yield RawRow(
                record={
                    "article": article.label,
                    "number": article.number,
                    "path": article.path,
                    "heading": article.heading,
                    "in_force": article.in_force.isoformat() if article.in_force is not None else None,
                    "ancestors": [
                        {"label": division.label, "number": division.number, "title": division.title}
                        for division in article.ancestors
                    ],
                    "lids": [{"number": lid.number, "text": lid.text} for lid in article.lids],
                    "text": article.text,
                },
                geometry=None,
            )
        return
    if source.format == "pdf":
        texts = pdf_pages(data)
        tables = pdf_tables(data) if isinstance(source, PdfSource) and source.tables == "markdown" else None
        sections = pdf_sections(data) if isinstance(source, PdfSource) and source.outline == "stored" else None
        marked = pdf_marked_lines(data) if isinstance(source, PdfSource) and source.strikethrough == "marked" else None
        for n, text in enumerate(texts, 1):
            record: dict[str, object] = {"page": n, "text": text}
            if sections is not None:
                record["sections"] = sections[n - 1]
            if tables is not None:
                page_tables = tables[n - 1]
                record["tables"] = page_tables
                if page_tables:
                    record["text"] = text + "\n\n" + "\n\n".join(page_tables)
            if marked is not None:
                record["lines"] = marked[n - 1]
            yield RawRow(record=record, geometry=None)
        return
    if source.format == "html":
        for n, text in enumerate(html_pages(data), 1):
            yield RawRow(record={"page": n, "text": text}, geometry=None)
        return
    if isinstance(source, EpOnlineSource):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            csv_name = next(name for name in archive.namelist() if name.lower().endswith(".csv"))
            with archive.open(csv_name) as raw:
                lines = csv.reader(io.TextIOWrapper(raw, encoding="utf-8"), delimiter=";")
                header = next((line for line in lines if line and line[0].strip() == "Registratiedatum"), None)
                if header is None:
                    raise ValueError(f"{csv_name}: no Registratiedatum header row")
                for line in lines:
                    record = dict(zip(header, line, strict=False))
                    object_ids = (
                        record.get("BAGVerblijfsobjectID") or "",
                        record.get("BAGLigplaatsID") or "",
                        record.get("BAGStandplaatsID") or "",
                    )
                    if source.bag_prefixes and not any(
                        object_id.startswith(source.bag_prefixes) for object_id in object_ids
                    ):
                        continue
                    yield RawRow(record=record, geometry=None)
        return
    if isinstance(source, ZipCsvDownloadSource):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            csv_name = next(name for name in archive.namelist() if name.lower().endswith(".csv"))
            with archive.open(csv_name) as raw:
                for row in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8")):
                    record = {key: row.get(key, "") for key in source.fields} if source.fields else dict(row)
                    yield RawRow(record=record, geometry=None)
        return
    if isinstance(source, CsvDownloadSource):
        for row in csv.DictReader(io.StringIO(data.decode("utf-8"))):
            geometry = None
            if source.latitude_field is not None and source.longitude_field is not None:
                latitude = row.get(source.latitude_field)
                longitude = row.get(source.longitude_field)
                if latitude and longitude:
                    geometry = {"type": "Point", "coordinates": [float(longitude), float(latitude)]}
            yield RawRow(record=dict(row), geometry=geometry)
        return
    doc = json.loads(data)
    if isinstance(source, HalJsonApiSource):
        for row in doc:
            yield RawRow(
                record={key: value for key, value in row.items() if key != "_links"}, geometry=row.get("geometrie")
            )
        return
    if source.format == "geojson":
        for feature in doc["features"]:
            properties = feature["properties"]
            record = (
                {field: properties.get(field) for field in source.fields}
                if isinstance(source, WfsSource) and source.fields
                else properties
            )
            yield RawRow(record=record, geometry=feature["geometry"])
        return
    for row in doc:
        yield RawRow(record=row, geometry=None)


def parse_rows(source: Source, data: bytes) -> list[RawRow]:
    """A source's rows as a list; `iter_rows` streams the same rows."""
    return list(iter_rows(source, data))

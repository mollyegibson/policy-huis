"""Passages from a report, one per page under the section the document's own bookmarks name."""

import re
from collections.abc import Mapping, Sequence

from ams_docs_ingest.passages.outline import Passage

_NUMBER = re.compile(r"^(\d+(?:\.\d+)*)\s")
_CONTROL = re.compile(r"[\x00-\x1f]+")


def _clean(title: str) -> str:
    """A bookmark title with its control characters, such as the tab after a section number, collapsed to spaces."""
    return " ".join(_CONTROL.sub(" ", title).split())


def _key(heading: str) -> str:
    """The heading's section number, or a slug of it when it has none."""
    match = _NUMBER.match(heading)
    if match is not None:
        return match.group(1)
    return re.sub(r"[^a-z0-9]+", "-", heading.lower()).strip("-") or "document"


def passages(rows: Sequence[Mapping[str, object]]) -> list[Passage]:
    """One passage per page, with the page's outline path as its context.

    The loader stores each page's `sections` from the PDF's own bookmarks (`PdfSource.outline: stored`). A page before
    the first bookmark is headed by the document's title, its first page's first line. The provision is the deepest
    section's number followed by `.p<page>`, so the docs server cites the page as `<context>, p. <page>`.
    """
    result: list[Passage] = []
    title = next(
        (line.strip() for line in str(rows[0]["text"]).split("\n") if line.strip()),
        "Document",
    )
    for row in rows:
        page = int(row["page"])
        stored = row.get("sections")
        sections = [_clean(str(section)) for section in stored] if isinstance(stored, list) else []
        heading = sections[-1] if sections else title
        context = " > ".join(sections) if sections else heading
        result.append(Passage(f"{_key(heading)}.p{page}", None, heading, context, str(row["text"]), len(result)))
    return result

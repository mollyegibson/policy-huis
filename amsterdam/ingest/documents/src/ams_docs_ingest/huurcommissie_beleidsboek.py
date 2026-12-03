"""Passages from a Huurcommissie beleidsboek, split by its numbered headings."""

from __future__ import annotations

import re
from collections.abc import Sequence

from ams_docs_ingest.passages.outline import Passage

_HEADING = re.compile(
    r"^(?P<number>Hoofdstuk\s+\d+|Bijlage\s+\d+|\d+\.\d+(?:\.\d+)*)\s*(?:[" + "\u2013" + r"-]\s*)?(?P<title>.*)$"
)
_DOT_LEADER = re.compile(r"[._]{3,}")
_NUMBER_ROW = re.compile(r"^\d+(?:[.,]\d+)?(?:\s+\d+(?:[.,]\d+)?)+\s*$")


def _is_heading(line: str) -> re.Match[str] | None:
    if _DOT_LEADER.search(line) or _NUMBER_ROW.match(line):
        return None
    match = _HEADING.match(line)
    if match is None:
        return None
    title = match.group("title").strip()
    if not title or not re.match(r"[A-ZÀ-Ý]", title):
        return None
    return match


def _provision(number: str) -> str:
    lower = number.lower()
    if lower.startswith("hoofdstuk"):
        return "hoofdstuk-" + lower.split()[-1]
    if lower.startswith("bijlage"):
        return "bijlage-" + lower.split()[-1]
    return number


def _body_start(lines: list[str]) -> int:
    for i, line in enumerate(lines):
        if not re.match(r"^Hoofdstuk\s+1\b", line) or "Basisinformatie" not in line:
            continue
        window = lines[i + 1 : i + 8]
        if any(_DOT_LEADER.search(item) for item in window):
            continue
        return i
    return 0


def passages(pages: Sequence[str]) -> list[Passage]:
    """One passage per heading, skipping table-of-contents and table rows."""
    lines = [line.strip() for page in pages for line in page.split("\n")]
    body = lines[_body_start(lines) :]
    starts = [i for i, line in enumerate(body) if _is_heading(line)]
    if not starts:
        raise ValueError("no headings found")
    result: list[Passage] = []
    seen: dict[str, int] = {}
    for n, start in enumerate(starts):
        end = starts[n + 1] if n + 1 < len(starts) else len(body)
        match = _is_heading(body[start])
        if match is None:
            continue
        number = match.group("number").strip()
        title = match.group("title").strip()
        heading = f"{number} {title}".strip()
        provision = _provision(number)
        seen[provision] = seen.get(provision, 0) + 1
        if seen[provision] > 1:
            provision = f"{provision}-{seen[provision]}"
        result.append(
            Passage(
                provision=provision,
                parent_provision=None,
                heading=heading,
                context=heading,
                text="\n".join(body[start + 1 : end]).strip(),
                ordinal=len(result),
            )
        )
    return result

"""Passages from a Dutch national regulation, one per article."""

from collections.abc import Mapping, Sequence
from typing import Any

from ams_docs_ingest.passages.outline import Passage


def passages(articles: Sequence[Mapping[str, Any]]) -> list[Passage]:
    """One passage per article, cited as the regulation numbers it, with its divisions as context.

    A regulation arranged in books numbers an article within its book, so article 248 of book 7 of the Civil Code is
    `7:248`; elsewhere an article's number is its own. The context is the named divisions the article sits in, whose
    titles the article's own heading does not carry. Fails when the state holds no articles, so a state the loader
    read wrongly cannot pass silently as an empty law.
    """
    if not articles:
        raise ValueError("the state holds no articles")
    result: list[Passage] = []
    for ordinal, article in enumerate(articles):
        provision = _provision(article)
        heading = f"Artikel {provision}"
        context = " > ".join(division for division in map(_division, article.get("ancestors") or []) if division)
        result.append(
            Passage(
                provision=provision,
                parent_provision=None,
                heading=heading,
                context=context or heading,
                text=str(article["text"]),
                ordinal=ordinal,
            )
        )
    if len({passage.provision for passage in result}) != len(result):
        raise ValueError("the state numbers two articles alike")
    return result


def _provision(article: Mapping[str, Any]) -> str:
    """The article's number, prefixed by its book's number when it sits in a book."""
    number = str(article["number"]).strip()
    ancestors = article.get("ancestors") or []
    first = ancestors[0] if ancestors else {}
    if str(first.get("label") or "").strip() == "Boek" and str(first.get("number") or "").strip():
        return f"{str(first['number']).strip()}:{number}"
    return number


def _division(ancestor: Mapping[str, Any]) -> str:
    """A division as it is printed, such as "Hoofdstuk 1 Algemene bepalingen"."""
    label = str(ancestor.get("label") or "").strip()
    number = str(ancestor.get("number") or "").strip()
    title = str(ancestor.get("title") or "").strip()
    return " ".join(part for part in (label, number, title) if part)

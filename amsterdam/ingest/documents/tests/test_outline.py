import pytest

from ams_docs_ingest import huurcommissie_beleidsboek, woningbouwplan
from ams_docs_ingest.passages.outline import split_articles, split_headings
from tests.fixtures import ORDINANCE_PAGES, REPORT_PAGES


def pages(lines: list[list[str]]) -> list[str]:
    return ["\n".join(page) for page in lines]


def test_articles_start_at_their_headings_and_run_to_the_next() -> None:
    passages = split_articles(pages(ORDINANCE_PAGES))
    assert [(p.provision, p.heading) for p in passages] == [
        ("1.1", "Artikel 1.1 Begripsbepalingen"),
        ("1.2", "Artikel 1.2 Toepassingsgebied"),
    ]
    assert passages[0].text.startswith("In deze verordening")
    assert passages[0].context == "Artikel 1.1 Begripsbepalingen"
    assert [p.ordinal for p in passages] == [0, 1]


def test_a_document_with_no_article_heading_fails() -> None:
    with pytest.raises(ValueError, match="no article headings found"):
        split_articles(["Geen artikelen hier."])


def test_headings_split_a_report() -> None:
    passages = split_headings(pages(REPORT_PAGES))
    assert [(p.provision, p.heading) for p in passages] == [("1", "1. Inleiding"), ("2", "2. Doelen")]
    assert passages[0].text == "Dit plan beschrijft de woningbouw in Amsterdam."


def test_a_report_with_no_heading_fails() -> None:
    with pytest.raises(ValueError, match="no headings found"):
        split_headings(["Alleen lopende tekst."])


def test_report_pages_take_their_section_from_the_outline() -> None:
    rows = [
        {"page": 1, "text": "Jaarrapportage\ncover", "sections": []},
        {"page": 2, "text": "Voorwoord", "sections": ["Voorwoord"]},
        {"page": 3, "text": "Tekst", "sections": ["1\tNieuwbouw", "1.1\tMarkt"]},
        {"page": 4, "text": "Meer tekst", "sections": ["1\t\x07Nieuwbouw", "1.1\tMarkt"]},
    ]
    passages = woningbouwplan.passages(rows, "Woningbouwplan 2022-2028 - Jaarrapportage 2025")
    assert [(p.provision, p.heading, p.context) for p in passages] == [
        (
            "woningbouwplan-2022-2028-jaarrapportage-2025.p1",
            "Woningbouwplan 2022-2028 - Jaarrapportage 2025",
            "Woningbouwplan 2022-2028 - Jaarrapportage 2025",
        ),
        ("voorwoord.p2", "Voorwoord", "Voorwoord"),
        ("1.1.p3", "1.1 Markt", "1 Nieuwbouw > 1.1 Markt"),
        ("1.1.p4", "1.1 Markt", "1 Nieuwbouw > 1.1 Markt"),
    ]
    assert [p.ordinal for p in passages] == [0, 1, 2, 3]


def test_huurcommissie_beleidsboek_skips_toc_and_table_rows() -> None:
    pages = [
        (
            "Inhoudsopgave\n"
            "Hoofdstuk 1 \u2013 Basisinformatie woningwaardering ............ 3\n"
            "1.1 Het woningwaarderingsstelsel .............................................. 4\n"
        ),
        (
            "Hoofdstuk 1 \u2013 Basisinformatie woningwaardering\n"
            "van een zelfstandige woonruimte\n"
            "Dit beleidsboek gaat over de waardering.\n"
            "1.1 Het woningwaarderingsstelsel\n"
            "De waardering gebeurt volgens het stelsel.\n"
            "1 juli 2026 > \u20ac 1.228,07\n"
            "144 t/m 186 punten.\n"
            "1.2 De vaststelling van de maximale huurprijs\n"
            "De maximale huurprijs wordt vastgesteld.\n"
            "Bijlage 1 \u2013 Gemeenten in COROP-gebieden\n"
            "Aalsmeer Waterland\n"
        ),
    ]
    passages = huurcommissie_beleidsboek.passages(pages)
    assert [(p.provision, p.heading) for p in passages] == [
        ("hoofdstuk-1", "Hoofdstuk 1 Basisinformatie woningwaardering"),
        ("1.1", "1.1 Het woningwaarderingsstelsel"),
        ("1.2", "1.2 De vaststelling van de maximale huurprijs"),
        ("bijlage-1", "Bijlage 1 Gemeenten in COROP-gebieden"),
    ]
    assert passages[0].text.startswith("van een zelfstandige woonruimte")
    assert passages[1].text == (
        "De waardering gebeurt volgens het stelsel.\n1 juli 2026 > \u20ac 1.228,07\n144 t/m 186 punten."
    )


def test_huurcommissie_beleidsboek_disambiguates_duplicate_provisions() -> None:
    pages = [
        (
            "Hoofdstuk 1 \u2013 Basisinformatie woningwaardering\nIntro\n"
            "3.1.2.4 Oordeel huurprijs redelijk of huurprijs niet redelijk\nTekst A\n"
            "3.1.2.4 Oordeel ernstige onderhoudsgebreken in de woonruimte\nTekst B\n"
        ),
    ]
    passages = huurcommissie_beleidsboek.passages(pages)
    assert [p.provision for p in passages] == ["hoofdstuk-1", "3.1.2.4", "3.1.2.4-2"]

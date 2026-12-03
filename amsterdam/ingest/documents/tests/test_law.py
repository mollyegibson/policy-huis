import pytest

from ams_docs_ingest.law import passages


def article(number: str, text: str = "De huurder betaalt de huur.", ancestors: list[dict[str, str]] | None = None):
    return {"number": number, "text": text, "ancestors": ancestors or []}


def test_an_article_is_cited_by_its_number_with_its_divisions_as_context() -> None:
    (passage,) = passages(
        [
            article(
                "1",
                ancestors=[
                    {"label": "Hoofdstuk", "number": "1", "title": "Algemene bepalingen"},
                    {"label": "§", "number": "1", "title": "Begripsbepalingen"},
                ],
            )
        ]
    )

    assert passage.provision == "1"
    assert passage.heading == "Artikel 1"
    assert passage.context == "Hoofdstuk 1 Algemene bepalingen > § 1 Begripsbepalingen"
    assert passage.parent_provision is None
    assert passage.ordinal == 0
    assert passage.text == "De huurder betaalt de huur."


def test_an_article_of_a_book_is_cited_with_its_book() -> None:
    (passage,) = passages(
        [
            article(
                "248",
                ancestors=[
                    {"label": "Boek", "number": "7", "title": "Bijzondere overeenkomsten"},
                    {"label": "Titel", "number": "4", "title": "Huur"},
                ],
            )
        ]
    )

    assert passage.provision == "7:248"
    assert passage.heading == "Artikel 7:248"


def test_a_division_without_a_title_reads_as_its_label_and_number() -> None:
    (passage,) = passages([article("2", ancestors=[{"label": "Hoofdstuk", "number": "2", "title": ""}])])

    assert passage.context == "Hoofdstuk 2"


def test_an_article_without_divisions_is_its_own_context() -> None:
    (passage,) = passages([article("3")])

    assert passage.context == "Artikel 3"


def test_articles_keep_the_document_s_order() -> None:
    result = passages([article("1"), article("2")])

    assert [p.provision for p in result] == ["1", "2"]
    assert [p.ordinal for p in result] == [0, 1]


def test_a_state_without_articles_is_refused_rather_than_split_into_nothing() -> None:
    with pytest.raises(ValueError, match="holds no articles"):
        passages([])


def test_a_state_that_numbers_two_articles_alike_is_refused() -> None:
    with pytest.raises(ValueError, match="numbers two articles alike"):
        passages([article("1"), article("1")])

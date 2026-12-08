import hashlib
from datetime import date
from pathlib import Path

import pytest
from pydantic import ValidationError

from policyhuis_ingest.bwb import BwbSource, parse_manifest, parse_state
from policyhuis_ingest.source_types import download, load_sources, parse_metadata, parse_rows, raw_table
from policyhuis_ingest.testing import FakeFetcher

BWB_ID = "BWBR0000001"
SERVICE = "https://repository.officiele-overheidspublicaties.nl"
OLD = ("2024-01-01_0", "2024-01-01", "2025-12-31")
NEW = ("2026-01-01_0", "2026-01-01", "9999-12-31")


def state_xml(in_force: str, provision: str) -> bytes:
    """A state with one article in two lids, one deleted article, and an older copy of the article in the file's
    amendment history, which is not part of the state."""
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<toestand bwb-id="{BWB_ID}" inwerkingtreding="{in_force}">
  <bwb-wijzigingen>
    <artikel label="Artikel 1" status="goed"><al>Tekst uit de wijzigingsgeschiedenis</al></artikel>
  </bwb-wijzigingen>
  <wetgeving soort="wet">
    <intitule>Wet van een datum, houdende regels over wonen (Voorbeeldwet)</intitule>
    <hoofdstuk label="Hoofdstuk 1">
      <kop><label>Hoofdstuk</label><nr status="officieel">1</nr><titel>Algemene bepalingen</titel></kop>
      <paragraaf label="§ 1">
        <kop><label>§</label><nr status="officieel">1</nr><titel>Begripsbepalingen</titel></kop>
        <artikel label="Artikel 1" bwb-ng-variabel-deel="/Hoofdstuk1/Paragraaf1/Artikel1" inwerking="{in_force}">
          <kop><label>Artikel</label><nr status="officieel">1</nr></kop>
          <lid><lidnr status="officieel">1</lidnr><al>{provision}</al></lid>
          <lid><lidnr status="officieel">2</lidnr><al>In deze wet wordt verstaan onder:</al>
            <lijst level="single"><li><al>huurder</al></li></lijst>
          </lid>
        </artikel>
      </paragraaf>
    </hoofdstuk>
    <artikel label="Artikel 2" bwb-ng-variabel-deel="/Hoofdstuk1/Artikel2" status="vervallen" />
  </wetgeving>
</toestand>""".encode()


OLD_DATA = state_xml("2024-01-01", "De huurder betaalt de huur.")
NEW_DATA = state_xml("2026-01-01", "De huurder en de verhuurder tekenen een huurcontract.")
STATES = [(NEW[0], NEW[1], NEW[2], NEW_DATA), (OLD[0], OLD[1], OLD[2], OLD_DATA)]


def manifest_xml(states: list[tuple[str, str, str, bytes]]) -> bytes:
    """A regulation's manifest: each state with its dates, its size and the SHA-512 of its own bytes."""
    expressions = "".join(
        f'<expression label="{label}"><metadata>'
        f"<datum_inwerkingtreding>{start}</datum_inwerkingtreding><einddatum>{end}</einddatum>"
        f'</metadata><manifestation label="xml"><metadata><size>{len(data)}</size>'
        f"<hashcode>{hashlib.sha512(data).hexdigest()}</hashcode></metadata>"
        f'<item label="{BWB_ID}_{label}.xml" _deleted="false" /></manifestation></expression>'
        for label, start, end, data in states
    )
    latest = states[0][0]
    return (
        f'<?xml version="1.0" encoding="utf-8"?><work label="{BWB_ID}" '
        f'_latestItem="{latest}/xml/{BWB_ID}_{latest}.xml">'
        f"<metadata><wti_locatie>{BWB_ID}.WTI</wti_locatie></metadata>{expressions}</work>"
    ).encode()


MANIFEST = manifest_xml(STATES)
MANIFEST_URL = f"{SERVICE}/bwb/{BWB_ID}/manifest.xml"


def state_url(label: str) -> str:
    return f"{SERVICE}/bwb/{BWB_ID}/{label}/xml/{BWB_ID}_{label}.xml"


SOURCE = BwbSource(
    kind="bwb",
    bwb_id=BWB_ID,
    title="Voorbeeldwet",
    publisher="Ministerie van Volkshuisvesting",
    format="xml",
)


def fetcher_for(data: bytes, label: str = NEW[0]) -> FakeFetcher:
    return FakeFetcher({MANIFEST_URL: MANIFEST, state_url(label): data})


def test_the_latest_state_is_the_one_in_force_and_its_hash_is_verified() -> None:
    fetcher = fetcher_for(NEW_DATA)
    downloaded = download(SOURCE, fetcher)

    assert downloaded.data == NEW_DATA
    assert downloaded.data_extension == "xml"
    assert downloaded.data_url == state_url(NEW[0])
    assert fetcher.requested == [MANIFEST_URL, state_url(NEW[0])]


def test_metadata_is_the_state_s_date_with_the_declared_title_and_the_publisher_s_licence() -> None:
    meta = parse_metadata(SOURCE, download(SOURCE, fetcher_for(NEW_DATA)).metadata)

    assert meta.source_version == date(2026, 1, 1)
    assert (meta.title, meta.publisher, meta.license) == ("Voorbeeldwet", "Ministerie van Volkshuisvesting", "CC-0")
    assert meta.source_url == f"{SERVICE}/bwb/{BWB_ID}"


def test_a_named_expression_loads_that_state() -> None:
    source = SOURCE.model_copy(update={"expression": OLD[0]})
    downloaded = download(source, fetcher_for(OLD_DATA, OLD[0]))

    assert downloaded.data == OLD_DATA
    assert parse_metadata(source, downloaded.metadata).source_version == date(2024, 1, 1)


def test_a_state_whose_hash_does_not_match_the_manifest_is_refused() -> None:
    same_size = NEW_DATA.replace(b"huurcontract", b"huurcontrakt")
    assert len(same_size) == len(NEW_DATA)
    with pytest.raises(ValueError, match="hashes to"):
        download(SOURCE, fetcher_for(same_size))


def test_a_state_whose_size_does_not_match_the_manifest_is_refused() -> None:
    with pytest.raises(ValueError, match="bytes, not the manifest's"):
        download(SOURCE, fetcher_for(NEW_DATA + b"\n"))


def test_a_state_the_regulation_does_not_have_names_the_states_it_does() -> None:
    source = SOURCE.model_copy(update={"expression": "2020-01-01_0"})
    with pytest.raises(ValueError, match=f"no state 2020-01-01_0; it holds {NEW[0]}, {OLD[0]}"):
        download(source, fetcher_for(NEW_DATA))


def test_the_manifest_gives_each_state_its_dates_and_its_hash() -> None:
    latest, states = parse_manifest(MANIFEST)

    assert latest == NEW[0]
    assert [(s.label, s.in_force_from, s.in_force_to) for s in states] == [
        (NEW[0], date(2026, 1, 1), date.max),
        (OLD[0], date(2024, 1, 1), date(2025, 12, 31)),
    ]
    assert [s.sha512 for s in states] == [
        hashlib.sha512(NEW_DATA).hexdigest(),
        hashlib.sha512(OLD_DATA).hexdigest(),
    ]
    assert [s.size for s in states] == [len(NEW_DATA), len(OLD_DATA)]


def test_a_manifest_that_is_not_a_regulation_is_refused() -> None:
    with pytest.raises(ValueError, match="expected a regulation's manifest, found <toestand>"):
        parse_manifest(NEW_DATA)


def test_the_state_is_read_as_its_regulation_version_and_intitule() -> None:
    document = parse_state(NEW_DATA)

    assert document.bwb_id == BWB_ID
    assert document.in_force_from == date(2026, 1, 1)
    assert document.intitule == "Wet van een datum, houdende regels over wonen (Voorbeeldwet)"


def test_rows_are_the_state_s_articles_with_their_lids_and_paths() -> None:
    rows = parse_rows(SOURCE, NEW_DATA)

    assert [row.record["article"] for row in rows] == ["Artikel 1"]
    article = rows[0].record
    assert article["number"] == "1"
    assert article["path"] == "/Hoofdstuk1/Paragraaf1/Artikel1"
    assert article["heading"] == "Artikel 1"
    assert article["in_force"] == "2026-01-01"
    assert article["ancestors"] == [
        {"label": "Hoofdstuk", "number": "1", "title": "Algemene bepalingen"},
        {"label": "§", "number": "1", "title": "Begripsbepalingen"},
    ]
    assert article["lids"] == [
        {"number": "1", "text": "De huurder en de verhuurder tekenen een huurcontract."},
        {"number": "2", "text": "In deze wet wordt verstaan onder:\nhuurder"},
    ]
    assert "wijzigingsgeschiedenis" not in article["text"]
    assert article["text"].startswith("De huurder en de verhuurder")


def test_a_state_without_articles_is_refused_rather_than_loaded_empty() -> None:
    empty = b'<toestand bwb-id="BWBR0000001" inwerkingtreding="2026-01-01"><wetgeving /></toestand>'
    with pytest.raises(ValueError, match="holds no articles"):
        parse_rows(SOURCE, empty)


def test_a_single_article_regulation_is_read_as_article_one() -> None:
    data = f"""<?xml version="1.0" encoding="UTF-8"?>
<toestand bwb-id="{BWB_ID}" inwerkingtreding="2026-01-01">
  <wetgeving soort="ministeriele-regeling">
    <intitule>Besluit van een datum (Voorbeeldbesluit)</intitule>
    <regeling>
      <enig-artikel bwb-ng-variabel-deel="/Enig-artikel" inwerking="2026-01-01">
        <al>De huurprijs wordt vastgesteld op de huurprijs van het vorige jaar.</al>
      </enig-artikel>
    </regeling>
  </wetgeving>
</toestand>""".encode()

    (row,) = parse_rows(SOURCE, data)

    assert row.record["article"] == "Artikel 1"
    assert row.record["number"] == "1"
    assert row.record["heading"] == "Artikel 1"
    assert row.record["path"] == "/Enig-artikel"
    assert row.record["ancestors"] == []
    assert row.record["lids"] == []
    assert row.record["text"] == "De huurprijs wordt vastgesteld op de huurprijs van het vorige jaar."


def test_a_regulation_loads_into_its_own_table_unless_it_names_a_shared_one() -> None:
    assert raw_table("woningwet", SOURCE) == "woningwet"
    assert raw_table("woningwet", SOURCE.model_copy(update={"raw_table": "bwb_articles"})) == "bwb_articles"


def test_a_bwb_id_must_be_a_regulation_identifier(tmp_path) -> None:
    path = tmp_path / "sources.yaml"
    path.write_text(
        "huisvestingswet:\n  kind: bwb\n  bwb_id: huisvestingswet\n  title: Huisvestingswet\n"
        "  publisher: Ministerie van Volkshuisvesting\n  format: xml\n"
    )
    with pytest.raises(ValidationError):
        load_sources(path)


def test_a_source_declares_the_state_it_loads_or_the_one_in_force(tmp_path: Path) -> None:
    path = tmp_path / "sources.yaml"
    path.write_text(
        "huisvestingswet:\n  kind: bwb\n  bwb_id: BWBR0035303\n  expression: 2024-07-01_0\n"
        "  title: Huisvestingswet 2014\n  publisher: Ministerie van Volkshuisvesting\n"
        "  raw_table: bwb_articles\n  format: xml\n"
    )
    (source,) = load_sources(path).values()

    assert source.expression == "2024-07-01_0"
    assert SOURCE.expression == "latest"

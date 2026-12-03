from datetime import UTC, date, datetime
from pathlib import Path

import pytest
import yaml

from ams_docs_ingest import area as area_module
from ams_docs_ingest.area import (
    Area,
    Exclusion,
    Record,
    build_area,
    catalogue,
    document_id,
    entries,
    fetch_area,
    load_areas,
    parse_page,
    read_snapshot,
    sources_path,
)

AS_OF = date(2026, 12, 2)
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
AREA = Area(legal_area="Test area", as_of=AS_OF, subject="test law")


def record(bwb_id: str, title: str, kind: str = "wet", authority: str = "Binnenlandse Zaken") -> str:
    return f"""
      <record>
        <recordData>
          <gzd xmlns="http://standaarden.overheid.nl/sru"
               xmlns:dcterms="http://purl.org/dc/terms/"
               xmlns:overheid="http://standaarden.overheid.nl/owms/terms/"
               xmlns:overheidbwb="http://standaarden.overheid.nl/bwb/terms/">
            <originalData>
              <overheidbwb:meta>
                <owmskern>
                  <dcterms:identifier>{bwb_id}</dcterms:identifier>
                  <dcterms:title>{title}</dcterms:title>
                  <dcterms:type>{kind}</dcterms:type>
                  <overheid:authority>{authority}</overheid:authority>
                </owmskern>
                <overheidbwb:geldigheidsperiode_startdatum>2024-01-01</overheidbwb:geldigheidsperiode_startdatum>
              </overheidbwb:meta>
            </originalData>
          </gzd>
        </recordData>
      </record>"""


def page(records: list[str], total: int, next_record: int | None = None) -> bytes:
    following = f"<nextRecordPosition>{next_record}</nextRecordPosition>" if next_record else ""
    return (
        '<searchRetrieveResponse xmlns="http://docs.oasis-open.org/ns/search-ws/sruResponse">'
        f"<numberOfRecords>{total}</numberOfRecords>{following}"
        f"<records>{''.join(records)}</records>"
        "</searchRetrieveResponse>"
    ).encode()


class Pages:
    """A search service that serves one canned response per start record, and remembers what it was asked."""

    def __init__(self, pages: dict[int, bytes]) -> None:
        self.pages = pages
        self.requests: list[tuple[str, dict[str, str] | None]] = []

    def get(self, url: str, headers: dict[str, str] | None = None) -> bytes:
        self.requests.append((url, headers))
        start = int(url.split("startRecord=")[1].split("&")[0])
        return self.pages[start]


def test_parse_page_reads_the_regulations_and_where_the_next_page_starts() -> None:
    parsed = parse_page(
        page(
            [record("BWBR0000001", "First Act"), record("BWBR0000002", "Second Act", kind="AMvB")],
            total=210,
            next_record=3,
        )
    )

    assert parsed.number_of_records == 210
    assert parsed.next_record == 3
    assert [r.bwb_id for r in parsed.records] == ["BWBR0000001", "BWBR0000002"]
    assert parsed.records[1].kind == "AMvB"
    assert parsed.records[0].authority == "Binnenlandse Zaken"
    assert parsed.records[0].in_force_from == date(2024, 1, 1)


def test_an_sru_answer_that_is_not_an_sru_response_is_refused() -> None:
    with pytest.raises(ValueError, match="expected an SRU response"):
        parse_page(b"<html/>")


def test_fetch_area_archives_every_page_and_its_manifest(tmp_path: Path) -> None:
    service = Pages(
        {
            1: page([record("BWBR0000001", "First Act")], total=2, next_record=2),
            2: page([record("BWBR0000002", "Second Act")], total=2),
        }
    )

    snapshot = fetch_area("test", AREA, service, now=NOW, root=tmp_path)

    directory = tmp_path / "test" / AS_OF.isoformat()
    assert sorted(p.name for p in directory.iterdir()) == ["manifest.json", "page-0001.xml", "page-0002.xml"]
    assert snapshot.number_of_records == 2
    assert snapshot.fetched_at == NOW.isoformat(timespec="seconds")
    assert [page.start_record for page in snapshot.pages] == [1, 2]
    assert all(headers == {"Accept": "application/xml"} for _, headers in service.requests)

    read, records = read_snapshot("test", AREA, tmp_path)
    assert read == snapshot
    assert [r.bwb_id for r in records] == ["BWBR0000001", "BWBR0000002"]


def test_a_page_that_does_not_add_up_to_the_query_total_is_refused(tmp_path: Path) -> None:
    service = Pages({1: page([record("BWBR0000001", "First Act")], total=2)})

    with pytest.raises(ValueError, match="names no next page"):
        fetch_area("test", AREA, service, root=tmp_path)


def test_a_page_that_changed_after_the_snapshot_is_refused(tmp_path: Path) -> None:
    service = Pages({1: page([record("BWBR0000001", "First Act")], total=1)})
    fetch_area("test", AREA, service, now=NOW, root=tmp_path)

    path = tmp_path / "test" / AS_OF.isoformat() / "page-0001.xml"
    path.write_bytes(page([record("BWBR0000001", "Changed Act")], total=1))

    with pytest.raises(ValueError, match="hashes to"):
        read_snapshot("test", AREA, tmp_path)


def test_reading_an_area_without_a_snapshot_says_how_to_fetch_it(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="fetch-area test"):
        read_snapshot("test", AREA, tmp_path)


def test_entries_keep_only_what_the_area_does_not_leave_out() -> None:
    area = Area(
        legal_area="Test area",
        as_of=AS_OF,
        subject="test law",
        exclude=Exclusion(
            types=("zbo",),
            authorities=("Other Ministry",),
            bwb_ids=("BWBR0000009",),
            title_patterns=("^Wijziging",),
        ),
    )
    records = [
        Record("BWBR0000001", "Housing Act", "wet", "Binnenlandse Zaken", None),
        Record("BWBR0000002", "Housing Rules", "ministeriele-regeling", "Binnenlandse Zaken", None),
        Record("BWBR0000003", "Agency Rules", "zbo", "Binnenlandse Zaken", None),
        Record("BWBR0000004", "Elsewhere Act", "wet", "Other Ministry", None),
        Record("BWBR0000005", "Wijzigingswet Housing", "wet", "Binnenlandse Zaken", None),
        Record("BWBR0000006", "Curated Act", "wet", "Binnenlandse Zaken", None),
        Record("BWBR0000009", "Named Act", "wet", "Binnenlandse Zaken", None),
    ]

    produced = entries(
        "test",
        area,
        records,
        curated={"BWBR0000006"},
        reserved={"curated_act"},
    )

    assert list(produced.sources) == ["housing_act", "housing_rules"]
    assert produced.sources["housing_act"].bwb_id == "BWBR0000001"
    assert produced.sources["housing_rules"].publisher == "Binnenlandse Zaken"
    assert produced.corpus["housing_act"].description == "An Act on test law."
    assert produced.corpus["housing_rules"].description == "A ministerial regulation on test law."


def test_entries_refuse_two_titles_that_would_take_one_key() -> None:
    records = [
        Record("BWBR0000001", "Wet Aandacht", "wet", "Binnenlandse Zaken", None),
        Record("BWBR0000002", "Wet aandacht", "wet", "Binnenlandse Zaken", None),
    ]

    with pytest.raises(ValueError, match="would share the key wet_aandacht"):
        entries("test", AREA, records, curated=set(), reserved=set())


def test_entries_refuse_a_key_the_curated_catalogue_uses() -> None:
    records = [Record("BWBR0000001", "Housing Act", "wet", "Binnenlandse Zaken", None)]

    with pytest.raises(ValueError, match="curated key housing_act"):
        entries("test", AREA, records, curated=set(), reserved={"housing_act"})


def test_entries_refuse_a_kind_without_a_description() -> None:
    records = [Record("BWBR0000001", "A Circular", "circulaire", "Binnenlandse Zaken", None)]

    with pytest.raises(ValueError, match="no corpus description for the regulation type circulaire"):
        entries("test", AREA, records, curated=set(), reserved=set())


def test_document_id_is_ascii_and_readable() -> None:
    assert document_id("Wet afschaffing plusregio\u2019s") == "wet_afschaffing_plusregios"
    assert document_id("Besluit Woningbouwimpuls 2020") == "besluit_woningbouwimpuls_2020"


def build_snapshot(tmp_path: Path) -> None:
    service = Pages({1: page([record("BWBR0000001", "Housing Act")], total=1)})
    fetch_area("test", AREA, service, now=NOW, root=tmp_path)


def leave_the_curated_catalogue_empty(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    sources = tmp_path / "sources.yaml"
    corpus = tmp_path / "corpus.yaml"
    sources.write_text("{}\n")
    corpus.write_text("{}\n")
    monkeypatch.setattr(area_module, "SOURCES_FILE", sources)
    monkeypatch.setattr(area_module, "CORPUS_FILE", corpus)


def test_build_area_writes_the_catalogue_and_check_detects_drift(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    leave_the_curated_catalogue_empty(monkeypatch, tmp_path)
    build_snapshot(tmp_path)
    sources = tmp_path / "sources.test.yaml"
    corpus = tmp_path / "corpus.test.yaml"

    count = build_area("test", AREA, root=tmp_path, sources_file=sources, corpus_file=corpus)

    assert count == 1
    assert yaml.safe_load(sources.read_text())["housing_act"]["bwb_id"] == "BWBR0000001"
    assert yaml.safe_load(corpus.read_text())["housing_act"]["splitter"] == "law"
    assert "do not edit" in sources.read_text()
    assert build_area("test", AREA, root=tmp_path, sources_file=sources, corpus_file=corpus, check=True) == 1

    corpus.write_text(corpus.read_text() + "\n# edited\n")
    with pytest.raises(ValueError, match="differs from what the snapshot produces"):
        build_area("test", AREA, root=tmp_path, sources_file=sources, corpus_file=corpus, check=True)


def test_catalogue_merges_a_named_area_and_refuses_to_repeat_a_key(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    leave_the_curated_catalogue_empty(monkeypatch, tmp_path)
    build_snapshot(tmp_path)
    generated_sources = tmp_path / "sources.test.yaml"
    generated_corpus = tmp_path / "corpus.test.yaml"
    build_area(
        "test",
        AREA,
        root=tmp_path,
        sources_file=generated_sources,
        corpus_file=generated_corpus,
    )

    sources, corpus = catalogue(
        ["test"],
        sources_file=tmp_path / "sources.yaml",
        corpus_file=tmp_path / "corpus.yaml",
        area_sources=lambda _: generated_sources,
        area_corpus=lambda _: generated_corpus,
    )
    assert set(sources) == set(corpus) == {"housing_act"}

    with pytest.raises(ValueError, match="repeats housing_act"):
        catalogue(
            ["test"],
            sources_file=generated_sources,
            corpus_file=generated_corpus,
            area_sources=lambda _: generated_sources,
            area_corpus=lambda _: generated_corpus,
        )


def test_an_area_name_is_a_lowercase_slug(tmp_path: Path) -> None:
    path = tmp_path / "areas.yaml"
    path.write_text(
        yaml.safe_dump({"Wonen": {"legal_area": "Housing", "as_of": AS_OF.isoformat(), "subject": "housing"}})
    )

    with pytest.raises(ValueError, match="an area name is lowercase"):
        load_areas(path)


def test_the_committed_wonen_catalogue_is_what_its_snapshot_produces() -> None:
    areas = load_areas()
    assert "wonen" in areas

    count = build_area("wonen", areas["wonen"], check=True)

    assert count == len(yaml.safe_load(sources_path("wonen").read_text()) or {})

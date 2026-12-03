import io
import json
import zipfile
from pathlib import Path

import psycopg
import pytest

import policyhuis_ingest.load as load_module
from policyhuis_ingest.archive import LocalArchive, sha256
from policyhuis_ingest.load import ingest
from policyhuis_ingest.source_types import (
    ArcGisLayerSource,
    CsvDownloadSource,
    EpOnlineSource,
    PdfSource,
    SocrataSource,
    ZipCsvDownloadSource,
)
from policyhuis_ingest.testing import FakeFetcher, pdf
from tests.fixtures import LAYER, layer_responses, rows_responses

ROWS = SocrataSource(kind="socrata", domain="data.example.org", dataset_id="rows-0001", format="json")
ZONES = ArcGisLayerSource(kind="arcgis_layer", layer_url=LAYER, format="geojson")
EP_ONLINE_INFO = "https://ep.example.org/api/v5/Mutatiebestand/DownloadInfo?fileType=csv&xmlVersion=4"
EP_ONLINE = EpOnlineSource(
    kind="ep_online",
    url=EP_ONLINE_INFO,
    title="EP-Online energielabels",
    publisher="RVO",
    format="zip",
    bag_prefixes=("0363", "0457"),
    retention="latest",
)


def ep_online_fetcher(version: str, rows: list[str]) -> FakeFetcher:
    download_url = f"https://ep.example.org/download/{version}"
    envelope = json.dumps({"bestandsnaam": f"v{version}_v4_csv.zip", "downloadUrl": download_url}).encode()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            f"v{version}_v4_csv.csv",
            "\n".join(
                [
                    "PublicatieDatum;01-01-2026",
                    "Registratiedatum;Postcode;BAGVerblijfsobjectID;Energieklasse",
                    *rows,
                ]
            ),
        )
    return FakeFetcher({EP_ONLINE_INFO: envelope, download_url: buffer.getvalue()})


BAG_VBO = ZipCsvDownloadSource(
    kind="zip_csv_download",
    url="https://data.example.org/bag/vbo.zip",
    title="BAG verblijfsobjecten",
    publisher="Gemeente Amsterdam",
    format="zip",
    license="CC0 1.0",
    fields=("Identificatie", "Ligtinbuurtid"),
    retention="latest",
)


def bag_vbo_fetcher(date_time: tuple[int, int, int, int, int, int], rows: list[dict[str, str]]) -> FakeFetcher:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        text = io.StringIO()
        fieldnames = list(rows[0].keys())
        writer = __import__("csv").DictWriter(text, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
        archive.writestr(zipfile.ZipInfo("vbo.csv", date_time=date_time), text.getvalue())
    return FakeFetcher({BAG_VBO.url: buffer.getvalue()})


def test_ingest_archives_then_loads_manifest_and_rows(raw_schema_url: str, tmp_path: Path) -> None:
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        result = ingest("rows", ROWS, FakeFetcher(rows_responses()), LocalArchive(tmp_path), conn, "raw_test", "v1")
        manifest = conn.execute(
            "SELECT source_url, source_version::text, archive_key, archive_sha256, license, row_count, loader_version "
            "FROM raw_test.load_manifest"
        ).fetchall()
        rows = conn.execute("SELECT record ->> 'name' FROM raw_test.rows ORDER BY row_number").fetchall()

    assert (result.row_count, result.skipped) == (2, False)
    [(source_url, version, archive_key, digest, license_name, row_count, loader)] = manifest
    assert source_url == "https://data.example.org/d/rows-0001"
    assert version == "2026-08-28"
    assert license_name == "PDDL"
    assert (row_count, loader) == (2, "v1")
    assert archive_key.startswith("raw_test/rows/2026-08-28/")
    assert sha256((tmp_path / archive_key).read_bytes()) == digest
    assert (tmp_path / archive_key.replace(".json", ".metadata.json")).exists()
    assert [r[0] for r in rows] == ["a", "b"]


def test_ingest_skips_data_already_loaded(raw_schema_url: str, tmp_path: Path) -> None:
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        first = ingest("rows", ROWS, FakeFetcher(rows_responses()), LocalArchive(tmp_path), conn, "raw_test", "v1")
        second = ingest("rows", ROWS, FakeFetcher(rows_responses()), LocalArchive(tmp_path), conn, "raw_test", "v1")
        loads = conn.execute("SELECT count(*) FROM raw_test.load_manifest").fetchone()

    assert (first.skipped, second.skipped, loads) == (False, True, (1,))


def test_ep_online_retention_latest_replaces_rows_and_keeps_the_load_history(
    raw_schema_url: str, tmp_path: Path
) -> None:
    first = ep_online_fetcher("20261101", ["20261031;1017ND;0363010012583236;G"])
    second = ep_online_fetcher("20261201", ["20261130;1018AB;0457010000000001;A", "20261130;1099XX;0999010000000001;C"])
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        ingest(
            "ep_online_energielabels",
            EP_ONLINE,
            first,
            LocalArchive(tmp_path),
            conn,
            "raw_test",
            "v1",
            api_key="key",
        )
        ingest(
            "ep_online_energielabels",
            EP_ONLINE,
            second,
            LocalArchive(tmp_path),
            conn,
            "raw_test",
            "v1",
            api_key="key",
        )
        rows = conn.execute("SELECT record ->> 'Postcode' FROM raw_test.ep_online_energielabels").fetchall()
        loads = conn.execute(
            "SELECT source_version::text, row_count, row_filter FROM raw_test.load_manifest ORDER BY 1"
        ).fetchall()

    assert rows == [("1018AB",)]
    assert loads == [
        ("2026-11-01", 1, "a BAG object ID starts with one of 0363, 0457"),
        ("2026-12-01", 1, "a BAG object ID starts with one of 0363, 0457"),
    ]


def test_ep_online_keeps_the_previous_load_when_the_filter_keeps_no_rows(raw_schema_url: str, tmp_path: Path) -> None:
    narrow = EP_ONLINE.model_copy(update={"bag_prefixes": ("9999",)})
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        ingest(
            "ep_online_energielabels",
            EP_ONLINE,
            ep_online_fetcher("20261101", ["20261031;1017ND;0363010012583236;G"]),
            LocalArchive(tmp_path),
            conn,
            "raw_test",
            "v1",
            api_key="key",
        )
        with pytest.raises(ValueError, match="kept no rows"):
            ingest(
                "ep_online_energielabels",
                narrow,
                ep_online_fetcher("20261201", ["20261130;1018AB;0457010000000001;A"]),
                LocalArchive(tmp_path),
                conn,
                "raw_test",
                "v1",
                api_key="key",
            )
        rows = conn.execute("SELECT record ->> 'Postcode' FROM raw_test.ep_online_energielabels").fetchall()
        loads = conn.execute("SELECT count(*) FROM raw_test.load_manifest").fetchone()

    assert (rows, loads) == ([("1017ND",)], (1,))


def test_ingest_inserts_a_source_larger_than_one_batch(raw_schema_url: str, tmp_path: Path) -> None:
    source = CsvDownloadSource(
        kind="csv_download",
        url="https://example.org/data-2026-01-02.csv",
        title="Rows",
        publisher="A publisher",
        version_pattern=r"(\d{4}-\d{2}-\d{2})",
        version_format="%Y-%m-%d",
        format="csv",
    )
    row_count = load_module.BATCH_SIZE + 1
    data = ("name\n" + "\n".join(f"row-{n}" for n in range(row_count))).encode()

    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        result = ingest("rows", source, FakeFetcher({source.url: data}), LocalArchive(tmp_path), conn, "raw_test", "v1")
        inserted = conn.execute("SELECT count(*), max(row_number) FROM raw_test.rows").fetchone()

    assert (result.row_count, inserted) == (row_count, (row_count, row_count))


def test_geojson_sources_load_geometry_in_wgs84(raw_schema_url: str, tmp_path: Path) -> None:
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        ingest("zones", ZONES, FakeFetcher(layer_responses()), LocalArchive(tmp_path), conn, "raw_test", "v1")
        geometry = conn.execute("SELECT GeometryType(geom), ST_SRID(geom) FROM raw_test.zones").fetchone()

    assert geometry == ("MULTIPOLYGON", 4326)


def test_pdf_sources_naming_one_raw_table_share_it(raw_schema_url: str, tmp_path: Path) -> None:
    def document(url: str) -> PdfSource:
        return PdfSource(
            kind="pdf",
            url=url,
            title="A document",
            publisher="A publisher",
            version_pattern=r"^(\w+ \d{1,2}, \d{4})$",
            version_format="%B %d, %Y",
            format="pdf",
            raw_table="document_pages",
        )

    fetcher = FakeFetcher(
        {
            "https://example.org/a.pdf": pdf([["April 8, 2026", "first document"]]),
            "https://example.org/b.pdf": pdf([["June 29, 2026", "second document"], ["its second page"]]),
        }
    )
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        for key, url in [("a", "https://example.org/a.pdf"), ("b", "https://example.org/b.pdf")]:
            ingest(key, document(url), fetcher, LocalArchive(tmp_path), conn, "raw_test", "v1")
        pages = conn.execute(
            "SELECT m.source_key, count(*) FROM raw_test.document_pages AS p "
            "JOIN raw_test.load_manifest AS m USING (load_id) GROUP BY 1 ORDER BY 1"
        ).fetchall()

    assert pages == [("a", 1), ("b", 2)]


def test_zip_csv_retention_latest_replaces_rows_and_keeps_the_load_history(raw_schema_url: str, tmp_path: Path) -> None:
    first = bag_vbo_fetcher(
        (2026, 12, 1, 2, 15, 0),
        [{"Identificatie": "0363010000000001", "Ligtinbuurtid": "03630980000001", "Statusomschrijving": "In gebruik"}],
    )
    second = bag_vbo_fetcher(
        (2026, 12, 2, 2, 15, 0),
        [{"Identificatie": "0363010000000002", "Ligtinbuurtid": "03630980000002", "Statusomschrijving": "In gebruik"}],
    )
    with psycopg.connect(raw_schema_url, autocommit=True) as conn:
        ingest("bag_verblijfsobjecten", BAG_VBO, first, LocalArchive(tmp_path), conn, "raw_test", "v1")
        ingest("bag_verblijfsobjecten", BAG_VBO, second, LocalArchive(tmp_path), conn, "raw_test", "v1")
        rows = conn.execute("SELECT record FROM raw_test.bag_verblijfsobjecten").fetchall()
        loads = conn.execute(
            "SELECT source_version::text, row_count, row_filter FROM raw_test.load_manifest ORDER BY 1"
        ).fetchall()

    assert rows == [({"Identificatie": "0363010000000002", "Ligtinbuurtid": "03630980000002"},)]
    assert loads == [
        ("2026-12-01", 1, "columns: Identificatie, Ligtinbuurtid"),
        ("2026-12-02", 1, "columns: Identificatie, Ligtinbuurtid"),
    ]

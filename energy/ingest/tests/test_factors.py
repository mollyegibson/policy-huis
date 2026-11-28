from decimal import Decimal

import psycopg
import pytest
from pydantic import ValidationError

from energy_ingest.factors import load_factors, read_config, read_factors
from energy_ingest.settings import CONFIG_FILE
from tests.fixtures import FIRST_RELEASE, factor_csv


def rows(url: str) -> list[tuple[str, str, Decimal, Decimal | None, Decimal, Decimal | None, str, str]]:
    with psycopg.connect(url) as conn:
        return conn.execute(
            "SELECT release, cleer_model, input_wh_per_token, input_sd_wh_per_token, output_wh_per_token, "
            "output_sd_wh_per_token, received, loader_version FROM energy.cleer_factors ORDER BY release, cleer_model"
        ).fetchall()


def test_the_config_says_how_the_file_was_received() -> None:
    assert read_config(CONFIG_FILE).received.startswith("Email from the Sustainable AI Group")


def test_factors_are_typed_with_an_empty_deviation_none() -> None:
    [first, second] = read_factors(FIRST_RELEASE)
    assert (first.cleer_model, first.input_wh_per_token, first.output_sd_wh_per_token) == (
        "model-a",
        Decimal("0.001"),
        Decimal("0.002"),
    )
    assert (second.input_sd_wh_per_token, second.output_sd_wh_per_token) == (None, None)
    assert read_factors(factor_csv("TEST-01,model-a,4.0E-06,,2.5E-05,"))[0].input_wh_per_token == Decimal("4.0E-06")


@pytest.mark.parametrize(
    ("data", "error"),
    [
        (b"release,cleer_model\nTEST-01,model-a\n", ValueError),
        (factor_csv(), ValueError),
        (factor_csv("TEST-01,model-a,0.001,,0.01,", "TEST-01,model-a,0.002,,0.02,"), ValueError),
        (factor_csv("TEST-01,model-a,-0.001,,0.01,"), ValidationError),
        (factor_csv("TEST-01,model-a,0.001,-0.1,0.01,"), ValidationError),
        (factor_csv(",model-a,0.001,,0.01,"), ValidationError),
    ],
    ids=["header", "no rows", "repeated model", "negative factor", "negative deviation", "no release"],
)
def test_a_wrong_file_is_refused(data: bytes, error: type[Exception]) -> None:
    with pytest.raises(error):
        read_factors(data)


def test_loading_records_how_and_skips_a_file_already_loaded(migrated_url: str) -> None:
    with psycopg.connect(migrated_url, autocommit=True) as conn:
        first = load_factors(conn, FIRST_RELEASE, "Email, 2026-11-24", "v1")
        again = load_factors(conn, FIRST_RELEASE, "Email, 2026-11-24", "v1")
    assert (first.row_count, first.skipped, again.skipped) == (2, False, True)
    assert [(r[1], r[6], r[7]) for r in rows(migrated_url)] == [
        ("model-a", "Email, 2026-11-24", "v1"),
        ("model-b", "Email, 2026-11-24", "v1"),
    ]


def test_a_new_file_replaces_its_releases_and_keeps_the_others(migrated_url: str) -> None:
    with psycopg.connect(migrated_url, autocommit=True) as conn:
        load_factors(conn, FIRST_RELEASE, "Email", "v1")
        load_factors(conn, factor_csv("TEST-02,model-c,0.004,,0.04,"), "Email", "v1")
        load_factors(conn, factor_csv("TEST-01,model-a,0.002,0.0002,0.01,0.002"), "Corrected email", "v2")
    assert [(r[0], r[1], r[2], r[6]) for r in rows(migrated_url)] == [
        ("TEST-01", "model-a", Decimal("0.002"), "Corrected email"),
        ("TEST-02", "model-c", Decimal("0.004"), "Email"),
    ]


def test_a_refused_file_leaves_the_table_unchanged(migrated_url: str) -> None:
    with psycopg.connect(migrated_url, autocommit=True) as conn:
        load_factors(conn, FIRST_RELEASE, "Email", "v1")
        with pytest.raises(ValidationError):
            load_factors(conn, factor_csv("TEST-01,model-a,-1,,0.01,"), "Email", "v2")
    assert len(rows(migrated_url)) == 2

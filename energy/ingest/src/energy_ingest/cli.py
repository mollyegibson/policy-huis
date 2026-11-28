import argparse

import psycopg
from policyhuis_ingest.load import loader_version

from energy_ingest.factors import load_factors, read_config
from energy_ingest.settings import CONFIG_FILE, PROJECT_DIR, Settings


def main() -> None:
    parser = argparse.ArgumentParser(prog="energy-ingest")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("load", help="load the CLEER factor file into energy.cleer_factors")
    parser.parse_args()

    settings = Settings()
    factors = settings.factors_path()
    if factors is None:
        parser.error("CLEER_FACTORS_FILE is not set in energy/ingest/.env")
    if not factors.is_file():
        parser.error(f"CLEER_FACTORS_FILE names no file: {factors}")
    received = read_config(CONFIG_FILE).received
    with psycopg.connect(settings.app_database_url.get_secret_value(), autocommit=True) as conn:
        result = load_factors(conn, factors.read_bytes(), received, loader_version(PROJECT_DIR))
    releases = ", ".join(result.releases)
    print(f"{releases}: unchanged, skipped" if result.skipped else f"{releases}: {result.row_count} rows loaded")

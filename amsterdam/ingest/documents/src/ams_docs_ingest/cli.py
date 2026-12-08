import argparse
from pathlib import Path

import httpx
import psycopg
from policyhuis_ingest.archive import Archive, LocalArchive, S3Archive
from policyhuis_ingest.http import HttpFetcher
from policyhuis_ingest.load import ingest, loader_version

from ams_docs_ingest.area import build_area, catalogue, fetch_area, load_areas
from ams_docs_ingest.corpus import build_passages, load_search_config
from ams_docs_ingest.openbesluitvorming import ingest_ob_document, load_openbesluitvorming_config
from ams_docs_ingest.passages.embed import OpenRouterEmbedder
from ams_docs_ingest.passages.translate import OpenRouterTranslator
from ams_docs_ingest.settings import (
    CORPUS_SCHEMA,
    PROJECT_DIR,
    RAW_SCHEMA,
    SEARCH_FILE,
    Settings,
)

OPENBESLUITVORMING_FILE = PROJECT_DIR / "config" / "openbesluitvorming.yaml"


def _archive(settings: Settings, archive_dir: Path | None) -> Archive:
    if archive_dir is not None:
        return LocalArchive(archive_dir)
    if (
        settings.neon_s3_endpoint is None
        or settings.neon_s3_region is None
        or settings.neon_s3_bucket is None
        or settings.neon_s3_access_key_id is None
        or settings.neon_s3_secret_access_key is None
    ):
        raise SystemExit("Set the NEON_S3_* settings in .env, or pass --archive-dir for a local dry run")
    return S3Archive(
        endpoint=settings.neon_s3_endpoint,
        region=settings.neon_s3_region,
        bucket=settings.neon_s3_bucket,
        access_key_id=settings.neon_s3_access_key_id,
        secret_access_key=settings.neon_s3_secret_access_key,
    )


def _catalogue_arguments(parser: argparse.ArgumentParser, documents: str) -> None:
    parser.add_argument("documents", nargs="*", help=f"{documents}; all if none")
    parser.add_argument(
        "--area",
        action="append",
        default=[],
        metavar="NAME",
        help="also include this generated area's catalogue (repeatable); see config/areas.yaml",
    )


def main() -> None:
    parser = argparse.ArgumentParser(prog="ams-docs-ingest")
    commands = parser.add_subparsers(dest="command", required=True)
    ingest_parser = commands.add_parser("ingest", help="download, archive and load documents into raw_ams_docs")
    _catalogue_arguments(ingest_parser, "document keys from config/sources.yaml")
    ingest_parser.add_argument("--archive-dir", type=Path, help="archive to this local directory, for a dry run")
    passages_parser = commands.add_parser(
        "passages", help="split loaded documents into passages, translate them and embed their search entries"
    )
    _catalogue_arguments(passages_parser, "document keys from config/corpus.yaml")
    fetch_parser = commands.add_parser("fetch-area", help="archive the search service's answer for a legal area")
    fetch_parser.add_argument("area", help="area name from config/areas.yaml")
    build_parser = commands.add_parser(
        "build-area", help="generate an area's source and corpus files from its snapshot"
    )
    build_parser.add_argument("area", help="area name from config/areas.yaml")
    build_parser.add_argument(
        "--check", action="store_true", help="fail if the generated files differ from what the snapshot produces"
    )
    ob_parser = commands.add_parser(
        "ingest-ob", help="archive and load pinned OpenBesluitvorming documents into raw_ams_docs"
    )
    ob_parser.add_argument("documents", nargs="*", help="document IDs from config/openbesluitvorming.yaml; all if none")
    ob_parser.add_argument("--archive-dir", type=Path, help="archive to this local directory, for a dry run")
    args = parser.parse_args()

    if args.command in {"fetch-area", "build-area"}:
        areas = load_areas()
        if args.area not in areas:
            parser.error(f"unknown area: {args.area}")
        try:
            if args.command == "fetch-area":
                snapshot = fetch_area(args.area, areas[args.area], HttpFetcher())
                print(f"{args.area}: {snapshot.number_of_records} regulations on {len(snapshot.pages)} pages")
            else:
                count = build_area(args.area, areas[args.area], check=args.check)
                print(f"{args.area}: {'verified' if args.check else 'wrote'} {count} regulations")
        except ValueError as error:
            raise SystemExit(str(error)) from error
        return

    settings = Settings()
    database_url = settings.ams_docs_database_url.get_secret_value()

    if args.command == "ingest-ob":
        config = load_openbesluitvorming_config(OPENBESLUITVORMING_FILE)
        if config.terms_confirmation.status == "pending":
            raise SystemExit("Record license/terms confirmation in config/openbesluitvorming.yaml before loading")
        docs = {doc.document_id: doc for doc in config.documents}
        keys = args.documents or list(docs)
        unknown = [k for k in keys if k not in docs]
        if unknown:
            parser.error(f"unknown pilot documents: {', '.join(unknown)}")
        archive = _archive(settings, args.archive_dir)
        version = loader_version(PROJECT_DIR)
        with (
            httpx.Client(timeout=120, follow_redirects=True) as client,
            psycopg.connect(database_url, autocommit=True) as conn,
        ):
            for key in keys:
                result = ingest_ob_document(docs[key], config, client, archive, conn, RAW_SCHEMA, version)
                status = "unchanged, skipped" if result.skipped else f"{result.row_count} rows, load {result.load_id}"
                print(f"{key}: {status}")
        return

    if args.command == "ingest":
        sources, _ = catalogue(args.area)
        keys = args.documents or list(sources)
        unknown = [k for k in keys if k not in sources]
        if unknown:
            parser.error(f"unknown documents: {', '.join(unknown)}")
        archive = _archive(settings, args.archive_dir)
        fetcher = HttpFetcher()
        version = loader_version(PROJECT_DIR)
        with psycopg.connect(database_url, autocommit=True) as conn:
            for key in keys:
                result = ingest(key, sources[key], fetcher, archive, conn, RAW_SCHEMA, version)
                status = "unchanged, skipped" if result.skipped else f"{result.row_count} rows, load {result.load_id}"
                print(f"{key}: {status}")
        return

    _, corpus = catalogue(args.area)
    keys = args.documents or list(corpus)
    unknown = [k for k in keys if k not in corpus]
    if unknown:
        parser.error(f"unknown documents: {', '.join(unknown)}")
    search = load_search_config(SEARCH_FILE)
    if search.translation_model is None:
        raise SystemExit("Set translation_model in config/search.yaml; the translation model is chosen in spike S3")
    if settings.openrouter_api_key is None:
        raise SystemExit("Set OPENROUTER_API_KEY in .env to translate and embed the passages")
    with httpx.Client(timeout=600) as client:
        translator = OpenRouterTranslator(
            client,
            search.embedding_api,
            settings.openrouter_api_key.get_secret_value(),
            search.translation_model,
        )
        embedder = OpenRouterEmbedder(
            client,
            search.embedding_api,
            settings.openrouter_api_key.get_secret_value(),
            search.embedding_model,
            search.embedding_host,
        )
        for key in keys:
            count = build_passages(
                database_url,
                RAW_SCHEMA,
                CORPUS_SCHEMA,
                key,
                corpus[key],
                embedder,
                translator,
                search.subtree_chars,
            )
            print(f"{key}: {count} passages")

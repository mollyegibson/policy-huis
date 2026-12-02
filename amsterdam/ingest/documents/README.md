# Amsterdam documents ingestion

The documents the [`ams-docs` server](../../mcp-servers/documents/README.md) answers from, the `raw_ams_docs` and
`ams_docs` migrations for the `ams-docs` database, and the passage pipeline that splits each document into passages,
translates them to English and embeds their search entries. Loading comes from the shared library in
[`shared/ingest/`](../../../shared/ingest/README.md). The design is in the
[Netherlands (Amsterdam) Implementation Plan](../../../docs/plans/amsterdam-implementation.md).

| Path | Contents |
|---|---|
| `config/sources.yaml` | How to fetch each document: national law from the Basiswetten Bestand, one row per article in `raw_ams_docs.bwb_articles`, and PDFs, one row per page in `raw_ams_docs.document_pages` |
| `config/corpus.yaml` | Corpus membership: each document's type, a description of what it covers, and the rule that splits it |
| `config/areas.yaml`, `config/sru/`, `config/sources.<area>.yaml`, `config/corpus.<area>.yaml` | A legal area generated from a pinned answer of the national search service, and the archived answer it is generated from; included only when a run names it with `--area` |
| `config/search.yaml` | How search entries are built and passages translated: the embedding API, model and host, and the translation model |
| `migrations/` | Alembic migrations (raw SQL) for `raw_ams_docs`, `ams_docs` and the `ams_docs_reader` role |
| `src/ams_docs_ingest/passages/` | Splitting a document into passages, translation, each passage's summary, its search entries, embedding, and writing a document with its passages and entries in one transaction |
| `src/ams_docs_ingest/housing_ordinance.py`, `woningbouwplan.py`, `council_document.py`, `law.py` | The rules for each document's layout |
| `src/ams_docs_ingest/corpus.py`, `area.py`, `cli.py` | Building passages from a document's raw rows, generating a legal area's catalogue, and the `ams-docs-ingest` command |

## Setup

```sh
cp .env.example .env   # then fill in the values; .env is gitignored
uv sync
```

## Run

```sh
uv run alembic upgrade head                          # create the schemas and the reader role (database owner only)
uv run ams-docs-ingest ingest                          # download, archive and load every document in config/sources.yaml
uv run ams-docs-ingest ingest --archive-dir ~/policyhuis-archive   # or archive outside the repo, for a local dry run
uv run ams-docs-ingest passages                        # split, translate and embed the loaded documents
```

A document whose file is unchanged since its last load is skipped; `passages` replaces each document's passages and
search entries, and needs `OPENROUTER_API_KEY` and `translation_model` in `config/search.yaml`.

## Law

A `bwb` source is one state of one Dutch national regulation, from the Basiswetten Bestand. The loader reads the
regulation's manifest, takes the state `expression` names (`latest` for the one in force now, or a dated label such as
`2024-07-01_0`), and refuses the state unless its bytes hash to the SHA-512 the manifest published. A state is
immutable, so its hash identifies what was loaded and an unchanged state is skipped.

The Bestand holds national law only, so Amsterdam's own ordinance is not in it. A corpus that needs what a
regulation said at an earlier date adds a source key naming that state, rather than reloading the regulation's
current one.

The `law` splitter makes one passage per article, cited as the regulation numbers it: `7:248` for article 248 of book
7 of the Civil Code, and the plain number elsewhere. The article's book, title, chapter and paragraph are its context,
because its own heading only repeats its number. Every declared regulation is in `config/corpus.yaml`; widening the
curated corpus is a change to that file and to `config/sources.yaml`, not to the loader.

## Legal areas

The curated corpus is declared one document at a time, because each is a judgement. A whole legal area is a rule, so
`config/areas.yaml` declares it instead: the repository's classification, the date to read, and the kinds and subjects
to leave out (amendments, committees and mandates, subsidy decisions, and other domains' instruments). Each run
archives the search service's answer under `config/sru/`, then generates `config/sources.<area>.yaml` and
`config/corpus.<area>.yaml` from it:

```sh
uv run ams-docs-ingest fetch-area wonen          # archive the search service's answer, after changing the area or date
uv run ams-docs-ingest build-area wonen          # regenerate the two config files from that snapshot
uv run ams-docs-ingest build-area wonen --check  # fail if the generated files no longer match the snapshot
uv run ams-docs-ingest ingest --area wonen       # include the area; without --area the curated corpus is what loads
```

The generated files are not part of the default catalogue. The docs server puts every loaded document in its tool
descriptions, so a whole area is included only when a run asks for it, and its passages are translated and embedded
only for the documents that run names.

## Translation

`passages` translates each Dutch passage to English once, at load time, and stores both texts and the translation
model's identifier. The docs server reads the English text and cites the Dutch original; the browser app labels the
translation as machine translation. The translation model is chosen in spike S3, and the embedding model and host
are confirmed by the Dutch run of spike S4.

## Check

```sh
uv run ruff check . && uv run ruff format --check . && uv run pytest
```

Tests run against a throwaway PostGIS container with pgvector
(`imresamu/postgis:17-3.5-bundle0-bookworm`), so Docker must be running. They embed and translate with fakes, so
they need no API key. They never touch a real database.

# Shared ingestion

A Python library every data node installs: it fetches public sources (datasets on any Socrata portal, such as DataSF, ArcGIS layers, PDF documents loaded as one row per page of extracted text, ZIP CSV downloads, EP-Online register files, CBS StatLine OData tables, and HAL+JSON APIs), archives each file and its metadata in S3-compatible object storage, and loads the archived bytes into a node's raw schema, writing the load manifest row and data rows in one transaction. A PDF is versioned by the date printed in it or, for a document that prints none and whose `sources.yaml` entry says `version_from: pdf_mod_date`, by its own `/ModDate`; a document that marks deletions by striking text through, as amending ordinances do, declares `strikethrough: marked`, and each page row then also holds its lines as runs flagged struck or not, read with pdfplumber. It also runs dbt with connection settings taken from a database URL, and holds the dbt macros every node's models share (`dbt/`, installed as the `policyhuis_macros` dbt package).

It knows nothing about any city, and a test fails if its code names one. Source types are in `source_types.py`; a city's list of sources is its own `sources.yaml`. Each node supplies its own `sources.yaml`, raw schema (created by its own migrations), settings and dbt project; see [`san-francisco/ingest/data/`](../../san-francisco/ingest/data/README.md) and [`san-francisco/ingest/documents/`](../../san-francisco/ingest/documents/README.md).

A node's raw schema must have a `load_manifest` table and one table per source key with the columns `load_id`, `row_number`, `record` (jsonb) and `geom` (PostGIS geometry). The manifest's columns are listed in [`policyhuis_ingest.load.ingest`](src/policyhuis_ingest/load.py) and in the San Francisco migration; `row_filter` records the rule that narrowed or projected a source at load, as the source's own `sources.yaml` entry declares it. Rows are streamed from the downloaded file and inserted in batches, so a large source is not held in memory. A source declaring `retention: latest` is a whole snapshot of the current register: its load replaces the previous load's rows in its raw table, while the manifest keeps the record and the archive keeps every file.

```sh
uv sync
uv run ruff check . && uv run ruff format --check . && uv run pytest   # Docker must be running
```

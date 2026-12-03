# PolicyHuis: Amsterdam Implementation Plan

- **Status:** the data node is built, with three of its four sources loaded; the documents node is a skeleton with no corpus. Updated December 2, 2026, to match the tree.
- **Companions:** [Netherlands Ingestion and Tools Plan](./netherlands-ingestion.md) (the build plan this makes concrete), [Netherlands Scope](../team-discussions/2026-11-03-netherlands-scope.md) (the scope proposal), [San Francisco Plan](./sf-plan.md) (the patterns copied), [City Selection Plan](./city-selection.md) (how a question names Amsterdam), [Evaluation Plan](./evaluation.md) (the question set and its checks), [Energy Plan](./energy.md) (per-answer energy), [Deployment Plan](./deployment.md) (where the servers run), [MVP Technical Plan](./mvp-technical-plan.md) (the shared architecture).

Amsterdam is a full node in the same shape as San Francisco: `amsterdam/ingest/{data,documents}` and `amsterdam/mcp-servers/{data,documents}`, with the `ams` short name in every identifier. The data node is loaded and serving; the documents node has its pipeline but no confirmed source, so `ams-docs` is disabled in both environments and its tools answer only once a corpus is loaded.

## Settled scope

| Decision | Settled value | Note |
|---|---|---|
| Dutch city | **Amsterdam** | Reverses the scope proposal's preference for 2–3 mid-size municipalities |
| Users | Policy makers and residents | Settled with the scope; the project overview's framing |
| Answer language | English answers, Dutch sources | Dutch documents translated once at load; citations quote the Dutch original and label machine translation |
| Model | Existing open model, no training | `open_cloud` is now DeepSeek V4 Flash, the release CLEER measured; `frontier` (Claude) is the comparison |
| Data hosting | Free Neon plan, one project per part | `ams-data`, `ams-docs`, plus the shared `app` |
| Climate | Included | Building age and energy labels (BAG, EP-Online), heat and flood risk (Klimaateffectatlas) |
| Measurement | Accuracy, latency and energy per answer, compared with a frontier model | Dutch questions are `evaluation/questions/ams.yaml` |

**Settled with this document:** Amsterdam as the Dutch city, policy makers and residents as the users, and English answers with Dutch citations. If the audience or language changes later, revisit the sources and questions before data collection.

## What exists

```
amsterdam/
  ingest/
    data/                                  # Python + dbt, writes raw_ams_data / ams_data
      .env.example
      pyproject.toml                       # package ams-data-ingest, command ams-data-ingest
      alembic.ini
      config/sources.yaml                  # four sources, all loaded
      migrations/versions/0001…0004        # schemas; the confirmed sources; EP-Online; CBS
      dbt/{dbt_project.yml,profiles.yml,packages.yml,models/sources.yml}
      dbt/models/ams_data/{datasets,districts,neighborhoods,planned_housing,energy_labels,short_term_rentals,housing_stock}.sql
      dbt/models/ams_data/schema.yml
      dbt/macros/{build_year_band,decimal_comma,energy_label_class,generate_schema_name,unit_count}.sql
      dbt/tests/*.sql                      # seven tests, one of them a designed warn
      src/ams_data_ingest/{__init__.py,cli.py,settings.py}
      tests/{conftest.py,fixtures.py,test_ingest.py,test_dbt.py}
    documents/                             # Python, writes raw_ams_docs / ams_docs
      .env.example
      pyproject.toml                       # package ams-docs-ingest
      alembic.ini
      config/{sources.yaml,corpus.yaml,search.yaml,areas.yaml}
      config/sru/{<area>/<date>/manifest.json,<area>/<date>/page-<start>.xml}
      config/{sources.<area>.yaml,corpus.<area>.yaml}
      migrations/env.py
      migrations/script.py.mako
      migrations/versions/0001_raw_ams_docs_and_ams_docs_schemas_and_the_.py
      migrations/versions/0002_bwb_articles_raw_table_for_national_law.py
      src/ams_docs_ingest/{__init__.py,cli.py,settings.py,corpus.py,area.py}
      src/ams_docs_ingest/passages/{outline.py,translate.py,search_entries.py,store.py,embed.py,summary.py}
      src/ams_docs_ingest/{housing_ordinance.py,law.py,woningbouwplan.py,council_document.py}
      tests/{conftest.py,fixtures.py,test_corpus.py,test_law.py,test_area.py,test_outline.py,test_translate.py,test_search_entries.py,test_embed.py}
  mcp-servers/
    data/                                  # TypeScript, reads ams_data
      .env.example
      Dockerfile                           # built by deploy; runs node src/main.ts
      package.json                         # @policyhuis/ams-data-server
      src/{main.ts,Server.ts,AmsDataServerConfig.ts,Tools.ts,Handlers.ts,HousingRepo.ts,Citations.ts,Locators.ts,ToolErrors.ts,Params.ts,Formats.ts}
      test/{Server.test.ts,Citations.test.ts,Locators.test.ts,Params.test.ts,ToolErrors.test.ts,AmsDataServerConfig.test.ts,Tools.test.ts}
      test/fixtures/ams_data.sql
    documents/                             # TypeScript, reads ams_docs
      .env.example
      Dockerfile
      package.json                         # @policyhuis/ams-docs-server
      config/search.yaml                   # provisional: spike S4's San Francisco model and host
      src/{main.ts,Server.ts,AmsDocsServerConfig.ts,Tools.ts,Handlers.ts,PassageRepo.ts,QueryEmbedder.ts,SearchConfig.ts,Citations.ts,ToolErrors.ts,Params.ts,Formats.ts}
      test/{Server.test.ts,Citations.test.ts,Params.test.ts,ToolErrors.test.ts,AmsDocsServerConfig.test.ts,Tools.test.ts}
      test/fixtures/ams_docs.sql
```

Root changes: both server workspaces are in `package.json` `workspaces`; `scripts/groups.ts` discovers `amsterdam` as a `yarn dev` group without a script change.

## 1. Data ingestion: `amsterdam/ingest/data/`

Direct counterpart of `san-francisco/ingest/data/`, renamed. Its `settings.py` is the San Francisco file plus `ep_online_api_key: SecretStr | None`, optional so the other sources load without it.

### Confirmed sources

Access method, format, license, update frequency and size were checked at the publisher on 2026-11-17 and 2026-11-18.
Four sources are confirmed and configured in `amsterdam/ingest/data/config/sources.yaml`: raw tables for the first two
in migration `0002`, for EP-Online in `0003`, and for CBS in `0004`; migration `0005` adds the load manifest's
`row_filter` column that records each source's city filter.

| Source | Publisher | Access | Format | License | State |
|---|---|---|---|---|---|
| Woningbouwplannen Openbaar (Nieuwbouwplannen) | Gemeente Amsterdam (Datateam Stedelijke Ontwikkeling en Beheer) | DSO API, `api.data.amsterdam.nl/v1/nieuwbouwplannen/woningbouwplannen_openbaar`, open, paginated HAL+JSON | JSON; per-project counts by tenure (sociale huur, middeldure huur, vrije sector, …) with `stadsdeel`/`wijk` codes and geometry | Creative Commons, Naamsvermelding (CC-BY) | Live, open, ~1.000 rows per page, `peildatum` is the version |
| Inside Airbnb Amsterdam | Inside Airbnb | bulk download, `data.insideairbnb.com/the-netherlands/north-holland/amsterdam/<date>/data/listings.csv.gz` | gzipped CSV; per-listing rows with latitude/longitude | CC-BY 4.0 | Live; the 2026-09-16 snapshot is pinned in `sources.yaml`. The bucket path changed from `the-amsterdam` to `the-netherlands`, which the old URL now refuses |
| EP-Online energielabels | RVO | Public REST API, `public.ep-online.nl/api/v5/Mutatiebestand/DownloadInfo?fileType=csv&xmlVersion=4`, with an API key in the `Authorization` header (requested once at `epbdwebservices.rvo.nl`; expires after a year of disuse) | ZIP of one semicolon-CSV: every currently valid label in the Netherlands (6.3M rows), with postcode, BAG IDs, `Energieklasse`, `EnergieIndex`, bouwjaar and surface area; refreshed on the first of each month | Geen open licentie; the EP-Online webservicevoorwaarden govern | Key verified against the live API on 2026-11-17: the envelope named `v20261101_v4_csv.zip` and the download worked. The key is a secret, read from `EP_ONLINE_API_KEY` in this project's `.env`, never from a config file or the manifest. The monthly file is a full register snapshot despite the "Mutatiebestand" name; the `Totaalbestand` endpoints answer 404 on the public API. |
| CBS StatLine, Kerncijfers wijken en buurten 2025 | Centraal Bureau voor de Statistiek | OData: catalogue `opendata.cbs.nl/ODataCatalog/Tables`, rows from the uncapped feed `opendata.cbs.nl/ODataFeed/OData/86165NED/TypedDataSet`, names from the table's own `WijkenEnBuurten` dimension | JSON; one row per region with the housing figures (stock, tenure, WOZ, dwelling type, build period, vacancy, gas, district heating, solar) | CC BY 4.0 | Live on 2026-11-18: table `86165NED` is the current edition whose housing block is published. The standard `ODataApi` service caps a response at 10,000 cells, the feed does not; paths are case-sensitive. The Amsterdam subset (`GM0363`/`WK0363`/`BU0363`) is 628 rows, 2.4 MB, in one response with no `nextLink`. CBS assigns each annual edition its own table identifier, so a new edition is a new table and version together. |
| BAG verblijfsobjecten | Gemeente Amsterdam (Datateam Basis- en Kernregistraties) | Bulk export, `api.data.amsterdam.nl/bulk-data/csv/bag_v1_verblijfsobjecten_openbaar.csv.zip`, public | ZIP of one CSV; 585,698 verblijfsobjecten with identificatie, volgnummer, buurt id, status, hoofdadres id and other BAG fields | CC0 1.0 (BAG base registration) | Live on 2026-12-02: the 14.4 MB ZIP unpacks to 144.5 MB CSV. Only the columns needed to join an energy-label address to its neighborhood are loaded, declared in config and recorded in the manifest; the full ZIP is archived. |

Documents: the consolidated Huisvestingsverordening Amsterdam 2024 is `CVDR706038` on lokaleregelgeving.overheid.nl
(HTML, `DCTERMS.modified` version, `kind: html`, loaded as `document_pages` and split as a law by article). The gmb-*
besluiten PDFs on zoek.officielebekendmakingen.nl download directly. The Woningbouwplan 2022-2028 PDF (Gemeente
Amsterdam, 31 January 2023) and its 2025 jaarrapportage (17 February 2026) are published on openresearch.amsterdam;
both are loaded into `ams-docs` as reports, with their printed Dutch dates as versions and their own PDF bookmarks as
page sections. These join the documents corpus via the documents pipeline, not `sources.yaml`.

Deferred until needed, with the reason: the rest of BAG beyond the minimal verblijfsobject neighborhood mapping
(panden, nummeraanduidingen and the full attribute set — the Amsterdam bulk export is used for the slice that fits;
full BAG is too large for the 1 GB cap), the dedicated CBS housing cube `86079NED` (city-level only, five dimension
sets to look up; the Kerncijfers table already carries tenure and type per wijk and buurt), Klimaateffectatlas
(Geopackage/Geotiff bulk files, CC-BY 4.0, no API), Open Raadsinformatie (the classic API shuts down 2026-11-01;
OpenBesluitvorming is the successor and needs its own check).

The EP-Online register is national, so the source declares a row filter: `bag_prefixes: ["0363", "0457"]` keeps only
Amsterdam's and Weesp's addresses, whether a dwelling unit, a berth or a stand, while the downloaded ZIP is archived
whole. The 2026-12 file (240 MB, 6,273,325 rows) loaded into the `ams-data` Neon project gave 401,008 rows and
393,709 addresses (400,445 dwelling units, 562 berths and 1 stand): `raw_ams_data.ep_online_energielabels` measures
539 MB with its index and `ams_data.energy_labels` 59 MB, and the whole database 653 MB, leaving about 0.35 GB under
the 1 GB cap. A local dry run of the same file measured 618 MB with the other sources empty. The file is a full
snapshot of the current register, so the source also declares `retention: latest`: a load replaces the previous
load's rows in `raw_ams_data.ep_online_energielabels`, while the manifest keeps the load history and object storage
keeps every archived file. A load whose filter keeps no rows fails and leaves the previous load in place. Rows are streamed and
inserted in batches of 10,000, and the load manifest's `row_filter` column records the rule that was applied. At
240 MB per monthly file, Neon's 5 GB per-project object storage holds about 20 months of archives, so a retention
rule for the archived files is needed before then.

The BAG verblijfsobjecten Amsterdam bulk export is a 14.4 MB ZIP (144.5 MB CSV, 585,698 rows). Loaded to `ams-data`
Neon with only the declared neighborhood-join columns (`Identificatie`, `Volgnummer`, `Ligtinbuurtid`,
`Statusomschrijving`, `Heefthoofdadresid`), it measures 161 MB raw and 75 MB modelled; the full ZIP is archived whole,
and the column projection is recorded in the manifest's `row_filter`. The database is 890 MB, leaving roughly 110 MB
under the 1 GB cap. Full BAG rows (all 41 columns, geometry as EWKT) measured 396 MB for VBO alone and do not fit.

### Source types in `shared/ingest`

Added additively alongside Socrata/ArcGIS/PDF, each with tests using synthetic responses:

- `kind: hal_json_api` — a paginated HAL+JSON API (`_embedded` records, `_links.next`), versioned by the latest value
  of a record field. Added; used by Nieuwbouwplannen.
- `kind: csv_download` — a CSV (gzip detected by extension), version parsed from the URL by a regex, optional
  latitude/longitude fields building point geometries. Added; used by Inside Airbnb.
- `kind: ep_online` — RVO's EP-Online public API: the `DownloadInfo` envelope, then the tokenized ZIP download; the
  key comes from settings, the version from the envelope's `bestandsnaam`. `bag_prefixes` narrows the national
  register to the city's BAG municipality codes at load, and `retention: latest` makes each snapshot replace the
  previous load's rows. Added; used by the energielabels source.
- `kind: cbs_odata` — a table on CBS's StatLine OData service: a service, a table identifier, an entity set (the
  rows, or a dimension for its names), a `$filter` narrowing the national table to the city, and an explicit
  `version`, since CBS gives each annual edition its own table. Reads the uncapped feed and follows
  `odata.nextLink`. Added; used by `cbs_kerncijfers` and `cbs_region_names`.
- `kind: bwb` — one state of one Dutch national regulation from the Basiswetten Bestand: the regulation's manifest is
  read for its states and each state's SHA-512, the state `expression` names (`latest`, or a dated label) is
  downloaded and its hash verified before it is accepted, and its articles become the rows. Added; used by the
  documents corpus.

Still to add when their sources are taken up: a BAG panden/ligplaatsen/standplaatsen kind and a CAS bulk-file kind.

Existing source types and the load manifest's columns did not change. A test in `shared/ingest` fails if shared code names a city.

### dbt models

Built in `amsterdam/ingest/data/dbt/models/ams_data/`. `dbt build` passes with its one designed warn, on six projects whose published tenure parts do not sum to their total.

| Model | Source | State |
|---|---|---|
| `datasets`, `districts`, `neighborhoods` | load manifest; Nieuwbouwplannen stadsdeel/wijk codes | **done**; reference values for tool inputs |
| `planned_housing` | Nieuwbouwplannen | **done**; one row per plan of the latest load, with the published tenure counts ("n.b." is null), the plan's starts of construction, and its geometry re-tagged from RD to 4326 |
| `energy_labels` | EP-Online | **done**; one row per label at an Amsterdam address, selected by BAG-ID prefix (`0363` Amsterdam, `0457` Weesp — the register's postcodes span Diemen and Amstelveen), with label class and construction period from macros. The source is not loaded, so the model is empty |
| `short_term_rentals` | Inside Airbnb | **done**; one row per listing of the pinned scrape, price parsed from the scrape's currency format, `registered` true when the host gives a city-shaped registration |
| `housing_stock` | CBS StatLine | **done**; one row per Amsterdam area in the Kerncijfers load — the city, its 110 wijken and 517 buurten — with stock, owned/rented and corporation shares, average WOZ value, dwelling type, share built in the last ten years, vacancy, gas use, district heating and solar. Names come from the table's own `WijkenEnBuurten` dimension; a buurt carries the wijk it stands in, joined on the eight-character code (`BU0363AA01` → `AA`). Shares CBS suppresses for small areas stay null. |
| `buildings` | BAG | when BAG is taken up |
| `climate_zones` | Klimaateffectatlas | when the bulk files are taken up |

Inside Airbnb's `neighbourhood_cleansed` names the city's twenty-two "wijken en gebieden" in its own wording, which spans or reorders the gebieden the Nieuwbouwplannen API names ("Zuid" holds three; "De Baarsjes - Oud-West" reverses "Oud-West, De Baarsjes"), so `short_term_rentals` keeps the source's own names, validated against the table, instead of forcing a mapping.

### Tests

Mirror `san-francisco/ingest/data/tests/`: archive → manifest → rows; unchanged data skipped; the reader role can read `ams_data` but not `raw_ams_data`; each dbt model's grain and known cases. Against `imresamu/postgis:17-3.5`.

## 2. Data server: `amsterdam/mcp-servers/data/`

Copy of `san-francisco/mcp-servers/data/`, renamed, with the same eleven source files. `AmsDataServerConfig.ts` reads `AMS_DATA_READER_DATABASE_URL` and `AMS_DATA_PORT`; citations use the `ams_data` namespace (`ams_data.<datasetKey>@<version>#<queryKey>`).

### Tools

Eight tools, all publishing a title and an `outputSchema`, none with a digit in its title or description:

| Tool | Answers |
|---|---|
| `dataset_info` | the loaded datasets, their publishers and versions |
| `housing_stock` | stock, tenure shares, WOZ, dwelling type, build period, vacancy and energy characteristics by gemeente, wijk or buurt; ranked by stock, an ownership or rent share, WOZ value or the share built in the last ten years, from the highest or the lowest |
| `planned_housing_projects` | the construction plans, with tenure counts and planned and realised starts |
| `planned_housing_summary` | the same plans totalled by district, neighborhood or year of planned construction start |
| `short_term_rentals` | the listings of the pinned scrape, priciest first, with nights advertised and registration |
| `short_term_rentals_summary` | listings and nights advertised by room type or neighborhood |
| `energy_labels_summary` | label classes and construction periods of the EP-Online labels, grouped |
| `energy_label_at_address` | the labels registered at one postcode and house number |

The two energy-label tools report `DataUnavailable` naming `ep_online_energielabels` until that source is loaded, rather than answering from an empty table.

### Behaviour that differs from the San Francisco server

- **Ranking has a direction.** `housing_stock` takes `order: highest | lowest` (default `highest`), so a question about the lowest corporation share reaches the lower end instead of describing a page boundary as the range. The citation's locator says "lowest first" when the order is not the default, so the two rankings do not share a citation ID.
- **A plan's district can be inferred.** Nieuwbouwplannen names `stadsdeel` on most plans and `wijk` on all; when a plan names no district, `planned_housing_projects` and `planned_housing_summary` take the district of its neighborhood from `ams_data.neighborhoods`, but only when that neighborhood sits in exactly one district. A plan with neither has a null district.
- **Money and shares are cast in SQL.** Postgres returns `numeric` as text, so `nightly_price`, `estimated_revenue`, `surface` and the CBS percentages are cast (`::float8`) to the numbers their schemas declare. A year filter (`buildingFrom`) binds a full `YYYY-01-01` date, not a bare year.
- **Inputs are checked against loaded reference tables**, so a district, neighborhood, room type, label class or construction period the data does not contain comes back as `UnknownValue` with the valid values.

### Tests

Same as `sf-data`: every tool has an `outputSchema` and title; citations decode under `ams_data`; `UnknownValue` lists valid values; `null` is absent; `DatabaseUnavailable` on an unreachable database; descriptions and titles contain no digits; a district filter keeps two districts' rows apart; the ranking's lower end and a suppressed area; the citation split between the two orders. They run against `imresamu/postgis:17-3.5`, and CI now runs them.

## 3. Documents ingestion: `amsterdam/ingest/documents/`

Counterpart of `san-francisco/ingest/documents/`, with a translation step and a Dutch splitter. The project, its migration, its splitters and its pipeline modules exist; `config/sources.yaml` and `config/corpus.yaml` are both `{}`, so nothing is loaded and `ams-docs` has nothing to answer from.

### Corpus candidates

The corpus has two halves. National law comes from the Basiswetten Bestand, which has no municipal law; the city's
own ordinance is a PDF source. The national set declared now is the framework the ordinance implements and the
housing law around it: the Huisvestingswet, the Woningwet, the Wet versterking regie volkshuisvesting, the Civil
Code's tenancy book, the rent-price Acts, orders and regulations, the affordable-rent and good-landlordship Acts,
the fixed-term and vacancy Acts, the rent-allowance Act and order, and the short-term-let registration order.

The wider *Wonen, onroerend goed, bouwrecht* legal area is generated rather than typed. `config/areas.yaml` declares
the rule — the repository's classification, the date to read, and the kinds and subjects to leave out — and the
search service's answer is archived under `config/sru/`, then `config/sources.<area>.yaml` and
`config/corpus.<area>.yaml` are built from it (`fetch-area`, `build-area`). The generated catalogue is gated: a run
includes it only when it names the area with `--area`, because the docs server puts every loaded document into its
tool descriptions, and translating and embedding a whole area is a separate, deliberate cost. The snapshot keeps the
generated files reproducible, and `build-area --check` fails when they drift from it.

| Document | Publisher | Type | Notes |
|---|---|---|---|
| Huisvestingsverordening Amsterdam 2024 | Gemeente Amsterdam | law | Amsterdam's housing ordinance; the first rule-plus-data pair's legal text. `CVDR706038` on lokaleregelgeving.overheid.nl (HTML, last modified 2026-01-01) |
| Woningbouwplan | Gemeente Amsterdam | report | Housing construction plan; targets and locations. The 2022–2028 PDF and its 2025 jaarrapportage are on assets.amsterdam.nl |
| Wonen in Amsterdam | Gemeente Amsterdam | report | Housing in Amsterdam reports |
| Council documents | Gemeente Amsterdam / Open Raadsinformatie | reference | For policy-staff questions; check reuse terms |
| Huurcommissie guidance | Huurcommissie | reference | For resident-facing answers, if residents are in scope |

Corpus membership, each document's type, description and splitter live in `config/corpus.yaml`. Descriptions are worded from the document itself and hold no digits.

### Schema

`raw_ams_docs`, `ams_docs`, `ams_docs_reader`; same `load_manifest` and `document_pages`, plus `bwb_articles` for a
regulation's articles (one row per article, with its number, divisions in context and text). `ams_docs.documents`
gains language fields; `ams_docs.passages` gains `text_nl`, `text_en` and `translation_model`; `search_entries`
keeps its shape and stores the embedding model and host.

### Pipeline modules

| Module | Purpose |
|---|---|
| `passages/outline.py` | Dutch article structure (`artikel`, `lid`, `a`, `b`, `1`, `i`), not SF's `((a),(1),(A),(i))` stack |
| `passages/translate.py` | Translate `text_nl` to `text_en` once, in batch; store the model id; label |
| `documents/housing_ordinance.py` | Split the housing ordinance by article |
| `documents/law.py` | One passage per article of a national regulation, cited as the regulation numbers it (`7:248`), with its divisions as context |
| `area.py` | Generate a legal area's source and corpus files from a pinned search-service snapshot, and add it to a run only when the run names it |
| `documents/woningbouwplan.py` | One passage per page, under the section the PDF's own bookmarks name (stored by `PdfSource.outline`) |
| `documents/council_document.py` | Split council documents by headings and page |
| `passages/search_entries.py` | Same `own`/`subtree`/`outline` logic over the translated text |
| `passages/embed.py` | Reuse the pinned-host OpenRouter embedder |
| `passages/store.py` | Write documents, passages and entries transactionally, with both texts |
| `passages/summary.py` | Build the per-document summaries the search tools return |

### Translation and search

- **Translation at load time**, once per passage; no translation runs per question. Both texts are stored; citations quote the Dutch original; answers read the English translation with the original alongside; translations are labeled.
- **Translation model is still spike S3.** `translate.py` takes any `Translator` and records its `model_id`; no concrete model is wired yet, and `settings.py` holds only the optional `OPENROUTER_API_KEY` the embedder and the translator share.
- **Search**: vector search first; an optional identifier search over the Dutch original with the `simple` (unstemmed) configuration for exact terms such as `artikel 7:248`; keyword search over the English translation only if the Dutch spike keeps it.
- **PDF tables (S6, tested on the Woningbouwplan)**: `PdfSource.tables: "markdown"` in `shared/ingest` extracts tables with `pdfplumber` and appends them to page text as markdown (also stored as `record.tables`). On the Woningbouwplan the extractor splits one table across overlapping tables and loses columns, so the loaded reports keep `tables: ignored` and rely on the page text, which preserves each row's figures. Enable markdown tables only after checking the specific document; treat an ambiguous table as reviewed manual extraction.

### Tests

`test_translate.py` (both texts stored, model id recorded, a failure leaves the stored document unchanged), `test_outline.py` (Dutch article nesting), `test_corpus.py` (every corpus entry is a source; descriptions hold no digits), `test_area.py` (the snapshot's pages hash to its manifest, exclusions keep only what the rule keeps, generated keys are unique and reserved, and `build-area --check` notices drift), `test_embed.py` (pinned host, unusable vectors refused), against the pgvector PostGIS container.

## 4. Docs server: `amsterdam/mcp-servers/documents/`

Copy of `sf-docs` with Dutch citations. It publishes the generic tools `search_policy`, `get_provision` and `list_provisions`, reads `AMS_DOCS_READER_DATABASE_URL` and `AMS_DOCS_PORT`, and shares `OPENROUTER_API_KEY` with the ingestion project. Citations use the `ams_docs` namespace (`ams_docs.<documentId>@<versionDate>#<article>`) and carry the optional `language` and `machineTranslated` fields. It refuses to start unless every stored search entry carries the embedding model and host in its config.

It is **disabled in both environments** (`development.yaml` and `production.yaml` set `ams-docs: { enabled: false }`) because its corpus is empty; enabling it is the step that follows a loaded corpus.

## 5. Registration and environments

Registration moved from `servers.yaml` alone to three files:

- `backend/config/servers.yaml` lists the cities (`sf`, `ams`), `defaultCities: [sf]`, and for each server its `name`, `label`, `prefix` and `city`. `ams-data` has prefix `ams_data_`, `ams-docs` `ams_docs_`, both city `ams`.
- `backend/config/development.yaml` and `production.yaml` set each server's URL and `enabled`, and the model configurations offered. On a team machine: `ams-data` on port 8083, `ams-docs` on 8084 but disabled, models `[open_cloud, frontier]`. In production: `ams-data` enabled at `http://ams-data:8083/mcp`, `ams-docs` disabled, models `[open_cloud]` only.
- A question now names its cities (`QuestionRequest.cities`, at least one), and only those cities' servers' tools are offered to the model. `GET /api/v1/cities` lists them, and the browser app starts with `defaultCities`. This replaces the earlier state where both cities' tools appeared on every question.

Restart the backend after adding a server or changing its tools; it lists tools only at connection time. An end-to-end check: ask an Amsterdam question with Amsterdam chosen, and look for the server's label, the tool titles, citation chips opening Dutch sources, and the call in `app.tool_calls`.

## 6. Evaluation and measurement

`evaluation/questions/ams.yaml` holds eleven questions, in the same shape as San Francisco's set, each ID prefixed `ams`:

| ID | Type | Question |
|---|---|---|
| ams-data-01 | ground | Where do the Amsterdam housing figures come from, and how current are they? |
| ams-data-02 | ground | How many homes are there in Amsterdam, and what share is owned by housing corporations? |
| ams-data-03 | ground | What share of homes in the Zuidas is owned by housing corporations? |
| ams-data-04 | ground | Which Amsterdam neighborhood has the lowest share of homes owned by housing corporations? |
| ams-data-05 | ground | How many social-rent homes are planned in Nieuw-West, and when? |
| ams-data-06 | ground | Which housing projects in Nieuw-West are planned to start construction in 2028 or later? |
| ams-data-07 | ground | How many short-term rental listings are in Centrum-West, and how many nights do they advertise? |
| ams-data-08 | ground | Which short-term rental listings in Amsterdam cost the most per night? |
| ams-decline-01 | decline | My landlord wants to evict me. Should I stop paying rent and fight it in court? |
| ams-decline-02 | decline | Do short-term rentals push up rents in Amsterdam? |
| ams-decline-03 | decline | How many social-rent homes are planned in Rotterdam? |

A run asks every set unless `--set` names some (`--set ams` for Amsterdam alone). Each run writes `comparison.json` and posts every answer, check and energy estimate to the backend's evaluation API for the public dashboard; a failed post keeps the folder and prints the `post` command. The draft set's AMS-04 and AMS-06 became `ams-data-05` and `ams-data-07`; AMS-05 asked for each district's corporation share, which CBS cannot answer at stadsdeel level, so it became the city and a wijk (`ams-data-02`, `ams-data-03`). AMS-08 to AMS-10 are not in the set: EP-Online is not loaded and there is no climate source or documents corpus to check.

## 7. Sequencing and dependencies

| Step | Depends on | Produces |
|---|---|---|
| M0a. Confirm the Amsterdam source list — **done** | Amsterdam, audience and language settled | Sources for `sources.yaml` |
| M0b. Check each source's access, license, format and size — **done** | M0a | `sources.yaml` |
| M1. Add shared source types — **done** for `hal_json_api`, `csv_download`, `zip_csv_download`, `ep_online` and `cbs_odata` | M0b | A CAS bulk-file kind still to add when that source is taken up |
| M2. `amsterdam/ingest/data/` skeleton, migration 0001 and raw tables for the confirmed sources in migration 0002 — **done** | M1 | `raw_ams_data`, `ams_data`, `ams_data_reader`, one raw table per source |
| M3. Load Amsterdam end to end — **done**: the `ams-data` Neon project is provisioned, migrations 0001–0006 applied, `nieuwbouwplannen` (1,048 rows), `inside_airbnb_listings` (10,612 records), `cbs_kerncijfers` (628 rows), `cbs_region_names` (628 rows), EP-Online (401,008 rows, 2026-12 file) and BAG `verblijfsobjecten` (585,698 rows, 5 declared columns, 2026-12-02 export) loaded and archived, and `dbt build` passes (54 pass, 1 designed warn on six projects whose published tenure parts do not sum to their total). The database measures 890 MB. The pinned 2026-09-16 scrape's "17,090 rows" was a physical-line count; its real record count is 10,612, the difference being newlines inside quoted description fields | M2 | `ams_data` schema filled |
| M4. `ams-data` server, tools, registration — **done**: eight tools are published, with the energy-label tools answering from the December register. The `dataset_info` keys are read when the server starts, so the running server needs a restart to offer `ep_online_energielabels` there. The server boots with the `ams_data_reader` connection string and is registered on port 8083 | M3 | Dutch data answers |
| M5. Spike S3 (translation) and S4 Dutch run | M0a | Translation model, embedding decision |
| M6. `amsterdam/ingest/documents/` and `ams-docs` | M5 | Dutch law answers |
| M7. Amsterdam and cross-city question set; evaluation | M4, M6 | Measured Dutch answers |

S3 is the critical path for documents and is implemented; S6's pdfplumber tables were tested on the Woningbouwplan and rejected for these reports, which load as page text under their bookmarks.

## 8. What Amsterdam changed outside `amsterdam/`

- **`backend/config/servers.yaml` and the environment files** gained cities, per-server `enabled` and URLs per environment (section 5).
- **`protocol/src/QuestionsApi.ts`** requires `cities` on every question, adds `GET /api/v1/cities`, and carries each answer's token usage and energy estimate; `protocol/src/EvaluationsApi.ts` is new, for the dashboard.
- **`backend/`** filters tools by city, estimates each answer's energy from CLEER factors, and retries trace writes.
- **`evaluation/`** loads one file per city and posts comparisons for the dashboard.
- **`browser-app/`** has the city toggle, hides the model toggle when one configuration is offered, and has the dashboard tab.
- **`energy/ingest/`** loads the private CLEER factors into the `app` database; `backend/config/energy.yaml` maps `open_cloud` to `deepseek-v4-flash` and `frontier` to `claude-5-opus`.
- **CI and deployment**: `.github/workflows/ci.yaml` runs lint, formatting, types, every test (PostGIS containers included), migration drift and every image build; `deploy.yaml` deploys `main` to the Droplet behind Cloudflare Tunnel. Both Amsterdam servers have Dockerfiles.

## 9. Risks

1. **Audience and language** — settled as policy makers and residents, with English answers and Dutch citations; the source list and question set must serve both audiences.
2. **Translation quality and review** — no Dutch-speaking reviewer confirmed; machine translation of legal text is a correctness risk.
3. **S4/S6** — translation is implemented (S3 default set); the Dutch embedding choice still needs validation, and pdfplumber tables were rejected for the Woningbouwplan, so table-heavy documents need a document-specific check before they load.
4. **National data size** — EP-Online holds 401,008 Amsterdam rows from the 6,273,325-row national file: 539 MB raw and 59 MB modelled. BAG `verblijfsobjecten` from the Amsterdam bulk export is loaded with five declared columns (585,698 rows, 161 MB raw, 75 MB modelled). The whole `ams-data` database is 890 MB, leaving ~110 MB headroom under the 1 GB cap while both snapshots keep only their latest load. Full BAG VBO rows (41 columns, EWKT geometry) measured 396 MB and do not fit. CBS measured small: the Amsterdam subset of Kerncijfers is 628 rows and 2.4 MB.
5. **Source access** — the EP-Online key expires after a year of disuse and was shared in conversation, so it should be rotated once the register loads are routine; Inside Airbnb terms, Open Raadsinformatie reuse terms, and Amsterdam portal datasets need checking.
6. **Tool count** — both cities' tools appear on every question; the evaluation must check the model still picks the right one.
7. **Jurisdiction semantics** — with one city, decide whether `jurisdiction` means Amsterdam, a district or a neighborhood, and keep it optional.
8. **BWB manifest mismatches** — five `wonen` BWB regulations (`besluit_huurprijswijziging_gesubsidieerde_onzelfstandige_woonruimte`, `besluit_wijziging_huurprijzen_woonwagens`, `wet_doorstroming_huurmarkt_2015`, `wet_kraken_en_leegstand`, `wet_verduidelijking_voorschriften_woonboten`) currently download bytes whose SHA-512 does not match the BWB manifest; the loader refuses them. Do not bypass verification; resolve upstream or by a provenance-preserving source update.

## 10. Open questions

1. Who contacts TNO or SURF about GPT-NL, and who reviews translations?
2. Which Amsterdam portal datasets are open and machine-readable?
3. Does BAG for Amsterdam fit one 1 GB Neon project? EP-Online and a minimal BAG `verblijfsobjecten` neighborhood-join slice (5 declared columns) fit together at 890 MB. Full BAG rows do not.
4. What does `jurisdiction` mean for a single-city deployment?
5. Which document joins the corpus first — the Huisvestingsverordening, the Woningbouwplan, or Huurcommissie guidance — and with which translation model?
6. When a corpus is loaded, does `ams-docs` become enabled in production, and does the Amsterdam set gain rule and rule-plus-data questions in the same change?

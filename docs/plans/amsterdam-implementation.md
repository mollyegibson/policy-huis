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
      pyproject.toml                       # package ams-docs-ingest, command ams-docs-ingest
      config/{sources.yaml,corpus.yaml,search.yaml}   # sources and corpus empty
      migrations/versions/0001_raw_ams_docs_and_ams_docs_schemas_and_the_.py
      src/ams_docs_ingest/{__init__.py,cli.py,settings.py,corpus.py}
      src/ams_docs_ingest/{housing_ordinance.py,woningbouwplan.py,council_document.py}
      src/ams_docs_ingest/passages/{outline.py,translate.py,search_entries.py,store.py,embed.py,summary.py}
      tests/{conftest.py,fixtures.py,test_corpus.py,test_outline.py,test_translate.py,test_search_entries.py,test_embed.py}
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

Access method, format, license, update frequency and size were checked at the publisher on 2026-11-17 and 2026-11-18. All four are configured in `config/sources.yaml`; raw tables are in migration `0002` for the first two, `0003` for EP-Online and `0004` for CBS.

| Source | Publisher | Access | Format | License | State |
|---|---|---|---|---|---|
| Woningbouwplannen Openbaar (Nieuwbouwplannen) | Gemeente Amsterdam (Datateam Stedelijke Ontwikkeling en Beheer) | DSO API, `api.data.amsterdam.nl/v1/nieuwbouwplannen/woningbouwplannen_openbaar`, open, paginated HAL+JSON | JSON; per-project counts by tenure (sociale huur, middeldure huur, vrije sector, …) with `stadsdeel`/`wijk` codes and geometry | Creative Commons, Naamsvermelding (CC-BY) | **Loaded**, 1,048 rows, `peildatum` is the version |
| Inside Airbnb Amsterdam | Inside Airbnb | bulk download, `data.insideairbnb.com/the-netherlands/north-holland/amsterdam/<date>/data/listings.csv.gz` | gzipped CSV; per-listing rows with latitude/longitude | CC-BY 4.0 | **Loaded**, the pinned 2026-09-16 scrape, 10,612 records |
| EP-Online energielabels | RVO | Public REST API, `public.ep-online.nl/api/v5/Mutatiebestand/DownloadInfo?fileType=csv&xmlVersion=4`, with an API key in the `Authorization` header (requested once at `epbdwebservices.rvo.nl`; expires after a year of disuse) | ZIP of one semicolon-CSV: every currently valid label in the Netherlands (6.3M rows), with postcode, BAG IDs, `Energieklasse`, `EnergieIndex`, bouwjaar and surface area; refreshed on the first of each month | Geen open licentie; the EP-Online webservicevoorwaarden govern | **Declared, not loaded**; the key is verified, the table is migrated, and storage is the blocker |
| CBS StatLine, Kerncijfers wijken en buurten 2025 | Centraal Bureau voor de Statistiek | OData: catalogue `opendata.cbs.nl/ODataCatalog/Tables`, rows from the uncapped feed `opendata.cbs.nl/ODataFeed/OData/86165NED/TypedDataSet`, names from the table's own `WijkenEnBuurten` dimension | JSON; one row per region with the housing figures (stock, tenure, WOZ, dwelling type, build period, vacancy, gas, district heating, solar) | CC BY 4.0 | **Loaded**: `cbs_kerncijfers` and `cbs_region_names`, 628 rows each, version 2025-01-01 |

The Amsterdam subset (`GM0363`/`WK0363`/`BU0363`) is 628 rows, 2.4 MB, in one response with no `nextLink`. CBS assigns each annual edition its own table identifier, so a new edition is a new table and version together. The standard `ODataApi` service caps a response at 10,000 cells, the feed does not; paths are case-sensitive.

The pinned Airbnb scrape's "17,090 rows" was a physical-line count; its real record count is 10,612, the difference being newlines inside quoted description fields.

Deferred until needed, with the reason: BAG (national, needs its own source kind and an Amsterdam filter — add when a question requires it), the dedicated CBS housing cube `86079NED` (city-level only, five dimension sets to look up; the Kerncijfers table already carries tenure and type per wijk and buurt), Klimaateffectatlas (Geopackage/Geotiff bulk files, CC-BY 4.0, no API), Open Raadsinformatie (the classic API shuts down 2026-11-01; OpenBesluitvorming is the successor and needs its own check).

One operational note on the EP-Online load: the monthly file holds 6.3M rows and the load pipeline materializes the parsed rows in memory, so ingesting it wants a machine with ample RAM and storage; a streaming refactor of `load.py` is the follow-up if that becomes a constraint.

### Source types in `shared/ingest`

Added additively alongside Socrata/ArcGIS/PDF, each with tests using synthetic responses:

- `kind: hal_json_api` — a paginated HAL+JSON API (`_embedded` records, `_links.next`), versioned by the latest value of a record field. Used by Nieuwbouwplannen.
- `kind: csv_download` — a CSV (gzip detected by extension), version parsed from the URL by a regex, optional latitude/longitude fields building point geometries. Used by Inside Airbnb.
- `kind: ep_online` — RVO's EP-Online public API: the `DownloadInfo` envelope, then the tokenized ZIP download; the key comes from settings, the version from the envelope's `bestandsnaam`. Used by the energielabels source.
- `kind: cbs_odata` — a table on CBS's StatLine OData service: a service, a table identifier, an entity set (the rows, or a dimension for its names), a `$filter` narrowing the national table to the city, and an explicit `version`, since CBS gives each annual edition its own table. Reads the uncapped feed and follows `odata.nextLink`. Used by `cbs_kerncijfers` and `cbs_region_names`.

The shared dbt macro `cbs_number.sql` parses CBS's number format and is used only by Amsterdam. Still to add when their sources are taken up: a BAG kind, a CAS bulk-file kind, and `law_xml` for the documents corpus later.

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

| Document | Publisher | Type | Notes |
|---|---|---|---|
| Huisvestingsverordening Amsterdam 2024 | Gemeente Amsterdam | law | Amsterdam's housing ordinance; the first rule-plus-data pair's legal text. `CVDR706038` on lokaleregelgeving.overheid.nl (HTML, last modified 2026-01-01) |
| Woningbouwplan | Gemeente Amsterdam | report | Housing construction plan; targets and locations. The 2022–2028 PDF and its 2025 jaarrapportage are on assets.amsterdam.nl |
| Wonen in Amsterdam | Gemeente Amsterdam | report | Housing in Amsterdam reports |
| Council documents | Gemeente Amsterdam / Open Raadsinformatie | reference | For policy-staff questions; check reuse terms |
| Huurcommissie guidance | Huurcommissie | reference | For resident-facing answers, if residents are in scope |

Corpus membership, each document's type, description and splitter live in `config/corpus.yaml`. Descriptions are worded from the document itself and hold no digits.

### Schema

`raw_ams_docs`, `ams_docs`, `ams_docs_reader`; same `load_manifest` and `document_pages`. `ams_docs.documents` gains language fields; `ams_docs.passages` gains `text_nl`, `text_en` and `translation_model`; `search_entries` keeps its shape and stores the embedding model and host.

### Pipeline modules

| Module | Purpose |
|---|---|
| `passages/outline.py` | Dutch article structure (`artikel`, `lid`, `a`, `b`, `1`, `i`), not SF's `((a),(1),(A),(i))` stack |
| `passages/translate.py` | Translate `text_nl` to `text_en` once, in batch, through a `Translator`; store the model id; label |
| `housing_ordinance.py` | Split the housing ordinance by article |
| `woningbouwplan.py` | Split the construction plan by its own headings |
| `council_document.py` | Split council documents by headings and page |
| `passages/search_entries.py` | Same `own`/`subtree`/`outline` logic over the translated text |
| `passages/embed.py` | Reuse the pinned-host OpenRouter embedder |
| `passages/store.py` | Write documents, passages and entries transactionally, with both texts |
| `passages/summary.py` | Build the per-document summaries the search tools return |

### Translation and search

- **Translation at load time**, once per passage; no translation runs per question. Both texts are stored; citations quote the Dutch original; answers read the English translation with the original alongside; translations are labeled.
- **Translation model is still spike S3.** `translate.py` takes any `Translator` and records its `model_id`; no concrete model is wired yet, and `settings.py` holds only the optional `OPENROUTER_API_KEY` the embedder and the translator share.
- **Search**: vector search first; an optional identifier search over the Dutch original with the `simple` (unstemmed) configuration for exact terms such as `artikel 7:248`; keyword search over the English translation only if the Dutch spike keeps it.
- **The embedding model and host are provisional.** `mcp-servers/documents/config/search.yaml` uses spike S4's San Francisco choice (`qwen/qwen3-embedding-4b` on `deepinfra`) with an Amsterdam query instruction; the Dutch run of S4 decides whether they suit Dutch text, and whether the stored entries embed the Dutch original or its English translation.
- **PDF tables**: spike S6 chooses the extractor for table-heavy Dutch PDFs; it has not been written yet.

### Tests

`test_translate.py` (both texts stored, model id recorded, a failure leaves the stored document unchanged), `test_outline.py` (Dutch article nesting), `test_corpus.py` (every corpus entry is a source; descriptions hold no digits), `test_embed.py` (pinned host, unusable vectors refused), `test_search_entries.py`, against the pgvector PostGIS container.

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
| M1. Add shared source types — **done** for `hal_json_api`, `csv_download`, `ep_online` and `cbs_odata` | M0b | BAG/CAS loaders still to add when those sources are taken up |
| M2. `amsterdam/ingest/data/` skeleton, migration 0001 and raw tables for the confirmed sources — **done** | M1 | `raw_ams_data`, `ams_data`, `ams_data_reader`, one raw table per source |
| M3. Load Amsterdam end to end — **done except EP-Online**: migrations 0001–0004 applied; `nieuwbouwplannen`, `inside_airbnb_listings`, `cbs_kerncijfers` and `cbs_region_names` loaded and archived; `dbt build` passes | M2 | `ams_data` schema filled |
| M4. `ams-data` server, tools, registration — **done**: eight tools, the loaded ones answering, the energy-label tools reporting the source as not loaded; registered as city `ams` on port 8083 | M3 | Dutch data answers |
| M5. Spike S3 (translation) and S4 Dutch run | M0a | Translation model, embedding decision. **Open**: S3 has no spike document, and S4's Dutch run has not been done |
| M6. `amsterdam/ingest/documents/` and `ams-docs` | M5 | Dutch law answers. **Open**: the pipeline exists, the corpus is empty |
| M7. Amsterdam and cross-city question set; evaluation | M4, M6 | Measured Dutch answers. **Partly done**: the eleven-question set exists and runs against `ams-data`; rule, rule-plus-data and climate questions wait on M5/M6 |

S3 is the critical path for documents; S6 is a risk for table-heavy Dutch PDFs.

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
3. **S3/S4/S6 open** — documents work is blocked until translation and embedding are decided, and S6 has no spike yet.
4. **National data size** — EP-Online's 6.3M rows exceed what the current load pipeline holds comfortably and may exceed one 1 GB Neon project; filter at download and measure before loading. CBS measured small: the Amsterdam subset of Kerncijfers is 628 rows and 2.4 MB.
5. **Source access** — the EP-Online key expires after a year of disuse and was shared in conversation, so it should be rotated once the register loads are routine; Inside Airbnb terms, Open Raadsinformatie reuse terms, and Amsterdam portal datasets need checking.
6. **No documents means no rule answers.** `ams-docs` is disabled and the corpus is empty, so Amsterdam questions about the ordinance or national rent law are declined rather than answered; the question set says so.
7. **Jurisdiction semantics** — `jurisdiction` stays optional; `ams_data` citations name a district or neighborhood when the source is scoped to one.
8. **CBS has no stadsdeel.** Stock is reported at gemeente, wijk and buurt only; a district-level stock question needs a gebied boundary source. Planned housing infers a district from its neighborhood, which covers that source but not stock.

## 10. Open questions

1. Who contacts TNO or SURF about GPT-NL, and who reviews translations?
2. Which Amsterdam portal datasets are open and machine-readable?
3. Do BAG and EP-Online for Amsterdam fit one 1 GB Neon project?
4. What does `jurisdiction` mean for a single-city deployment?
5. Which document joins the corpus first — the Huisvestingsverordening, the Woningbouwplan, or Huurcommissie guidance — and with which translation model?
6. When a corpus is loaded, does `ams-docs` become enabled in production, and does the Amsterdam set gain rule and rule-plus-data questions in the same change?

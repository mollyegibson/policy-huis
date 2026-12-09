# PolicyHuis: Amsterdam Implementation Plan

- **Status:** draft, for review. Scope settled on **Amsterdam**; the rest of the plan is open to revision.
- **Companions:** [Netherlands Ingestion and Tools Plan](./netherlands-ingestion.md) (the build plan this makes concrete), [Netherlands Scope](../team-discussions/2026-11-03-netherlands-scope.md) (the scope proposal), [San Francisco Plan](./sf-plan.md) (the patterns copied), [MVP Technical Plan](./mvp-technical-plan.md) (the shared architecture).

This plan turns the Netherlands build plan into a file-by-file implementation plan against the San Francisco code. Nothing under `amsterdam/` exists yet; every path below is planned.

## Settled scope

| Decision | Settled value | Note |
|---|---|---|
| Dutch city | **Amsterdam** | Reverses the scope proposal's preference for 2–3 mid-size municipalities |
| Users | Policy makers and residents | Settled with the scope; the project overview's framing |
| Answer language | English answers, Dutch sources | Dutch documents translated once at load; citations quote the Dutch original and label machine translation |
| Model | Existing open model, no training | GPT-NL remains a candidate if access, license and size check out |
| Data hosting | Free Neon plan, one project per part | `ams-data`, `ams-docs`, plus the shared `app` |
| Climate | Included | Building age and energy labels (BAG, EP-Online), heat and flood risk (Klimaateffectatlas) |
| Measurement | Accuracy, latency and energy per answer, compared with a frontier model | Dutch questions join the evaluation set |

**Settled with this document:** Amsterdam as the Dutch city, policy makers and residents as the users, and English answers with Dutch citations. The remaining choices (no model training; one Neon project per part) carry forward from the scope proposal. If the audience or language changes later, revisit the sources and questions before data collection.

## Target directory tree

```
amsterdam/
  ingest/
    data/                                  # Python + dbt, writes raw_ams_data / ams_data
      .env.example
      pyproject.toml                       # package ams-data-ingest
      alembic.ini
      config/sources.yaml
      migrations/env.py
      migrations/script.py.mako
      migrations/versions/0001_raw_ams_data_and_ams_data_schemas_and_the_.py
      dbt/{dbt_project.yml,profiles.yml,packages.yml,models/sources.yml}
      dbt/models/ams_data/*.sql
      dbt/models/ams_data/schema.yml
      dbt/macros/*.sql
      dbt/tests/*.sql
      src/ams_data_ingest/{__init__.py,cli.py,settings.py}
      tests/{conftest.py,fixtures.py,test_ingest.py,test_dbt.py}
    documents/                            # Python, writes raw_ams_docs / ams_docs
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
    data/                                 # TypeScript, reads ams_data
      .env.example
      package.json                         # @policyhuis/ams-data-server
      tsconfig.json
      src/{main.ts,Server.ts,AmsDataServerConfig.ts,Tools.ts,Handlers.ts,HousingRepo.ts,Citations.ts,Locators.ts,ToolErrors.ts,Params.ts,Formats.ts}
      test/{Server.test.ts,Citations.test.ts,Locators.test.ts,Params.test.ts,ToolErrors.test.ts,AmsDataServerConfig.test.ts,Tools.test.ts}
      test/fixtures/ams_data.sql
    documents/                            # TypeScript, reads ams_docs
      .env.example
      package.json                         # @policyhuis/ams-docs-server
      config/search.yaml
      tsconfig.json
      src/{main.ts,Server.ts,AmsDocsServerConfig.ts,Tools.ts,Handlers.ts,PassageRepo.ts,QueryEmbedder.ts,SearchConfig.ts,Citations.ts,ToolErrors.ts,Params.ts,Formats.ts}
      test/{Server.test.ts,Citations.test.ts,Params.test.ts,ToolErrors.test.ts,AmsDocsServerConfig.test.ts,Tools.test.ts}
      test/fixtures/ams_docs.sql
```

Root changes: add both server workspaces to `package.json` `workspaces`. `scripts/groups.ts` discovers `amsterdam` as a `yarn dev` group automatically; no script change.

## 1. Data ingestion: `amsterdam/ingest/data/`

Direct counterpart of `san-francisco/ingest/data/`, renamed.

| SF file | NL file | Changes |
|---|---|---|
| `src/sf_data_ingest/settings.py` | `src/ams_data_ingest/settings.py` | `RAW_SCHEMA = "raw_ams_data"`, `DBT_PROJECT`, `SOURCES_FILE`; settings `ams_data_database_url`, `ams_data_reader_password`, `neon_s3_*` |
| `src/sf_data_ingest/cli.py` | `src/ams_data_ingest/cli.py` | Same `ingest` / `dbt` subcommands; `ams-data-ingest ingest [sources…]` |
| `config/sources.yaml` | `config/sources.yaml` | Amsterdam sources; national sources declare their Amsterdam filter |
| `migrations/versions/0001_…py` | `migrations/versions/0001_…py` | `raw_ams_data`, `ams_data`, `ams_data_reader`; same `load_manifest` columns; one raw table per source key |
| `dbt/models/sf_data/*.sql` | `dbt/models/ams_data/*.sql` | Models designed from the loaded Amsterdam data |
| `dbt/macros/*` | `dbt/macros/*` | Amsterdam-specific classification rules, each with a test |

### Confirmed sources

Access method, format, license, update frequency and size were checked at the publisher on the dates in the table.
Seven sources are confirmed and configured in `amsterdam/ingest/data/config/sources.yaml`: raw tables for the first two
in migration `0002`, for EP-Online in `0003`, for CBS in `0004`, for BAG in `0006`, for the Gebieden register in
`0007` and for the Klimaateffectatlas in `0008`; migration `0005` adds the load manifest's `row_filter` column that
records each source's city filter. The BAG, EP-Online and Klimaateffectatlas licence values are verified in
[Source licences](../decisions/source-licences.md).

| Source | Publisher | Access | Format | License | Verified |
|---|---|---|---|---|---|
| Woningbouwplannen Openbaar (Nieuwbouwplannen) | Gemeente Amsterdam (Datateam Stedelijke Ontwikkeling en Beheer) | DSO API, `api.data.amsterdam.nl/v1/nieuwbouwplannen/woningbouwplannen_openbaar`, open, paginated HAL+JSON | JSON; per-project counts by tenure (sociale huur, middeldure huur, vrije sector, …) with `stadsdeel`/`wijk` codes and geometry | Creative Commons, Naamsvermelding (CC-BY) | Live, open, ~1.000 rows per page, `peildatum` is the version |
| Inside Airbnb Amsterdam | Inside Airbnb | bulk download, `data.insideairbnb.com/the-netherlands/north-holland/amsterdam/<date>/data/listings.csv.gz` | gzipped CSV; per-listing rows with latitude/longitude | CC-BY 4.0 | Live; the 2026-09-16 snapshot is pinned in `sources.yaml`. The bucket path changed from `the-amsterdam` to `the-netherlands`, which the old URL now refuses |
| EP-Online energielabels | RVO | Public REST API, `public.ep-online.nl/api/v5/Mutatiebestand/DownloadInfo?fileType=csv&xmlVersion=4`, with an API key in the `Authorization` header (requested once at `epbdwebservices.rvo.nl`; expires after a year of disuse) | ZIP of one semicolon-CSV: every currently valid label in the Netherlands (6.3M rows), with postcode, BAG IDs, `Energieklasse`, `EnergieIndex`, bouwjaar and surface area; refreshed on the first of each month | No open licence; the [EP-Online webservice terms](https://apikey.ep-online.nl/Home/TermsOfUse) allow free use but forbid bulk redistribution of individual-level records; indirect use is allowed | Key verified against the live API on 2026-11-17: the envelope named `v20261101_v4_csv.zip` and the download worked. The key is a secret, read from `EP_ONLINE_API_KEY` in this project's `.env`, never from a config file or the manifest. The monthly file is a full register snapshot despite the "Mutatiebestand" name; the `Totaalbestand` endpoints answer 404 on the public API. |
| CBS StatLine, Kerncijfers wijken en buurten 2025 | Centraal Bureau voor de Statistiek | OData: catalogue `opendata.cbs.nl/ODataCatalog/Tables`, rows from the uncapped feed `opendata.cbs.nl/ODataFeed/OData/86165NED/TypedDataSet`, names from the table's own `WijkenEnBuurten` dimension | JSON; one row per region with the housing figures (stock, tenure, WOZ, dwelling type, build period, vacancy, gas, district heating, solar) | CC BY 4.0 | Live on 2026-11-18: table `86165NED` is the current edition whose housing block is published. The standard `ODataApi` service caps a response at 10,000 cells, the feed does not; paths are case-sensitive. The Amsterdam subset (`GM0363`/`WK0363`/`BU0363`) is 628 rows, 2.4 MB, in one response with no `nextLink`. CBS assigns each annual edition its own table identifier, so a new edition is a new table and version together. |
| BAG verblijfsobjecten | Gemeente Amsterdam (Datateam Basis- en Kernregistraties) | Bulk export, `api.data.amsterdam.nl/bulk-data/csv/bag_v1_verblijfsobjecten_openbaar.csv.zip`, public | ZIP of one CSV; 585,698 verblijfsobjecten with identificatie, volgnummer, buurt id, status, hoofdadres id and other BAG fields | CC0 1.0 (national BAG; the [PDOK Atom feed](https://service.pdok.nl/lv/bag/atom/bag.xml) declares CC0 on every entry, and the Amsterdam DSO dataset declares no separate licence and calls it openbare data) | Live on 2026-12-02: the 14.4 MB ZIP unpacks to 144.5 MB CSV. Only the columns needed to join an energy-label address to its neighborhood are loaded, declared in config and recorded in the manifest; the full ZIP is archived. |
| Klimaateffectatlas buurtdashboard | Stichting Climate Adaptation Services (CAS) | Open WFS, `cas.cloud.sogelink.com/public/data/org/gws/YWFMLMWERURF/kea_public/wfs`, layer `kea_public:BD_buurtdashboard_20260312`, `CQL_FILTER=gemeentecode='GM0363'`, paged with `count`/`startIndex` | GeoJSON from `GetFeature`; one row per CBS buurt with the share of its area in each heat (PET), rain-flood and extreme-flood class, plus green, paving, shade, inhabitants and buildings | CC BY 4.0; attribution "Klimaateffectatlas, 2026" | Live on 2026-12-09: the layer holds 14,574 national buurten, 517 of them in Amsterdam (`GM0363`, 5.4 MB). The version is the date in the layer name (`20260312`), so a new layer is a new version. The heat and rain classes are published as fractions and the extreme-flood classes as percentages; all are loaded as published and expressed as percentages in the model. The WFS service is the official open download; the email-request bulk form is not used. |

Documents: the consolidated Huisvestingsverordening Amsterdam 2024 is `CVDR706038` on lokaleregelgeving.overheid.nl
(HTML, `DCTERMS.modified` version, `kind: html`, loaded as `document_pages` and split as a law by article). The gmb-*
besluiten PDFs on zoek.officielebekendmakingen.nl download directly. The Woningbouwplan 2022-2028 PDF (Gemeente
Amsterdam, 31 January 2023) and its 2025 jaarrapportage (17 February 2026) are published on openresearch.amsterdam;
both are loaded into `ams-docs` as reports, with their printed Dutch dates as versions and their own PDF bookmarks as
page sections. These join the documents corpus via the documents pipeline, not `sources.yaml`.

Deferred until needed, with the reason: the rest of BAG beyond the minimal verblijfsobject neighborhood mapping
(panden, nummeraanduidingen and the full attribute set — the Amsterdam bulk export is used for the slice that fits;
full BAG is too large for the 1 GB cap; see the [Storage Options Survey](./storage-options.md)), the dedicated CBS housing cube `86079NED` (city-level only, five dimension
sets to look up; the Kerncijfers table already carries tenure and type per wijk and buurt), and Open Raadsinformatie
(the classic API shuts down 2026-11-01; OpenBesluitvorming is the successor and needs its own check).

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

Still to add when their sources are taken up: a BAG panden/ligplaatsen/standplaatsen kind. The Klimaateffectatlas is
read with the new `kind: wfs`: an OGC Web Feature Service layer requested as GeoJSON in WGS84, narrowed by a CQL
filter, paged with `count` and `startIndex`, versioned by the date in the layer name, and projected to the declared
fields while the downloaded GeoJSON is archived whole. Added; used by `klimaateffectatlas_buurten`.

Existing source types and the load manifest's columns did not change. A test in `shared/ingest` fails if shared code
names a city.

### Candidate dbt models

Design from the loaded data; each model suggests a list tool and a summary tool. Built first, in
`amsterdam/ingest/data/dbt/models/ams_data/`, are the models of the confirmed sources — **done**:

| Model | Source | Status |
|---|---|---|
| `datasets`, `districts`, `neighborhoods` | load manifest; Nieuwbouwplannen stadsdeel/wijk codes | **done**; reference values for tool inputs |
| `planned_housing` | Nieuwbouwplannen | **done**; one row per plan of the latest load, with the published tenure counts ("n.b." is null), the plan's starts of construction, and its geometry re-tagged from RD to 4326 |
| `energy_labels` | EP-Online | **done**; one row per label at an Amsterdam address, selected by BAG-ID prefix (`0363` Amsterdam, `0457` Weesp — the register's postcodes span Diemen and Amstelveen), with label class and construction period from macros |
| `short_term_rentals` | Inside Airbnb | **done**; one row per listing of the pinned scrape, price parsed from the scrape's currency format, `registered` true when the host gives a city-shaped registration |
| `housing_stock` | CBS StatLine | **done**; one row per Amsterdam area in the Kerncijfers load — the city, its 110 wijken and 517 buurten — with stock, owned/rented and corporation shares, average WOZ value, dwelling type, share built in the last ten years, vacancy, gas use, district heating and solar. Names come from the table's own `WijkenEnBuurten` dimension; a buurt carries the wijk it stands in, joined on the eight-character code (`BU0363AA01` → `AA`). Shares CBS suppresses for small areas stay null. A level's areas can be listed from either end of a measure, so a question about the lowest share is answerable and not only the highest. |
| `climate_buurten` | Klimaateffectatlas | **done**; one row per Amsterdam buurt in the latest buurtdashboard layer — its inhabitants and buildings, the share of its area in each heat, rain-flood and extreme-flood class, and green, paving and shade. The atlas publishes heat and rain as fractions of the buurt and the extreme-flood classes as percentages; the model expresses all of them as percentages and keeps a class the atlas leaves empty null. A publisher naming quirk: the WFS field names carry `mm` (`perc5_10mm`) where the atlas documents the rain classes in centimetres, so the model names the classes in centimetres. `buurt_code` is the four-character tail of the CBS code (`BU0363AA01` → `AA01`), which is the code the city's own registers and the planned housing use. |
| `buildings` | BAG | when BAG is taken up |

Inside Airbnb's `neighbourhood_cleansed` names the city's twenty-two "wijken en gebieden" in its own wording,
which spans or reorders the gebieden the Nieuwbouwplannen API names ("Zuid" holds three; "De Baarsjes -
Oud-West" reverses "Oud-West, De Baarsjes"), so `short_term_rentals` keeps the source's own names, validated
against the table, instead of forcing a mapping.

### Tests

Mirror `san-francisco/ingest/data/tests/`: archive → manifest → rows; unchanged data skipped; the reader role can read `ams_data` but not `raw_ams_data`; each dbt model's grain and known cases. Against `imresamu/postgis:17-3.5`.

## 2. Data server: `amsterdam/mcp-servers/data/`

Copy of `san-francisco/mcp-servers/data/`, renamed.

| SF file | NL file | Changes |
|---|---|---|
| `SfDataServerConfig.ts` | `AmsDataServerConfig.ts` | `AmsDataEnv`; `AMS_DATA_READER_DATABASE_URL`, `AMS_DATA_PORT` |
| `Tools.ts` | `Tools.ts` | Amsterdam tool names, schemas, descriptions; no prefix |
| `HousingRepo.ts` | `HousingRepo.ts` | SQL over `ams_data`; district/neighborhood parameters |
| `Handlers.ts` | `Handlers.ts` | Input checks against loaded reference tables |
| `Citations.ts` | `Citations.ts` | `NAMESPACE = "ams_data"`; `ams_data.<datasetKey>@<version>#<queryKey>` |
| `Locators.ts` | `Locators.ts` | Amsterdam locator wording, built from parameters only |
| `ToolErrors.ts`, `Params.ts`, `Formats.ts` | same names | Copied verbatim, owned by NL from then on |
| `Server.ts`, `main.ts` | same | Same MCP-over-HTTP wiring |

### Tools follow the data

Each dbt model suggests a list tool and a summary tool; the questions decide which are worth having. Inputs are validated against loaded reference tables (district and neighborhood codes, statuses, labels), so new values in a source need no contract change. Every tool publishes a title and an `outputSchema`, and every description and title holds no digit.

### Contract additions (additive)

- `protocol/src/Citation.ts`: optional `jurisdiction` (Amsterdam, or a district for a district-scoped source) and `language` / `machineTranslated` — **done**: all three are `optional(NullOr(…))`, so citations without them still decode and every existing fixture stays valid.
- `backend/src/loop/ToolResults.ts`: the `ServerCitation` schema gains the same optional fields and passes them through — **done**: `toCitation` now forwards them, so the ams-docs citations' `language: "nl"` and `machineTranslated` reach the browser app instead of being dropped.
- `backend/config/servers.yaml`:
  ```yaml
  - name: ams-data
    label: Amsterdam Data
    url: http://localhost:8083/mcp
    prefix: ams_data_
  ```

With one city, `jurisdiction` is optional rather than required; a district (`stadsdeel`) or neighborhood (`wijk`) is the natural value when a source is district-scoped.

### Tests

Same as `sf-data`: every tool has an `outputSchema` and title; citations decode under `ams_data`; `UnknownValue` lists valid values; `null` is absent; `DatabaseUnavailable` on an unreachable database; descriptions and titles contain no digits. Add a test that a district filter keeps two districts' rows apart in one result.

## 3. Documents ingestion: `amsterdam/ingest/documents/`

Counterpart of `san-francisco/ingest/documents/`, with a translation step and a Dutch splitter.

### Corpus candidates

The corpus has two halves. National law comes from the Basiswetten Bestand, which has no municipal law; the city's
own ordinance is a PDF source. The national set declared now is the framework the ordinance implements and the
housing law around it: the Huisvestingswet, the Woningwet, the Wet versterking regie volkshuisvesting, the Civil
Code's tenancy book, the rent-price Acts, orders and regulations, the affordable-rent and good-landlordship Acts,
the fixed-term and vacancy Acts, the rent-allowance Act and order, the short-term-let registration order, and the
Building Decree (`Besluit bouwwerken leefomgeving`), which carries the renovation energy-performance rules the
climate question asks about. The Building Decree is a national order under the Omgevingswet, so the Bestand serves
its current state and verifies its hash like any other regulation.

The wider *Wonen, onroerend goed, bouwrecht* legal area is generated rather than typed. `config/areas.yaml` declares
the rule — the repository's classification, the date to read, and the kinds and subjects to leave out — and the
search service's answer is archived under `config/sru/`, then `config/sources.<area>.yaml` and
`config/corpus.<area>.yaml` are built from it (`fetch-area`, `build-area`). The generated catalogue is gated: a run
includes it only when it names the area with `--area`, because the docs server puts every loaded document into its
tool descriptions, and translating and embedding a whole area is a separate, deliberate cost. The snapshot keeps the
generated files reproducible, and `build-area --check` fails when they drift from it.

| Document | Publisher | Type | Notes |
|---|---|---|---|
| Huisvestingsverordening Amsterdam 2024 | Gemeente Amsterdam | law | Amsterdam's housing ordinance; the first rule-plus-data pair's legal text |
| Besluit bouwwerken leefomgeving | Binnenlandse Zaken en Koninkrijksrelaties | law | The national building decree; its renovation chapter sets the energy performance a renovated building must meet |
| Woningbouwplan | Gemeente Amsterdam | report | Housing construction plan; targets and locations |
| Wonen in Amsterdam | Gemeente Amsterdam | report | Housing in Amsterdam reports; OpenResearch factsheets are CC BY-NC-SA (attribution, non-commercial, share-alike), including the WiA 2025 woningmarkt factsheet (`https://openresearch.amsterdam/nl/page/135067/factsheet-wonen-in-amsterdam-wia-2025-%E2%80%93-woningmarkt`). Do not load until a project decision confirms NC/SA-compatible use for PolicyHuis ingest/display and that decision is recorded in-repo (scope, attribution, distribution terms). |
| Council documents | Gemeente Amsterdam / Open Raadsinformatie | reference | For policy-staff questions; check reuse terms |
| Beleidsboek Woningwaardering zelfstandige/onzelfstandige woonruimte | Huurcommissie | reference | Loaded (juli 2026, CC0 site terms); versioned PDFs split by numbered headings/bijlagen; dense bijlage tables lossy in plain text |

**Recommended next actions (Wonen in Amsterdam, human):**

1. Review and confirm the draft decision in `docs/decisions/wonen-in-amsterdam-license.md` (project-owner confirmation, non-commercial use, attribution, and share-alike handling for distributed excerpts/adaptations). Record confirmer/date before any load.
2. If NC/SA is not compatible, request a CC BY 4.0 copy or written permission from O&S/Gemeente Amsterdam (WiA publication owner) for the specific factsheet(s).
3. After a recorded clearance/decision: pilot one declared factsheet (archive raw PDF, manifest row/hash, smoke-test extraction/splitting, measure pages/embedding cost), then load as `report`/`reference` in `ams-docs` with clear attribution and recorded license terms.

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
| `housing_ordinance.py` | Split the housing ordinance by article |
| `law.py` | One passage per article of a national regulation, cited as the regulation numbers it (`7:248`), with its divisions as context |
| `huurcommissie_beleidsboek.py` | Split a Huurcommissie beleidsboek by numbered headings and bijlagen, skipping TOC/table-row noise |
| `area.py` | Generate a legal area's source and corpus files from a pinned search-service snapshot, and add it to a run only when the run names it |
| `documents/woningbouwplan.py` | One passage per page, under the section the PDF's own bookmarks name (stored by `PdfSource.outline`) |
| `documents/council_document.py` | Split council documents by headings and page |
| `passages/search_entries.py` | Same `own`/`subtree`/`outline` logic over the translated text |
| `passages/embed.py` | Reuse the pinned-host OpenRouter embedder |
| `passages/store.py` | Write documents, passages and entries transactionally, with both texts |

### Translation and search

- **Translation at load time**, once per passage; no translation runs per question. Both texts are stored; citations quote the Dutch original; answers read the English translation with the original alongside; translations are labeled.
- **Translation model** is spike S3: model, license, and whether to embed the Dutch original or the English translation. Store both and record the model id.
- **Search**: vector search first; an optional identifier search over the Dutch original with the `simple` (unstemmed) configuration for exact terms such as `artikel 7:248`; keyword search over the English translation only if the Dutch spike keeps it.
- **PDF tables (S6, tested on the Woningbouwplan)**: `PdfSource.tables: "markdown"` in `shared/ingest` extracts tables with `pdfplumber` and appends them to page text as markdown (also stored as `record.tables`). On the Woningbouwplan the extractor splits one table across overlapping tables and loses columns, so the loaded reports keep `tables: ignored` and rely on the page text, which preserves each row's figures. Enable markdown tables only after checking the specific document; treat an ambiguous table as reviewed manual extraction.

### Tests

`test_translate.py` (both texts stored, model id recorded, a failure leaves the stored document unchanged), `test_outline.py` (Dutch article nesting), `test_corpus.py` (every corpus entry is a source; descriptions hold no digits), `test_area.py` (the snapshot's pages hash to its manifest, exclusions keep only what the rule keeps, generated keys are unique and reserved, and `build-area --check` notices drift), `test_embed.py` (pinned host, unusable vectors refused), against the pgvector PostGIS container.

## 4. Docs server: `amsterdam/mcp-servers/documents/`

Copy of `sf-docs` with Dutch tools and citations.

| SF file | NL file | Changes |
|---|---|---|
| `SfDocsServerConfig.ts` | `AmsDocsServerConfig.ts` | `AMS_DOCS_READER_DATABASE_URL`, `AMS_DOCS_PORT`, `OPENROUTER_API_KEY` |
| `Tools.ts` | `Tools.ts` | `search_policy`, `get_article`, `list_articles` (or keep `get_provision`/`list_provisions` if the names stay generic) |
| `PassageRepo.ts` | `PassageRepo.ts` | SQL over `ams_docs`; returns both texts |
| `Citations.ts` | `Citations.ts` | `NAMESPACE = "ams_docs"`; `ams_docs.<documentId>@<versionDate>#<article>`; add `language` / `machineTranslated`; locator as `artikel 7:248` |
| `QueryEmbedder.ts`, `SearchConfig.ts` | same | Dutch/multilingual model and pinned host |
| `Server.ts` | same | Startup check that the stored embedding model and host match |

## 5. Registration with the agent

1. Add `ams-data` and `ams-docs` to `backend/config/servers.yaml` with prefixes `ams_data_` and `ams_docs_`, labels `Amsterdam Data` and `Amsterdam Documents`, and URLs on ports 8083 and 8084 — **done**; each server reads its port from `AMS_DATA_PORT` / `AMS_DOCS_PORT` in its own `.env`.
2. `yarn dev --include amsterdam` works once the workspaces exist; update the README's running instructions.
3. Restart the backend after adding a server or changing its tools; it lists tools only at connection time. The two servers are registered and answer from their loaded schemas: `ams-data` publishes its tools, and `ams-docs` searches the documents in `ams_docs`; a document added to the corpus appears in the docs tools' descriptions only after the server is restarted.
4. End-to-end check: ask a Dutch question; lookups show the server's label and titles; citation chips open Dutch sources; `app.tool_calls` records the calls.

## 6. Sequencing and dependencies

| Step | Depends on | Produces |
|---|---|---|
| M0a. Confirm the Amsterdam source list — **done** | Amsterdam, audience and language settled | Sources for `sources.yaml` |
| M0b. Check each source's access, license, format and size — **done** | M0a | `sources.yaml` |
| M1. Add shared source types — **done** for `hal_json_api`, `csv_download`, `zip_csv_download`, `ep_online`, `cbs_odata` and `wfs` | M0b | A source kind per confirmed access method |
| M2. `amsterdam/ingest/data/` skeleton, migration 0001 and raw tables for the confirmed sources in migration 0002 — **done** | M1 | `raw_ams_data`, `ams_data`, `ams_data_reader`, one raw table per source |
| M3. Load Amsterdam end to end — **done**: the `ams-data` Neon project is provisioned, migrations 0001–0008 applied, `nieuwbouwplannen` (1,048 rows), `inside_airbnb_listings` (10,612 records), `cbs_kerncijfers` (628 rows), `cbs_region_names` (628 rows), EP-Online (401,008 rows, 2026-12 file), BAG `verblijfsobjecten` (585,698 rows, 5 declared columns, 2026-12-02 export) and `klimaateffectatlas_buurten` (517 rows, projected fields, 2026-03-12 layer) loaded and archived, and `dbt build` passes (70 pass, 1 designed warn on six projects whose published tenure parts do not sum to their total). The database measures 894 MB. The pinned 2026-09-16 scrape's "17,090 rows" was a physical-line count; its real record count is 10,612, the difference being newlines inside quoted description fields | M2 | `ams_data` schema filled |
| M4. `ams-data` server, tools, registration — **done**: ten tools are published, with the energy-label tools answering from the December register and the climate tools joining planned housing to the atlas by buurt code. The `dataset_info` keys are read when the server starts, so the running server needs a restart to offer a newly loaded dataset there. The server boots with the `ams_data_reader` connection string and is registered on port 8083 | M3 | Dutch data answers |
| M5. Spike S3 (translation) and S4 Dutch run | M0a | Translation model, embedding decision |
| M6. `amsterdam/ingest/documents/` and `ams-docs` — **done**: the national law corpus, the Amsterdam ordinance, the Woningbouwplan and its annual report, the two Huurcommissie policy books and the curated OpenBesluitvorming council documents are loaded, with the Building Decree added for the renovation energy-performance question. `ams-docs` holds 55 documents and 3,047 passages and measures 75 MB, leaving room under the 1 GB cap | M5 | Dutch law answers |
| M7. Amsterdam and cross-city question set; evaluation | M4, M6 | Measured Dutch answers |

S3 is the critical path for documents and is implemented; S6's pdfplumber tables were tested on the Woningbouwplan and rejected for these reports, which load as page text under their bookmarks.

## 7. Draft questions

Amsterdam's questions are `AMS-01` to `AMS-10` in the [Netherlands Ingestion and Tools Plan](./netherlands-ingestion.md#draft-questions), pending research-team confirmation. With Amsterdam settled they stand as drafted:

- **Rule:** social-rent eligibility under the 2024 housing ordinance; permit to split an apartment; national rent law before and after July 2024.
- **Ground:** social-rent homes planned in Nieuw-West; share of homes owned by housing corporations by district; short-term rental listings in Centrum.
- **Rule + data:** on track for the social-rent construction share.
- **Climate:** energy label E or worse and building age by neighborhood; heat and flood risk on planned housing; renovation energy-performance rules.

Cross-city: how Amsterdam and San Francisco each decide affordable-housing eligibility, and which requires more affordable units and how that is enforced. These are the hardest type: different concepts, income definitions and languages.

Declines: causation; individual legal advice (refer to the Huurcommissie); unit-level Amsterdam rents; rent precision for a specific apartment; "people evicted" reported as notices filed.

## 8. What does not change

- `backend/` agent loop, system prompt and trace store: no city-specific code.
- `browser-app/`: no code change for Dutch data; Dutch originals beside translations is a follow-up.
- `protocol/`: only additive optional citation fields.
- `shared/node-config/`: unchanged.
- `scripts/dev.ts` and `groups.ts`: unchanged.

## 9. Risks

1. **Audience and language** — settled as policy makers and residents, with English answers and Dutch citations; the source list and question set must serve both audiences.
2. **Translation quality and review** — no Dutch-speaking reviewer confirmed; machine translation of legal text is a correctness risk.
3. **S4/S6** — translation is implemented (S3 default set); the Dutch embedding choice still needs validation, and pdfplumber tables were rejected for the Woningbouwplan, so table-heavy documents need a document-specific check before they load.
4. **National data size** — EP-Online holds 401,008 Amsterdam rows from the 6,273,325-row national file: 539 MB raw and 59 MB modelled. BAG `verblijfsobjecten` from the Amsterdam bulk export is loaded with five declared columns (585,698 rows, 161 MB raw, 75 MB modelled). The whole `ams-data` database is 890 MB, leaving ~110 MB headroom under the 1 GB cap while both snapshots keep only their latest load. Full BAG VBO rows (41 columns, EWKT geometry) measured 396 MB and do not fit. CBS measured small: the Amsterdam subset of Kerncijfers is 628 rows and 2.4 MB.
5. **Source access** — the EP-Online key expires after a year of disuse and was shared in conversation, so it should be rotated once the register loads are routine; Inside Airbnb terms, Open Raadsinformatie reuse terms, and Amsterdam portal datasets need checking.
6. **Tool count** — both cities' tools appear on every question; the evaluation must check the model still picks the right one.
7. **Jurisdiction semantics** — with one city, decide whether `jurisdiction` means Amsterdam, a district or a neighborhood, and keep it optional.
8. **BWB manifest mismatches** — five `wonen` BWB regulations (`besluit_huurprijswijziging_gesubsidieerde_onzelfstandige_woonruimte`, `besluit_wijziging_huurprijzen_woonwagens`, `wet_doorstroming_huurmarkt_2015`, `wet_kraken_en_leegstand`, `wet_verduidelijking_voorschriften_woonboten`) are excluded from the generated area in `config/areas.yaml` (`exclude.bwb_ids`). The repository's manifests publish a `hashcode` and `size` that do not match the state files it serves: the manifest says 1.6-3.5 KB while the repository serves 8.6-32.9 KB, and the SHA-512 mismatches for every state, including both states of `BWBR0037891`. The same stale metadata is returned by the repository's `/xml/` result endpoint, so no publisher hash verifies these files; the loader refuses them, naming the byte-count disagreement. The other 14 `wonen` regulations verify and load. `BWBR0006657` uses `<enig-artikel>` instead of `<artikel>`; the parser now reads that as article 1, so its only remaining blocker is the manifest. Do not bypass verification: re-add the five to `areas.yaml` only after KOOP republishes matching manifests, or load them from a source that publishes a verifiable hash.

## 10. Open questions

1. Who contacts TNO or SURF about GPT-NL, and who reviews translations?
2. Which Amsterdam portal datasets are open and machine-readable?
3. Does BAG for Amsterdam fit one 1 GB Neon project? EP-Online and a minimal BAG `verblijfsobjecten` neighborhood-join slice (5 declared columns) fit together at 890 MB. Full BAG rows do not.
4. What does `jurisdiction` mean for a single-city deployment?
5. CBS reports housing at wijk and buurt only, with no stadsdeel, so district-level stock questions stay with the planned-housing tool until a gebied boundary source is taken up.

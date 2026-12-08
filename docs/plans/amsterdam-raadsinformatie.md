# Amsterdam Raadsinformatie (OpenBesluitvorming)

Draft, December 3, 2026. This plan covers loading selected Amsterdam council documents into `ams-docs` through OpenBesluitvorming, the successor to Open Raadsinformatie.

## Status

**License evidence found; record confirmation before load.** The data.overheid.nl dataset registration for OpenBesluitvorming.nl lists license **CC-0 (1.0)** (Open State Foundation, status Beschikbaar, updated 2022-04-07): `https://data.overheid.nl/dataset/openbesluitvorming-nl`. Before loading, record this license evidence in the pilot config/manifest and confirm it covers the current OpenBesluitvorming API/entities/PDF downloads used by the pilot.

## Why a curated selection

The [Amsterdam implementation plan](./amsterdam-implementation.md) lists council documents as a reference corpus candidate for policy-staff questions, with reuse terms to check. OpenBesluitvorming exposes a large public corpus; loading it wholesale would create volume, translation/embedding cost, and tool-description noise. Load a small, declared, housing-related slice (curated, not bulk).

## Source

- **Service:** [OpenBesluitvorming](https://openbesluitvorming.nl) (`ontola/openbesluitvorming`), successor to Open Raadsinformatie Classic.
- **API:** public, read-only, no authentication; `/api/search`, `/api/entities/{id}`, `/api/entities/{id}/pdf`, `/api/export/snapshot|changes`, `/api/sources`.
- **Amsterdam coverage:** `amsterdam` (gemeente) plus stadsdelen/Weesp source keys, all `notubiz`.
- **Operational constraints:** 60 units/minute; prefer bulk export for harvesting; original-file downloads are on demand, cached/revalidated, backed off on 429/503; bulk download arrangements required above the documented threshold.

## Reuse and provenance

- **License (evidence):** data.overheid.nl lists “OpenBesluitvorming.nl” as **CC-0 (1.0)** (`http://creativecommons.org/publicdomain/zero/1.0/deed.nl`), data owner Open State Foundation (Overig), source `https://data.overheid.nl/dataset/openbesluitvorming-nl` (checked 2026-12-07). CC0 permits reuse, including commercial and non-commercial use, without attribution requirement; PolicyHuis will still cite source URLs/entities for provenance.
- **Scope to confirm before load:** the registration is from 2022-04-07 while the service has evolved; confirm the CC0 statement applies to the current API responses and original-file downloads used by the pilot, and respect OpenBesluitvorming's operational download rules.
- **Media caution:** prefer text entities and PDF/document downloads. As general Rijksoverheid copyright guidance notes, photos/videos are almost never reusable and images only sometimes (`https://www.rijksoverheid.nl/service/copyright`); do not ingest images/video from OB unless their license is explicitly clear per item.
- **Underlying documents:** council documents are public government records; keep source/attribution metadata per document (municipality, entity ID, source URL) in manifest and citations.
- Every loaded artifact must follow PolicyHuis provenance rules: archive raw bytes/responses in object storage, record SHA-256 and manifest row, and make selection/config auditable.

## Selection

Use a **pinned, declared list** of entity IDs in config, not a live search query. Live search results change over time; pinned IDs are reproducible.

Initial slice: housing-relevant Amsterdam documents/motions/minutes with stable PDF/download URLs. Each entry records:

```yaml
terms_confirmation:
  status: evidence_found # record confirmer/date before load
  confirmed_by: null
  confirmed_at: null
  reference: "https://data.overheid.nl/dataset/openbesluitvorming-nl"
  license: "CC-0 (1.0)"
  scope: "Ingest selected Amsterdam council PDFs/metadata from OpenBesluitvorming into PolicyHuis corpus with citation/attribution."
  license: "CC-0 (1.0)"

documents:
  - entity_id: "document:notubiz:gemeente:amsterdam:..."
    entity_type: Document
    why: "Housing policy motion/report relevant to affordable housing supply."
    document_id: ams_council_<short-slug>
```

`why` is a declared curation choice; it contains no digits. `document_id` is the stable corpus identifier.

## Ingestion

1. **Fetch metadata:** `GET /api/entities/{entity_id}`. Archive the raw JSON response.
2. **Fetch content:** download `pdfUrl`/`downloadUrl` on demand. Archive raw PDF bytes.
3. **Manifest:** record entity ID, source URL, fetch time, archive SHA-256, selection rationale, and loader commit.
4. **Raw load:** extract PDF pages into `raw_ams_docs.document_pages` (reuse existing PDF path). Add an entity-metadata raw table only if needed.
5. **Passage build:** use `council_document_pages` (one passage per page) unless a heading splitter is verified for the document; smoke-test extraction quality before adding to corpus.
6. **Corpus:** add `document_type: reference` or `report` entries with descriptions worded from the document and no digits.

## Checks before load

1. Record license/terms evidence in-repo/config.
2. Confirm OB entity fields for stable versioning (published/modified date) and citation URL.
3. Smoke-test one entity: fetch/archive, PDF extraction, splitter quality, citation.
4. Measure pages/passages and translation/embedding cost before loading Neon.

## Implementation

1. Add config file and schema validation (`config/openbesluitvorming.yaml`).
2. Add a small OB fetch/archive module in `amsterdam/ingest/documents/src/ams_docs_ingest/openbesluitvorming.py`.
3. Smoke-test one document end-to-end locally/against DB.
4. Load the selected slice to Neon, verify `ams-docs` search/citations.
5. Add AMS evaluation questions only if selected docs support clear, grounded answers.

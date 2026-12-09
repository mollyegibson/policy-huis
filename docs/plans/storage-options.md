# Storage options for large datasets (survey)

- **Status:** Discovery, not a decision. Recorded 2026-12-09; no production code changes.
- **Scope:** where to archive and query datasets that exceed Neon's free-tier limits (Postgres 1 GB, object storage 5 GB per project), and how a source "provided locally" (a team member's hard drive, personal cloud, or server) fits the provenance rules.
- **Related:** [MVP Technical Plan](./mvp-technical-plan.md) (Neon limits), [Amsterdam Implementation Plan](./amsterdam-implementation.md) (current BAG and EP-Online sizes), [Deployment Plan](./deployment.md) (the 2 GiB Droplet).

## Why this exists

The national BAG cannot be a `ams-data` Postgres table, and its raw file plus a Parquet copy only just fits one Neon project's 5 GB of object storage. This survey records the options and a recommended direction so the question can be picked up without re-measuring. The feasibility spike that produced the numbers below was abandoned and its temporary database and artifacts were removed.

## Two roles, not one

"Local" describes where the bytes come from, not where they must live. The provenance rule is origin-agnostic: a loader reads bytes, hashes them, archives them in object storage, and records the load in the manifest. A file from a hard drive or personal cloud satisfies it exactly as a URL fetch does, provided the loader still archives and manifests it.

That leaves two independent storage roles. Neon only has to win the small one.

| Role | What it holds | Neon today | National BAG needs |
|---|---|---|---|
| Archive of record | Immutable raw bytes, SHA-256, manifest row | Neon object storage, 5 GB per project | 3.67 GB raw ZIP, plus ~1.4 GB Parquet |
| Query store | What the MCP server reads | Postgres, 1 GB per project | ~18-22 GB as full JSONB rows |

## Measured sizes

Measured on the real Amsterdam BAG (2026-12-08); national figures are scaled estimates unless stated.

| Store | Amsterdam (1.38M rows) | National (~21.5M objects) |
|---|---:|---:|
| Postgres JSONB, full rows | 833 MB (VBO alone) | ~18-22 GB (estimate) |
| Postgres JSONB, five-column projection | 161 MB | ~4 GB (estimate) |
| ZSTD Parquet, all columns | 38.6 MB | ~1.4 GB (estimate) |
| Raw extract | ~355 MB CSV | 3.67 GB XML ZIP; 7.83 GB GeoPackage |

National counts from the BAG WFS (`resultType=hits`, 2026-12-08): 10,006,407 verblijfsobjecten, 11,465,545 panden, plus ligplaatsen, standplaatsen and woonplaatsen (~21.5M objects, ~27x Amsterdam). The XML ZIP splits by object type (VBO 1.25 GB, PND 2.02 GB, NUM 358 MB, the rest small), which makes conversion clean.

## Role 1 — archive of record

All of these speak the S3 API, so the existing `S3Archive` (boto3 with an explicit `endpoint_url`) works unchanged; only configuration changes. `LocalArchive` already exists for tests.

| Provider | Storage price | Free tier | Egress | National BAG (5.1 GB) | 14 GB basisset |
|---|---|---:|---|---:|---:|
| **Cloudflare R2** | $0.0185/GB-month from 2027-01-01 ($0.015 before) | 10 GB-month, 1M Class A, 10M Class B | Free | $0 | ~$0.07/month |
| **Backblaze B2** | $6.95/TB-month (~$0.007/GB) | 10 GB | Free up to 3x storage, then $0.01/GB | $0 | ~$0.03/month |
| **Tigris** | $0.02/GB-month | 5 GB | Free | ~$0.002/month | ~$0.18/month |
| **Wasabi** | $7.99/TB-month (~$0.008/GB) | Trial only | Free | 1 TB minimum, ~$7.99/month | same |
| **MinIO** (self-hosted) | Your disk | — | Your bandwidth | $0 on Droplet disk | $0 |
| **Neon object storage** | Bundled | 5 GB per project | — | Just over cap with Parquet | Exceeds |

R2 and B2 both cover the national BAG and its Parquet inside the free tier, with free egress, which matters because DuckDB re-reads Parquet on each query. Tigris has the cheapest paid rate and zero egress but its 5 GB free tier is just under the total. Wasabi's 1 TB minimum makes it wrong at this size.

MinIO is the only genuinely local-infrastructure option (it can run on the Droplet's 50 GB disk or a team server). It is also the only one where the team owns durability and backup: a lost Droplet loses the archive unless it is replicated.

## Role 2 — query store

| Option | Fit for a 21.5M-row BAG | Cost | Notes |
|---|---|---|---|
| **DuckDB embedded, Parquet on disk** | Excellent: 1-49 ms and ~250 MB RSS measured on Amsterdam | $0 | `@duckdb/node-api` 2.0.1, `linux_amd64` supported |
| **DuckDB over S3 (httpfs)** | Good: columnar range reads | $0 egress on R2/B2/Tigris | No local disk; adds network latency |
| **MotherDuck** | Excellent (managed DuckDB) | Lite $0: 10 GB and 10 h Pulse/month; storage $0.04/GB-month; Business $250/org/month | Managed vendor; hybrid local/cloud execution |
| **Turso / libSQL** | Poor: row store, not analytical | Free 5 GB, 500M rows read/month | Wrong engine for `GROUP BY` over 21M rows |
| **Postgres plus `pg_duckdb`/`parquet_fdw`** | Possible | Neon plan | Extension availability on Neon is the risk |
| **ClickHouse** | Excellent | Managed tiers | Operationally heavier than the problem needs |

## Recommended direction

Neon stays for `ams_data`'s small relational tables (datasets, projects, buurten, citations). The archive of record and the Parquet query store move to an S3-compatible object store, and `ams-data` queries Parquet with DuckDB.

1. **Ingest from any origin.** A `local_file` source kind takes a path (mounted drive, `rclone` mount of Drive/Dropbox, or a downloaded file), streams a SHA-256 while uploading to R2/B2, and writes the manifest row. It imposes no schema.
2. **Archive is authoritative.** Once uploaded, the origin can disappear. The manifest records bucket/key or URI, hash, size, and a human-readable origin description.
3. **Transform in checked-in code.** Extract the inner ZIPs, parse BAG XML, write one Parquet file per object type. Record the Parquet hash and row counts. The raw bytes are archived; the Parquet is derived by code.
4. **Query with DuckDB.** `ams-data` opens Parquet (local or via httpfs) and joins against Neon's small tables.

The national BAG then costs $0/month on R2 or B2. If the 7.83 GB GeoPackage is ever needed, it is roughly $0.15/month on R2, or the XML extract is used instead.

## Provenance implications

The rule requires object storage, not Neon's object storage. R2, B2, Tigris and MinIO all qualify, so no rule change is needed, only a recorded configuration choice. The manifest should carry the archive URI, not just a hash, so the archive is locatable. Each project's `.env` gains the new endpoint, bucket and credentials under the existing `.env`-first rule; no ambient AWS configuration.

A personal hard drive is not a durable archive. The rule should keep requiring a controlled store as the archive, even when the origin is personal, so a laptop failure cannot destroy the only copy of a large source.

## Open questions

1. **Provider:** R2 (matches the existing Cloudflare account and Tunnel), B2 (cheapest storage), or MinIO (fully local, self-managed durability).
2. **One engine or two:** add DuckDB beside `effect/sql`, or attach Neon from DuckDB and query both through one engine. This is the main design decision; the latter is elegant but moves the query layer off `effect/sql`.
3. **Remote or local Parquet:** remote reads need no Droplet disk or sync step but add latency; local reads are faster but need a deploy step and a startup hash check.
4. **DuckDB binding maturity:** 2.0.1 is stable, but the roadmap lists incomplete MAP/UNION binding, UDFs and profiling. None are needed for BAG queries; pin and test the version.
5. **Licence of the national BAG extract:** verify and record the PDOK/Kadaster terms before any load, as done for Wonen in Amsterdam and BWB.
6. **Ingestion design:** confirm that `local_file` plus a checked-in transform is the right shape, or whether a generic "archive-only" source kind is enough.

## References

- Neon free-tier limits: [MVP Technical Plan](./mvp-technical-plan.md)
- Cloudflare R2 pricing: <https://developers.cloudflare.com/r2/pricing/>
- Backblaze B2 pricing: <https://www.backblaze.com/cloud-storage/pricing>
- Tigris pricing: <https://www.tigrisdata.com/pricing/>
- Wasabi pricing: <https://wasabi.com/pricing>
- DuckDB Node.js (Neo) client: <https://duckdb.org/docs/2.0/clients/node_neo/overview.html>
- MotherDuck pricing: <https://motherduck.com/pricing/>
- Turso pricing: <https://turso.tech/pricing>
- PDOK BAG Atom download service: <https://service.pdok.nl/lv/bag/atom/bag.xml>

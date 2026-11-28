# Energy ingestion

Loads SAIG's CLEER per-token energy factors into the `app` database's `energy.cleer_factors`, where the backend reads them to estimate each answer's energy. The design is in the [Energy Estimates Plan](../../docs/plans/energy.md#step-2-factors-in-the-app-database).

**The factors are private.** SAIG's terms forbid publishing them, and this repository is public: the factor file lives in this project's `private/` folder, which `.gitignore` excludes, and its values never go in a tracked file, an issue, a commit or a log. Never `git add -f` anything in `private/`. Tests use made-up factors.

| Path | Contents |
|---|---|
| `private/` | Gitignored: the factor file, `cleer-text-0926.csv` |
| `config/factors.yaml` | How the factor file was received, recorded with each row |
| `migrations/` | Alembic migrations (raw SQL) for the `energy` schema, in the `app` database |
| `src/energy_ingest/` | Settings, the loader and the `energy-ingest` command |

The factor file is a CSV with the header `release,cleer_model,input_wh_per_token,input_sd_wh_per_token,output_wh_per_token,output_sd_wh_per_token`: accelerator watt-hours per token as SAIG gave them, with a deviation left empty where SAIG gave none. The loader refuses a file with another header, a repeated model, a factor at or below zero or a negative deviation. Each team member who loads the factors gets the file privately from the owner, never through the repository; a new release is a new file, with `config/factors.yaml` updated to match.

## Setup

```sh
cp .env.example .env   # then fill in APP_DATABASE_URL; .env is gitignored
uv sync
```

## Run

```sh
uv run alembic upgrade head   # create the energy schema (database owner only)
uv run energy-ingest load     # replace each release in the file with its rows
```

Each row records the file's SHA-256, how it was received and the loader's commit. A file already loaded is skipped.

## Check

```sh
uv run ruff check . && uv run ruff format --check . && uv run pytest
```

Tests run against a throwaway Postgres container (`postgres:17`), so Docker must be running. They never touch a real database.

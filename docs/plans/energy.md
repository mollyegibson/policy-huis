# Energy Estimates Plan

Draft, November 12, 2026; revised November 24, 2026, when the Sustainable AI Group (SAIG) sent CLEER per-token factors for both cloud configurations, November 25, 2026, when the factors moved into the `app` database, and November 27, 2026, when the dashboard came first and the estimate moved to when it is read.

This plan estimates the energy of the two cloud configurations, `open_cloud` (DeepSeek-V4-Flash-0731 through OpenRouter) and `frontier` (Claude Opus 5.5), over each evaluation run, on a public dashboard tab that compares their accuracy and energy on the latest run. An estimate under each answer comes later (see [Under each answer](#under-each-answer)).

## Decisions

Recorded November 12, 2026, by the San Francisco owner, and revised November 24, 25 and 27, 2026:

1. **One method for both configurations,** so a difference between them comes from the models, not from mixing methods.
2. **The method is CLEER** (Closed-model Latent Energy Estimation Range) from the [Sustainable AI Group](https://www.sustainableaigroup.com), release **CLEER-Text-0926**, turned into facility energy with SAIG's [AI emissions methodology](https://reports.sustainableaigroup.com/ai-emissions/) **CAIEC-0926**, and applied to each answer's own token counts. EcoLogits is not used: it counts output tokens only, and input tokens are most of this agent's work (see [Why CLEER](#why-cleer)).
3. **Claude Opus 5 stands in for Opus 5.5** until CLEER's December release adds Opus 5.5, as SAIG suggested. Every `frontier` figure names the CLEER model it uses.
4. **The backend estimates energy when the dashboard is read,** from each answer's stored token counts and the factors loaded into the `app` database. The factors never enter the repository (see [Factor terms](#factor-terms)). The dashboard comes first: an estimate under a single answer has little to compare it with ([Under each answer](#under-each-answer)).
5. **The dashboard shows accuracy beside energy,** never energy alone: a lower energy figure is never shown without the quality it came with. It shows the latest comparison only; history comes later. It is public (see [Deployment Plan](deployment.md#access)). Dollars are not shown.
6. **Evaluation runs are started by hand,** from a team machine, and post their check results to the backend; they do not run on every merge.
7. **The local configuration is out of scope** for now. Measuring it needs `powermetrics`, which needs sudo, through a separate privileged sampler that joins its samples to requests by time.

The results are reported whichever way they come out. The plan tests whether the open model uses less energy per answer; it does not assume so.

## Factor terms

SAIG sent the factors by email on November 24, 2026, on these terms:

- **The underlying data is not published.** Aggregate results may be.
- **Every result references SAIG and CLEER, with the release** (CLEER-Text-0926).
- The data is licensed CC BY-NC 4.0: this non-commercial research prototype may use it; a company could not without SAIG's permission.

This repository is public, so **the factors never enter it**: not in config, code, tests, docs or commit messages. The factor file is kept in `energy/ingest/private/`, which git ignores, on the machine that loads it; `energy/ingest/` loads it into the `app` database, which is not public (see [Step 2](#step-2-factors-in-the-app-database)).

**What is published.** The owner decided on November 25, 2026, that an estimate under each answer does not publish the factors: SAIG's terms forbid publishing the underlying data, the factors themselves, and an answer's estimate mixes uncached input, cache reads, cache writes and output, summed over the steps of the agent loop. The factors are never shown, served or logged, by the backend or the browser app; only estimates computed from them are.

**The data provenance rule, applied with an exception.** The factors come from a private file sent by email, which code cannot fetch and the repository cannot hold. They are loaded by checked-in code, which validates every row, and each row records the file's SHA-256, how it was received and the loader's commit, so a stored factor names the file it came from. They are not archived, recorded in a load manifest or typed by a dbt model, as other sources are: the file is a few rows the team transcribed from an email, and its copy in `energy/ingest/private/` is the record. Recorded as an exception to the rule, with the owner's sign-off, November 24, 2026, and narrowed to this on November 27, 2026.

## Why CLEER

| | CLEER (CLEER-Text-0926) | EcoLogits |
|---|---|---|
| DeepSeek-V4-Flash | Measured by SAIG, so its factors carry no standard deviation | Not listed (it lists the later V4.1 Flash 1017) |
| Claude Opus 5.5 | Not yet; Opus 5 as a stand-in, estimated with a standard deviation; Opus 5.5 in the December release | Listed, with its architecture marked unreleased and its active parameters guessed as a range ([models.json](https://github.com/genai-impact/ecologits/blob/main/ecologits/data/models.json)) |
| Input tokens | Counted, with their own per-token factor | Not counted: GPU energy depends on output tokens only ([methodology](https://ecologits.ai/latest/methodology/llm_inference/)) |
| Hardware class | Both models GPU-served | — |

Input tokens decide the choice. In the evaluation runs of November 12, 2026, an answer's input tokens were 25 to 39 times its output tokens over a run, because every step resends the whole prompt with the tool results so far. In the run of November 19, 2026, input tokens made up most of `open_cloud`'s estimate under CLEER. A method that counts only output tokens leaves out most of the work.

## What an estimate covers

**Counted:** the model's own work answering each question of the run, summed over every step of the agent loop, including the final turn after a step or context limit, at the facility: the accelerators, the rest of the server, capacity held idle, and the data center's cooling and power overhead.

**Not counted,** and said so on the dashboard:

- embedding the search queries (`sf-docs` calls Qwen3-Embedding-4B through OpenRouter, a few dozen tokens a query);
- networking, which CAIEC-0926 leaves out of its central case;
- the MCP servers, the backend, the database and the browser;
- training the model.

A failed answer still counts the tokens it used, since the energy was spent.

## Method

CAIEC-0926 (SAIG, September 29, 2026), sections 4 and 5, for one answer, with the token counts the providers report summed over its steps.

**Accelerator energy,** from the CLEER factors `ē_in` and `ē_out` (watt-hours per token) of the configuration's CLEER model:

```
E_acc = uncached input tokens × ē_in
      + cache-read tokens     × r × ē_in
      + cache-write tokens    × ē_in          (CAIEC-0926 treats a cache write as uncached input)
      + output tokens         × ē_out         (reasoning tokens included)
```

`r` is the cache-read ratio. SAIG told us to use 0.10, the cache-read share of the input price; CAIEC-0926 notes that providers' prices imply 0.10 to 0.50. It is a declared choice in config.

**Facility energy,** with CAIEC-0926's Table 8 multipliers for GPU-served models, the class CLEER gives both models:

```
E_fac = E_acc × h × i × p = E_acc × 1.50 × 1.10 × 1.45 = E_acc × 2.39
```

| Term | Central value | CAIEC-0926's sensitivity range |
|---|---|---|
| `h`, host uplift: CPU, memory, network cards, storage, fans, power supply | 1.50 | — |
| `i`, idle and provisioned capacity | 1.10 | 1.05 (busy fleet) to 1.20 (lightly used) |
| `p`, power usage effectiveness | 1.45, the default proxy | 1.09 (Google's fleet) to 1.56 (global average) |

**A run's aggregates,** for each configuration: the median of its answers' E_fac with the interquartile range, the total over the run, and the total divided by the answers that passed every check.

**The factors' uncertainty** is shown beside the median: the median recomputed at each factor's mean ± 1 standard deviation, with the input and output deviations treated as fully correlated, so they add. DeepSeek's factors are measured and have no deviation. The multipliers' sensitivity range is stated in the dashboard's method notes rather than folded into either range; whether to fold it in is [open question 3](#open-questions).

An answer without the cache split (see [Step 1](#step-1-record-the-token-split)) is estimated with every input token uncached, and the aggregate says how many answers that was.

## First results

The evaluation run of November 19, 2026 (`2026-11-19T22-29-15_open_cloud+frontier`, 77 San Francisco questions per configuration), estimated with the method above. The cache split was not recorded, so every input token is counted as uncached, which overstates a configuration whose host cached (see [Prompt caching](#prompt-caching)).

| | `open_cloud` (DeepSeek-V4-Flash-0731) | `frontier` (Claude Opus 5.5, Opus 5's factors) |
|---|---|---|
| Passed every check | 74 of 77 | 73 of 77 |
| Facility energy per answer, median | 0.30 Wh | 0.53 Wh (0.43–0.64 at ±1 SD) |
| Facility energy over the run | 39.8 Wh | 44.4 Wh |
| Facility energy per passing answer | 0.54 Wh | 0.61 Wh |

Source: CLEER-Text-0926 and CAIEC-0926, Sustainable AI Group. The medians differ by more than the totals because a few `open_cloud` answers read very long prompts.

## Prompt caching

Input tokens are most of the energy, and every step of the agent loop resends the previous steps' prompt unchanged, so caching could cut the energy of both configurations more than the choice between them does. As of November 24, 2026:

- **`frontier`:** Claude caches only up to breakpoints a request marks with `cache_control`. Until November 27, 2026, the backend marked none, so nothing was cached. Since then every turn marks two (`backend/src/loop/PromptCache.ts`): the system message, so the tools and instructions every question shares are cached across questions, and the last message, so each step reads the previous steps from the cache. Anthropic's request-level `cache_control` would mark only the last block, which leaves the shared prefix uncached on each question's first step.
- **`open_cloud`:** OpenRouter's [prompt caching guide](https://openrouter.ai/docs/guides/best-practices/prompt-caching) says DeepSeek's own API caches automatically, but not whether the other hosts serving DeepSeek-V4-Flash-0731 in fp8 do. OpenRouter's sticky routing keeps a session's requests on one host while its cache read is cheaper than its uncached input; a `session_id` per question makes it apply from the first step.

What was cached in past runs is unknown, since only total input tokens are stored. Step 1 records it; whether to turn caching on, for both configurations alike, is [open question 2](#open-questions).

## Steps

### Step 1. Record the token split

Built November 24, 2026. Each `StepEnded` carries the step's cache-read, cache-write and reasoning counts from Effect's `Response.Usage`; the trace sums each over the steps, and a sum is null when any step's provider did not report it. They are written to `app.requests` as `cache_read_tokens`, `cache_write_tokens` and `reasoning_tokens` (migration `0002`, nullable columns, which an older backend ignores) and sent in `Complete.usage` as `cacheReadTokens`, `cacheWriteTokens` and `reasoningTokens`, so the evaluation has each answer's split without reading `app`; promptfoo's `tokenUsage` gets `cached` and `completionDetails.reasoning`. `input_tokens` stays the total, cache reads and writes included, so uncached input is `input_tokens − cache_read_tokens − cache_write_tokens`.

What each provider reports, read from the providers' source on November 24, 2026:

| | `frontier` (`@effect/ai-anthropic`) | `open_cloud` (`@effect/ai-openai-compat`) |
|---|---|---|
| Cache reads | `cache_read_input_tokens` | `prompt_tokens_details.cached_tokens`, read as 0 when the host leaves it out |
| Cache writes | `cache_creation_input_tokens` | Not read, so always null; OpenRouter's `prompt_tokens_details.cache_write_tokens` is dropped |
| Reasoning | Not reported separately, so always null; Claude's thinking is within the output count | `completion_tokens_details.reasoning_tokens`, read as 0 when the host leaves it out |

So for `open_cloud`, a 0 cache read may mean the host did not report one. Cache writes from `open_cloud` count as uncached input in the estimate either way, as CAIEC-0926 treats them.

### Step 2. Factors in the app database

Built November 27, 2026, in `energy/ingest/`.

- **The file** is `energy/ingest/private/cleer-text-0926.csv`, which git ignores, transcribed from SAIG's email. Its header is `release,cleer_model,input_wh_per_token,input_sd_wh_per_token,output_wh_per_token,output_sd_wh_per_token`, with accelerator watt-hours per token as SAIG gave them and a deviation left empty where SAIG gave none. A new release is a new file.
- **The table,** `energy.cleer_factors` in the `app` database, created by an Alembic migration the database owner runs: one row per release and CLEER model, with numeric factors, null deviations where SAIG gave none, checks that factors are above zero and deviations at least zero, and the file's SHA-256, how it was received (from `config/factors.yaml`) and the loader's commit.
- **The loader,** `uv run energy-ingest load`, validates the file (its header, one row per release and model, the factors' signs), then replaces every release the file holds in one transaction. A file already loaded is skipped. The backend reads the table over its existing connection.
- **Tests** use made-up factors, never CLEER's.

### Step 3. The estimate

**Built November 27, 2026:** `backend/config/energy.yaml`, `backend/src/config/EnergyConfig.ts`, and `backend/src/energy/` (`Estimate.ts`, `FactorStore.ts`), estimated in `GET …/latest`. Each run's energy also carries the share of its input tokens read from a cache, and a histogram of its answers' estimates in bins every run shares; the dashboard leads with energy.

The backend estimates energy when the dashboard is read, from the token counts `app.requests` already stores for each answer (Step 1) and the factors in `energy.cleer_factors` (Step 2). Nothing about energy is stored per answer, so a run estimated before a new release, such as December's Opus 5.5, is re-estimated by changing `energy.yaml`, with no rerun.

**Checked in,** `backend/config/energy.yaml`, read by `BackendConfig` like the other files:

```yaml
cacheReadRatio: 0.10 # SAIG's email of November 24, 2026: the cache-read share of the input price
facility: # CAIEC-0926, section 5, Table 8: GPU-served models, central case
  method: CAIEC-0926
  hostUplift: 1.50
  idleCapacity: 1.10 # sensitivity 1.05 to 1.20
  powerUsageEffectiveness: 1.45 # sensitivity 1.09 to 1.56
configurations:
  open_cloud: { release: CLEER-Text-0926, cleerModel: deepseek-v4-flash }
  frontier: { release: CLEER-Text-0926, cleerModel: claude-5-opus } # CLEER-Text-0926 has no Opus 5.5; SAIG suggested Opus 5
```

The release and model are named as in the factor file, never with its values. A configuration not listed, such as `local`, is not estimated.

**`backend/src/energy/`:**

- `Estimate.ts`, pure functions:
  - `estimateAnswer(tokens, factors, config)`: an answer's facility watt-hours at the factors' mean, mean − 1 SD (floored at zero) and mean + 1 SD, from [the method](#method). Cache writes count as uncached input, so `E_acc = (input − cacheRead) × ē_in + cacheRead × r × ē_in + output × ē_out`. A null cache read counts as 0, and the answer is counted as lacking the cache split. A null deviation counts as 0.
  - `summarizeRun(estimates, passed)`: the `RunEnergy` aggregates: the median and quartiles of the mean estimates (linear interpolation between order statistics), the median of the low and of the high estimates, the total, the total per passing answer, and the counts of answers estimated and lacking the cache split.
- `FactorStore.ts`: reads the configured rows from `energy.cleer_factors` on each dashboard request (two rows; a reloaded file needs no restart). A missing table or row leaves that run's energy null, which the dashboard shows as a warning, and is logged by configuration and release, never with a value. The factors are never sent in a response or written to a log.

**Which answers count:** every request of the run that reached the backend, whatever its outcome, since the tokens were spent ([What an estimate covers](#what-an-estimate-covers)). An answer whose stream ended before the backend wrote its trace has no token counts and is not estimated; the dashboard says how many.

**Tests,** with made-up factors: `estimateAnswer` against values worked by hand, with and without the cache split and a deviation; `summarizeRun` on an odd and an even number of answers, and with none passing; `FactorStore` with the table missing.

### Step 4. Evaluation results in `app`

The dashboard reads `app`, never promptfoo's files ([evaluation plan](evaluation.md#decisions)), but `app` holds no question IDs, no check results and no record of which runs were made together.

**The evaluation posts a comparison** to `POST /api/v1/evaluation-comparisons`, as `PostedComparison` (`protocol/src/EvaluationsApi.ts`):

| Part | Holds |
|---|---|
| The comparison | Its ID (a UUID the evaluation makes), start, the evaluation code's commit (`-dirty` when the tree has changes), and how many times each question was asked |
| Each question set | Its prefix, city and file SHA-256, and each question asked: ID, type and text |
| Each check | Its name, label and description, defined in the evaluation beside `CHECKS` in `evaluation/src/suite.ts`, so the browser app never names a check itself |
| Each answer | Its configuration and question ID; its request ID, null when the stream ended before `Complete`; its outcome (`passed`, `failed` or `error`) and the error; and each check that ran on it, with pass and reason |

An answer's outcome is promptfoo's: `error` when its failure reason is an error (the provider got no answer to check), `passed` when promptfoo counted it a success, otherwise `failed`. promptfoo's `error` field is not used to decide: it also holds a failed check's message. A run is the comparison's answers for one configuration; its evaluation run ID, model ID, prompt versions and model settings come from its requests in `app.requests`, which already record them.

**Tables,** in `backend/src/db/schema.ts` and migrated through `drizzle-kit generate`. Every result is a row; nothing is stored as `jsonb`. Shown as the SQL the migration would create:

```sql
-- One row per evaluation command: the runs it started together.
CREATE TABLE app.evaluation_comparisons (
  comparison_id uuid PRIMARY KEY,            -- made by the evaluation, so a repeated post is recognized
  started_at    timestamptz NOT NULL,
  posted_at     timestamptz NOT NULL DEFAULT now(),
  commit        text NOT NULL,               -- the evaluation code's commit, "-dirty" when the tree had changes
  repeat        integer NOT NULL CHECK (repeat >= 1)
);

-- The question sets a comparison asked, with each file's hash, so a changed file shows.
CREATE TABLE app.evaluation_question_sets (
  comparison_id uuid NOT NULL REFERENCES app.evaluation_comparisons,
  prefix        text NOT NULL,               -- "sf", "ams"
  city          text NOT NULL,
  file_sha256   char(64) NOT NULL,
  PRIMARY KEY (comparison_id, prefix)
);

-- Each question asked, as its set declared it when asked.
CREATE TABLE app.evaluation_questions (
  comparison_id uuid NOT NULL,
  question_id   text NOT NULL,               -- "sf-rent-14"
  set_prefix    text NOT NULL,
  type          text NOT NULL,               -- "rule", "rule + data", "decline", …
  question      text NOT NULL,
  PRIMARY KEY (comparison_id, question_id),
  FOREIGN KEY (comparison_id, set_prefix) REFERENCES app.evaluation_question_sets
);

-- The checks the evaluation defined, with how the dashboard shows them.
CREATE TABLE app.evaluation_checks (
  comparison_id uuid NOT NULL REFERENCES app.evaluation_comparisons,
  check_name    text NOT NULL,               -- "citationIdsExact"
  label         text NOT NULL,               -- "Cites only sources it was sent, exactly"
  description   text NOT NULL,
  PRIMARY KEY (comparison_id, check_name)
);

-- One row per answer graded: a question asked of one configuration, once per repeat.
CREATE TABLE app.evaluation_answers (
  answer_id     uuid PRIMARY KEY,
  comparison_id uuid NOT NULL,
  configuration text NOT NULL,               -- "open_cloud", "frontier"
  question_id   text NOT NULL,
  attempt       integer NOT NULL CHECK (attempt >= 1),  -- 1 to repeat, in the order promptfoo reported them
  request_id    uuid UNIQUE REFERENCES app.requests,    -- null when the stream ended before Complete
  outcome       text NOT NULL CHECK (outcome IN ('passed', 'failed', 'error')),
  error         text,                        -- promptfoo's error, when outcome is error
  UNIQUE (comparison_id, configuration, question_id, attempt),
  FOREIGN KEY (comparison_id, question_id) REFERENCES app.evaluation_questions
);

-- One row per check that ran on an answer; a check applied to an answer when it has a row here.
CREATE TABLE app.evaluation_check_results (
  answer_id     uuid NOT NULL REFERENCES app.evaluation_answers,
  comparison_id uuid NOT NULL,
  check_name    text NOT NULL,
  pass          boolean NOT NULL,
  reason        text,
  PRIMARY KEY (answer_id, check_name),
  FOREIGN KEY (comparison_id, check_name) REFERENCES app.evaluation_checks
);
```

A comparison of 77 questions asked once of two configurations is one comparison row, one or two set rows, 77 question rows, 11 check rows, 154 answer rows and about a thousand check-result rows, all written in one transaction. A run, one configuration's answers, has no table of its own: its evaluation run ID, model ID, prompt versions, model settings and token counts come from its answers' requests in `app.requests`. `request_id` is unique because each request answers one question once.

**Built November 27, 2026 (the backend's side):** the tables (migration `0003`), `POST /api/v1/evaluation-comparisons` (`backend/src/api/EvaluationsHandler.ts`) and `ComparisonStore` (`backend/src/evaluation/`). Before writing, the backend refuses with `400 InvalidComparison`, listing each problem and writing nothing, a comparison that:

- declares a question set, question or check twice;
- has an answer to a question or check it does not declare, a check run twice on one answer, or more attempts at a question than its repeat count;
- marks an answer passed that failed a check, or an error without saying what it was;
- names a request twice, a request `app.requests` did not record, one answered by another configuration, or one asked outside an evaluation run;
- spreads one configuration's requests over several evaluation runs, or shares a run between configurations.

Posting is idempotent: the first post of a comparison ID writes it and answers `201`; a later post of the same ID writes nothing and answers `201` the same way, so a retried post is always safe. The first post's rows stand, even if a later one differs. Caddy does not route the path on the deployed hostname, so it is reachable only from a team machine's backend; the shared `app` database carries the result to the deployed dashboard (see [Deployment Plan](deployment.md#decisions)).

**In the evaluation** (built November 27, 2026; see the [evaluation's README](../../evaluation/README.md#posting-results)):

- `runEval` writes `comparison.json` (the comparison's ID, start, commit, repeat count and question sets) into the run's folder before asking, and posts the comparison when the run ends. A failed post is reported with the command that retries it; the run's results are kept either way.
- `yarn workspace @policyhuis/evaluation post results/<folder>` posts a finished run from its `results.json` and `comparison.json`. A folder from before `comparison.json` existed is posted with the question files and commit as they are when posting, and says so; that is how the runs of November 25 and 27, 2026, reach the dashboard.

**Tests:** mapping promptfoo's results to answers (passed, failed with its failed checks, error with and without a request ID); the backend storing a comparison, and a second post of it answering `201` and leaving the rows unchanged; the read side's tallies from stored rows.

### Step 5. The dashboard tab

The dashboard is a second page of the browser app.

**Revised November 27, 2026, by the owner, after the first version:** the dashboard explains nothing in prose; its labels and charts carry it. No interpretive sentences, no confidence intervals, no date-and-scope line, no method paragraphs, and no tables beneath the energy and checks charts. What stays: the warning alerts, which show only when something is wrong, and the CLEER and CAIEC attribution SAIG's terms require. This supersedes the Wilson interval, the headline sentences, the method notes and the tables described below.

**First version built November 27, 2026,** for review: `GET …/latest` (`backend/src/evaluation/Latest.ts`, without energy), and the page in `browser-app/src/dashboard/` with the headline cards, the accuracy and checks charts and their tables, the questions table, the conditions and the notes on how the results were made. Energy shows as not estimated until Step 3.

**The page's address is `/dashboard`,** so the [Bypass application](deployment.md#access) can open it to everyone. The app has no router, and two pages do not need one: `main.tsx` renders the question page or the dashboard from `window.location.pathname`, and each page links to the other with a plain link, which loads the page. Vite's development server and Caddy both answer `/dashboard` with `index.html`. The Bypass application covers `/dashboard`, the built app's `/assets/*` and `GET /api/v1/evaluation-comparisons/latest`.

**The read endpoint,** `GET /api/v1/evaluation-comparisons/latest`, is public and returns the latest comparison as `LatestComparison` (`protocol/src/EvaluationsApi.ts`), or null when none has been posted. It sends counts and energy aggregates, never rates: the backend tallies Step 4's rows and estimates each run's energy (Step 3), and the browser app computes each rate and its interval, in pure functions with their own tests.

| Part | Holds |
|---|---|
| The comparison | Its start, the evaluation code's commit, how many times each question was asked, its question sets (prefix, city, question count), and each check's name, label and description |
| Each run | Its configuration, label, model ID and evaluation run ID; the prompt versions and model settings its requests recorded; its answers, how many passed every check and how many ended in an error; each check's passes out of the answers it applied to; and its energy, or null when not estimated |
| A run's energy | Facility watt-hours: the median per answer with its quartiles and its value at the factors' ±1 SD, the total over the run, and the total per passing answer (null when none passed); how many answers were estimated and how many lacked the cache split; the CLEER release and model, the CAIEC version and the cache-read ratio |
| Each question | Its ID, set, type and text, and for each run how many times it was asked, passed and ended in an error, and which checks failed |

**What counts.** An answer passes when it passes every check. An answer that ended in an error (a stream without `Complete`, or a server unavailable) is not a pass and counts in the pass rate's denominator: a configuration that errs is not shown as more accurate for it. The pass rate's 95% interval is Wilson's, since 77 questions cannot separate pass rates a few points apart. With a question asked several times, pass rates are over answers, and a question's row says how many of its answers passed.

**The page,** top to bottom, with the configurations as columns throughout, so a comparison of one configuration or three renders the same way:

1. **Heading:** "How the models compare", the comparison's date, and what was asked ("77 San Francisco questions, asked once of each configuration"), with a link back to asking.
2. **Warnings,** each an alert, when they apply: the runs' requests recorded different prompt versions; answers ended in an error (how many, per configuration); a run has no energy estimate.
3. **Results:** one row each for
   - passed every check: "74 of 77 (96%)", with the interval ("89–99%") drawn as a bar on a shared 0–100% scale;
   - energy per answer: the median, with the quartiles beneath and the ±1 SD range, or "measured, no deviation";
   - energy over the run;
   - energy per passing answer.

   Energy is in watt-hours, two decimals per answer and one over the run; a run without an estimate says "Not estimated" in its energy rows. Each configuration's heading names its model and the CLEER model its energy figures use ("claude-opus-5-5, using CLEER's claude-5-opus"), so a stand-in shows; the method notes say which CLEER release lacks which model.
4. **Checks:** one row per check, its label with its description on hover, and each configuration's passes out of the answers the check applied to, such as "70 of 77". A check that applied to none of a configuration's answers shows a dash.
5. **Questions:** one row per question: its ID, its text, and for each configuration "Passed", "Failed" with the failed checks' labels, "Error", or "2 of 3 passed". The rows where the configurations' results differ come first, under a count ("The configurations differ on 5 questions"), then the rest by ID.
6. **Conditions:** for each configuration, its model ID, prompt version and model settings as its requests recorded them, and its CLEER model; a row whose values differ between configurations is marked. The narrative of [What the comparison compares](#what-the-comparison-compares) is linked rather than repeated.
7. **How the energy is estimated:** the method in a few sentences, the cache-read ratio, the facility multipliers and their sensitivity ranges, what is not counted (from [What an estimate covers](#what-an-estimate-covers)), how many answers lacked the cache split, and a link to this plan. The text is static in the browser app; the values come from the response.
8. **Attribution:** "Energy factors: CLEER-Text-0926, Sustainable AI Group. Facility method: CAIEC-0926, Sustainable AI Group.", with the release and version from the response and links to SAIG.

**Other states:** while loading, the sections' outlines; when the request fails, an alert with a retry; with no comparison yet, "No evaluation has been posted yet."

**Charts,** with MUI X Charts (`@mui/x-charts`, whose 9.x releases support MUI 9), for readers who are not technical; every chart has the table it summarizes beneath it, so no figure is only in a chart:

- **Headline cards** at the top of Results, one per configuration, in plain words: "Answered 74 of 77 questions correctly" and "About 0.30 Wh per answer", with one sentence comparing them, such as "used about 40% less energy per answer, with accuracy the same within the margin of error". The sentence calls a difference in pass rate a difference only when the Wilson intervals do not overlap.
- **Accuracy and energy, side by side:** two aligned horizontal bar charts, the share of answers that passed every check and the median energy per answer, one bar per configuration. The pass rate's interval is drawn on its bar if MUI X Charts' free package draws error bars, and written beside it otherwise ("between 89% and 99%"); this is checked when the chart is built.
- **Checks:** a grouped bar chart of each check's pass rate, one bar per configuration.
- **Energy per answer:** a histogram per configuration, which shows the few long answers that make the total differ from the median.

A comparison to an everyday amount of energy (a light bulb for some minutes) is not shown unless it is computed from a published, cited figure.

**Tests:** the Wilson interval against published values; the question order; which settings differ; which warnings apply; and, rendered with `react-dom/server`, a comparison without energy, one with a single configuration, and the empty state.

### Step 6. Each question's answers, side by side

After the dashboard of Step 5 is built. Each row of the questions table links to a page comparing that question's answers across configurations.

- **The page's address** is `/dashboard/questions/<question ID>`, such as `/dashboard/questions/sf-rent-14`, so a comparison can be shared. `main.tsx` matches it beside `/dashboard`, and the Bypass application covers it.
- **The page:** the question, then one column per configuration, each with:
  - the answer, rendered with the question page's `Answer` and `Sources` components, citations included;
  - the lookups it made, as `Lookups` shows them;
  - each check that ran, passed or failed, with its reason;
  - its token counts and estimated energy (Step 3's `estimateAnswer`), which beside the other configuration's answer to the same question has something to be compared with.

  With a question asked several times, a selector picks the attempt.
- **The endpoint,** `GET /api/v1/evaluation-comparisons/latest/questions/{questionId}`, public: for each configuration and attempt, the answer's outcome and check results from Step 4's tables, and its text, lookups, citations and token counts from `app.requests` and `app.tool_calls` through `request_id`. Citations are read from each lookup's stored result with the code the agent loop uses (`readCitations`), keeping the fullest quote under each citation ID, as the stream does. Nothing new is stored.
- **Only evaluation answers are served.** The endpoint reads only requests that an `evaluation_answers` row names, never a user's question; a test asks for a question whose text a user also asked and gets only the evaluation's answer.
- **Tests:** the endpoint's assembly of an answer from stored rows, an answer with no request (an error), and the page rendered with one configuration's answer missing.

### Step 7. Pooling comparisons asked under the same conditions

Not scheduled; discussed November 28, 2026. The dashboard shows only the latest comparison, so one noisy answer reads as a failed question and each rerun replaces the last instead of adding to it. Every posted comparison stays in Step 4's tables, so earlier ones can be read again; what needs deciding is which of them can be pooled.

- **Not every comparison.** Conditions change between runs: `frontier` ran without prompt caching before November 27 and with it after, a check was loosened (`sf-decline-03`), question files are edited. Pooling across those changes blends figures that describe neither, and an answer is never regraded: it keeps the outcome its checks gave it when it was posted.
- **Pool comparisons whose conditions match,** the latest such group by default. Two comparisons match when they share, for each configuration, the model ID, prompt version and model settings their requests recorded, and the comparison's question-set hashes and check names. A change to any of them starts a new group, so the dashboard never pools across it. Hashing a whole question file is strict (editing one question separates the whole set), and correct, since an edited expectation is a changed check.
- **What pooling shows:** the same as asking with `--repeat N`, spread over several runs. Each configuration's pass rate is over every pooled answer; each question shows its attempts passed, such as "4 of 5", which `QuestionRunResult`'s `asked` and `passed` already carry; energy's median, quartiles and histogram are over every pooled answer, and the total is per comparison. The headline names how many comparisons are pooled.
- **What it needs first:**
  1. Prompt caching recorded in each request's `model_settings` (`modelSettings` in `AgentConfig.ts`): the breakpoints are code, so today only the commit tells a cached run from an uncached one, and the group key could not separate them.
  2. The read query grouping comparisons by that key, and `GET …/latest` serving the latest group; `LatestComparison` gains the pooled comparisons' IDs and dates, and `ComparedRun` a count of them.
  3. A request posted in two comparisons counted once.
- **Later, beside it:** a trend of each configuration's pass rate and median energy per comparison, over time, showing the variation between runs that pooling averages away.
- **Tests:** two matching comparisons pooled, a changed prompt version or question-set hash starting a new group, caching recorded in the settings separating two runs, and the dashboard's count of pooled comparisons.

### Build order

1. Step 5's page, against fixtures of `LatestComparison`, with its tests.
2. Step 4: the tables, `POST` and `GET …/latest` without energy, and the evaluation's posting; the November 25 and 27 runs are posted, and the page shows real accuracy.
3. Step 3: the estimate, filling the page's energy rows.
4. Step 6: each question's answers, side by side.
5. Step 7, if it is taken up: pooling comparisons asked under the same conditions.

## Under each answer

An estimate under each answer is allowed by the [factor terms](#factor-terms) as the owner reads them, and comes later: on its own, one answer's watt-hours has little to compare it with. When it comes, `Complete` gains the answer's estimate from Step 3's `estimateAnswer`, and the browser app shows it beside the model that answered, linking to the dashboard.

## What the comparison compares

The dashboard compares configurations, not bare models. As configured on November 24, 2026 (`backend/config/agent.yaml`):

| | `open_cloud` | `frontier` |
|---|---|---|
| Model | DeepSeek-V4-Flash-0731 (284B total, 13B active) | Claude Opus 5.5 |
| Reasoning | Off (`effort: none`) | Low (`effort: low`) |
| First step | Must call a tool (`requireFirstLookup`) | Model's choice (Claude rejects a forced tool choice) |
| Context budget | 250,000 tokens | 250,000 tokens |
| Prompt caching | Up to OpenRouter's host; recorded since November 24, 2026 | On since November 27, 2026: breakpoints on the system message and the last message |
| Host | Routed by OpenRouter among its fp8 hosts | Anthropic |
| Factors | Measured by SAIG on its own serving setup, not OpenRouter's hosts | Opus 5, estimated by SAIG, standing in for Opus 5.5 |

The reasoning setting and the first step's tool choice differ, so a difference in energy is partly a difference in how much each model was asked to think. The dashboard shows these settings beside the results.

## Ubiquitous Language

Add to [Ubiquitous Language](../ubiquitous-language.md) when built:

- **Energy estimate:** the estimated facility energy of a configuration over an evaluation run, from its answers' token counts, a CLEER release and the CAIEC facility multipliers.
- **Energy factors:** per-token accelerator energy for one model from one CLEER release, with deviations. Private; never in the repository.
- **Comparison:** the evaluation runs one evaluation command started together, one per configuration, over the same questions.

## Open questions

1. **Sharing with SAIG:** SAIG asked to see the results; show them the estimate under each answer as well as the aggregates, and ask whether the factors can be reached through the CLEER Feed API, which would replace the private file.
2. **Prompt caching:** on for both configurations since November 27, 2026, as each would be deployed; open is whether to send a `session_id` per question to OpenRouter, so its sticky routing applies from the first step.
3. **The range:** whether to fold the facility multipliers' sensitivity range into the dashboard's ranges, which would give DeepSeek a range too.
4. **Opus 5.5:** replace the stand-in when CLEER's December release adds it, and re-estimate the latest comparison.
5. **Reasoning effort:** run the comparison with both configurations at the same effort, or report as configured?
6. **The OpenRouter host:** SAIG measured DeepSeek-V4-Flash on its own setup; `open_cloud` is routed among OpenRouter's fp8 hosts, whose hardware may differ.
7. **Direct measurement:** SAIG suggests measuring open models directly (CodeCarbon or `nvidia-smi`), which needs our own GPUs; it applies when the open model runs on a group's own hardware, not through OpenRouter.
8. **The local configuration,** measured with `powermetrics`, when the privileged sampler is designed.

## References

- CLEER: <https://www.sustainableaigroup.com>
- SAIG, AI emissions methodology CAIEC-0926 (September 29, 2026): <https://reports.sustainableaigroup.com/ai-emissions/>
- CLEER technical report: <https://reports.sustainableaigroup.com/CLEER-Tech-Report>
- EcoLogits methodology: <https://ecologits.ai/latest/methodology/llm_inference/>
- OpenRouter, prompt caching: <https://openrouter.ai/docs/guides/best-practices/prompt-caching>

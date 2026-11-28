# Evaluation

Asks the running backend every question in the question set, through its API, and checks each answer with deterministic checks: the tools called, the citations, and expected facts copied from the original sources. Built on [promptfoo](https://www.promptfoo.dev/). The design, the checks and the questions are the [Evaluation and Model Comparison Plan](../docs/plans/evaluation.md).

| Path | Contents |
|---|---|
| `questions/sf.yaml` | The San Francisco question set: each question, its type and what its answer is checked for |
| `questions/ams.yaml` | The Amsterdam question set, in the same shape: the data questions its loaded sources can check, and declines |
| `src/Questions.ts` | The question file's schema; an invalid file stops the run with the field to fix |
| `src/Answer.ts`, `src/BackendProvider.ts` | The promptfoo provider: one question to `POST /api/v1/questions`, its events folded into an `Answer` |
| `src/checks.ts`, `src/suite.ts` | The checks, and each question's expectations turned into promptfoo assertions |
| `src/results.ts`, `src/runEval.ts` | The CLI and the summary it prints |
| `src/Comparison.ts`, `src/Posting.ts`, `src/postResults.ts` | The comparison posted to the backend after a run, for the dashboard, and the `post` command |
| `src/EvaluationConfig.ts` | `EVALUATION_BACKEND_URL`, from `evaluation/.env` (default `http://localhost:3000`) |
| `results/` | One folder per run, never overwritten, named by its start (UTC) and the models asked: promptfoo's `results.json` and `results.html`, and `comparison.json`, what the run asked (gitignored) |

## Run

Start the backend and the servers (`yarn dev --include san-francisco` from the repo root, with Ollama running for the `local` configuration), then:

```sh
yarn workspace @policyhuis/evaluation eval                      # every question of every city's set once, with the backend's default model
yarn workspace @policyhuis/evaluation eval --model open_cloud,frontier   # every question with both models, side by side
yarn workspace @policyhuis/evaluation eval --repeat 3           # each question three times, for pass rates
yarn workspace @policyhuis/evaluation eval --set sf               # only San Francisco's questions
yarn workspace @policyhuis/evaluation eval --only sf-bla-01,ams-data-05
yarn workspace @policyhuis/evaluation promptfoo view            # browse every run
```

A run asks every `.yaml` in `questions/` unless `--set` names some by their declared `prefix` (`sf`, `ams`). `--only` takes question IDs, each of which must be in a set the run asks.

`--model` takes the model configurations `backend/config/agent.yaml` offers (`GET /api/v1/models` lists them); each gets its own evaluation run ID, written to every trace it produces. Questions are asked as many at a time as the most limited chosen configuration admits (its `maxConcurrentQuestions`), so a run that includes `local` asks one at a time. The run prints, for each configuration, each check's pass rate and each failing question's failed checks, with every lookup it made (tool, arguments, outcome). The same lines are each result's `lookups` metadata in `promptfoo view`. A question the backend could not answer (a server unavailable, the model unreachable, `503 busy`) is an error, counted apart from passes and failures.

## Posting results

Before asking, a run writes `comparison.json` into its folder: a new comparison ID, the start, the evaluation code's commit, the repeat count, the questions asked from each set with each file's SHA-256, and which configuration each promptfoo provider is. When the run ends it posts the comparison (every answer, its outcome and each check's result, with each check's label and description from `src/suite.ts`) to the backend's `POST /api/v1/evaluation-comparisons`, which the dashboard reads. If the post fails, the results are kept and the run prints the command that posts them:

```sh
yarn workspace @policyhuis/evaluation post results/2026-11-27T16-48-08_open_cloud+frontier
```

The backend stores a comparison once, so posting a folder again changes nothing. An answer whose request the backend has no record of (its trace write failed) is stored without it, counting toward accuracy with no energy estimate, and the post prints which. A folder from before `comparison.json` existed is posted by recovering what it asked from its results and the question files as they are now, with the commit at the time of posting; the recovered `comparison.json` is written into the folder with a note saying so, so later posts are the same comparison.

## Check

From the repo root: `yarn lint && yarn format:check && yarn typecheck && yarn test`. The tests need no backend.

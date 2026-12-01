import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Clock, Console, DateTime, Effect, FileSystem, Layer, ManagedRuntime, Schema } from "effect"
import { evaluate } from "promptfoo"

import { BackendClient, backendProvider } from "./BackendProvider.ts"
import { concurrencyFor } from "./Concurrency.ts"
import type { ComparisonFile } from "./Comparison.ts"
import { askedSets } from "./Comparison.ts"
import { BackendConfig, EvaluationEnv } from "./EvaluationConfig.ts"
import { EvaluationFailed } from "./EvaluationFailed.ts"
import { gitCommit, postFolder, writeComparisonFile } from "./Posting.ts"
import { loadQuestionSets, selectSets } from "./Questions.ts"
import { byProvider, formatSummary, ResultsFile, summarize } from "./results.ts"
import { testCaseFor } from "./suite.ts"

const QUESTIONS = fileURLToPath(new URL("../questions", import.meta.url))
const RESULTS = fileURLToPath(new URL("../results", import.meta.url))
const EVALUATION = fileURLToPath(new URL("..", import.meta.url))

/**
 * The folder a run's results are written to, never reused: the run's start in UTC and the model configurations it
 * asked, such as `results/2026-11-11T22-05-31_local+frontier`.
 */
const runFolder = (startedAt: number, models: ReadonlyArray<string>): string =>
  `${RESULTS}/${new Date(startedAt).toISOString().slice(0, 19).replaceAll(":", "-")}_${models.join("+")}`

const USAGE =
  "yarn workspace @policyhuis/evaluation eval [--model open_cloud,frontier] [--repeat N] [--set sf,ams] [--only sf-bla-01,ams-data-05]"

const parseCommandLine = Effect.fn("runEval.parseCommandLine")(function* () {
  const { values } = yield* Effect.try({
    try: () =>
      parseArgs({
        options: {
          repeat: { type: "string", default: "1" },
          only: { type: "string" },
          set: { type: "string" },
          model: { type: "string" }
        }
      }),
    catch: (error) => new EvaluationFailed({ message: `${String(error)}\nUsage: ${USAGE}` })
  })
  const repeat = Number(values.repeat)
  if (!Number.isInteger(repeat) || repeat < 1) {
    return yield* new EvaluationFailed({ message: `--repeat must be a whole number from 1; got ${values.repeat}` })
  }
  const list = (value: string | undefined) => value?.split(",").map((item) => item.trim())
  return { repeat, only: list(values.only), sets: list(values.set), models: list(values.model) }
})

const ConfigLive = BackendConfig.layer.pipe(Layer.provide(EvaluationEnv.layer), Layer.provide(NodeServices.layer))

const main = Effect.gen(function* () {
  const { repeat, only, sets: requestedSets, models } = yield* parseCommandLine()
  const loaded = yield* loadQuestionSets(QUESTIONS)
  const all = loaded.map(({ set }) => set)
  const { selected: sets, unknown: unknownSets } = selectSets(all, requestedSets)
  if (unknownSets.length > 0) {
    return yield* new EvaluationFailed({
      message: `No such question set: ${unknownSets.join(", ")}; sets: ${all.map((set) => set.prefix).join(", ")}`
    })
  }
  const questions = sets.flatMap((set) => set.questions)
  const unknown = (only ?? []).filter((id) => !questions.some((q) => q.id === id))
  if (unknown.length > 0) {
    return yield* new EvaluationFailed({ message: `No such question in the sets asked: ${unknown.join(", ")}` })
  }
  const selected = only === undefined ? questions : questions.filter((q) => only.includes(q.id))
  const tests = sets.flatMap((set) =>
    set.questions.filter((q) => selected.includes(q)).map((question) => testCaseFor(question, [set.prefix]))
  )

  const fs = yield* FileSystem.FileSystem
  const runtime = yield* Effect.acquireRelease(
    Effect.sync(() => ManagedRuntime.make(BackendClient.layer.pipe(Layer.provide(ConfigLive)))),
    (runtime) => runtime.disposeEffect
  )

  const offered = yield* Effect.tryPromise({
    try: () =>
      runtime.runPromise(
        Effect.gen(function* () {
          const client = yield* BackendClient
          return yield* client.models.list()
        })
      ),
    catch: (error) => new EvaluationFailed({ message: `The backend did not list its models: ${String(error)}` })
  })
  const chosen = models ?? [offered.default]
  const notOffered = chosen.filter((key) => !offered.models.some((model) => model.configuration === key))
  if (notOffered.length > 0) {
    return yield* new EvaluationFailed({
      message: `Not offered by the backend: ${notOffered.join(", ")}; offered: ${offered.models.map((m) => m.configuration).join(", ")}`
    })
  }
  const providers = chosen.map((key) => {
    const modelId = offered.models.find((model) => model.configuration === key)?.modelId ?? "unknown"
    const evaluationRunId = crypto.randomUUID()
    return {
      key,
      label: `${key} (${modelId})`,
      evaluationRunId,
      provider: backendProvider(runtime, { model: key, evaluationRunId }, `${key} (${modelId})`)
    }
  })

  const startedAt = yield* Clock.currentTimeMillis
  const folder = runFolder(startedAt, chosen)
  if (yield* fs.exists(folder)) return yield* new EvaluationFailed({ message: `${folder} already exists` })
  yield* fs.makeDirectory(folder, { recursive: true })
  const comparison: ComparisonFile = {
    comparisonId: crypto.randomUUID(),
    startedAt: DateTime.makeUnsafe(startedAt),
    commit: yield* gitCommit(EVALUATION),
    repeat,
    sets: askedSets(loaded, new Set(selected.map((question) => question.id))),
    configurations: providers.map(({ key, label }) => ({ configuration: key, label }))
  }
  yield* writeComparisonFile(folder, comparison)
  const resultsJson = `${folder}/results.json`
  const resultsHtml = `${folder}/results.html`

  for (const { label, evaluationRunId } of providers) {
    yield* Console.log(`${label}: evaluation run ${evaluationRunId}`)
  }
  const concurrency = concurrencyFor(offered, chosen)
  yield* Console.log(
    `Asking ${String(selected.length)} questions, ${String(repeat)} time(s) each, of ${String(providers.length)} model configuration(s), ${String(concurrency)} at a time`
  )
  yield* Effect.tryPromise({
    try: () =>
      evaluate(
        {
          description: `PolicyHuis question sets: ${sets.map((set) => set.city).join(", ")} (${providers.map((p) => p.label).join(" vs ")})`,
          prompts: ["{{question}}"],
          providers: providers.map((p) => p.provider),
          tests,
          outputPath: [resultsJson, resultsHtml],
          writeLatestResults: true
        },
        { maxConcurrency: concurrency, repeat, cache: false, showProgressBar: true }
      ),
    catch: (error) => new EvaluationFailed({ message: `promptfoo failed: ${String(error)}` })
  })

  const written = yield* fs.readFileString(resultsJson)
  const results = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ResultsFile))(written).pipe(
    Effect.mapError((error) => new EvaluationFailed({ message: `${resultsJson}: ${error.message}` }))
  )
  for (const { label, rows } of byProvider(results.results.results)) {
    yield* Console.log(`\n== ${label}\n${formatSummary(summarize(rows))}`)
  }
  yield* Console.log(
    `\nResults: ${resultsHtml}, or browse every run with: yarn workspace @policyhuis/evaluation promptfoo view\n`
  )
  yield* postFolder(folder, loaded, EVALUATION).pipe(
    Effect.provide(BackendClient.layer.pipe(Layer.provide(ConfigLive))),
    Effect.mapError(
      (error) =>
        new EvaluationFailed({
          message: `${error.message}\nThe results are kept; post them with: yarn workspace @policyhuis/evaluation post ${folder}`
        })
    )
  )
})

main.pipe(Effect.scoped, Effect.provide(NodeServices.layer), NodeRuntime.runMain)

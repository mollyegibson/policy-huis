import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import { describe, expect, layer } from "@effect/vitest"
import { PostgreSqlContainer } from "@testcontainers/postgresql"
import { Context, Duration, Effect, Layer, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http"
import { HttpApiBuilder, HttpApiClient } from "effect/http-api"
import pg from "pg"

import { PostedComparison } from "@policyhuis/protocol/EvaluationsApi"
import { PolicyHuisApi } from "@policyhuis/protocol/QuestionsApi"

import { EvaluationsLive } from "../src/api/EvaluationsHandler.ts"
import type { AgentConfigFile } from "../src/config/AgentConfig.ts"
import { AgentConfig } from "../src/config/AgentConfig.ts"
import { AppDatabaseConfig } from "../src/config/BackendConfig.ts"
import type { EnergyConfigFile } from "../src/config/EnergyConfig.ts"
import { EnergyConfig } from "../src/config/EnergyConfig.ts"
import { DashboardConfig } from "../src/config/Environment.ts"
import { FactorStore, sourceKey } from "../src/energy/FactorStore.ts"
import { runMigrations } from "../src/db/Migrations.ts"
import { ComparisonStore } from "../src/evaluation/ComparisonStore.ts"
import { emptyTrace } from "../src/trace/Trace.ts"
import { TraceStore } from "../src/trace/TraceStore.ts"
import {
  answer,
  comparison,
  COMPARISON_ID,
  FRONTIER_REQUEST,
  FRONTIER_RUN,
  OPEN_REQUEST,
  OPEN_RUN
} from "./support/Comparisons.ts"

const POSTGRES_IMAGE = "postgres:17"

/** A second comparison's ID, for the tests that store two. */
const EARLIER_ID = "9e4f1a6b-3c4d-4e5f-8a1b-2c3d4e5f6a7b"

/** A throwaway Postgres with the `app` migrations applied, as its connection URL. */
class Database extends Context.Service<Database, string>()("test/Database") {
  static readonly layer = Layer.effect(
    this,
    Effect.acquireRelease(
      Effect.tryPromise(() => new PostgreSqlContainer(POSTGRES_IMAGE).start()),
      (started) => Effect.promise(() => started.stop())
    ).pipe(
      Effect.map((started) => started.getConnectionUri()),
      Effect.tap((url) => runMigrations(Redacted.make(url)))
    )
  )
}

const query = (url: string, text: string) =>
  Effect.acquireUseRelease(
    Effect.sync(() => new pg.Client({ connectionString: url })),
    (client) =>
      Effect.tryPromise(async (): Promise<ReadonlyArray<Record<string, unknown>>> => {
        await client.connect()
        return (await client.query<Record<string, unknown>>(text)).rows
      }),
    (client) => Effect.promise(() => client.end())
  )

/** Synthetic settings; the trace store reads only `trace`. */
const CONFIG: AgentConfigFile = {
  model: {
    default: "open_cloud",
    offered: ["open_cloud"],
    configurations: {
      open_cloud: {
        provider: "openai-compat",
        label: "Test model",
        baseUrl: "http://localhost:1/v1",
        modelId: "test-model",
        contextTokens: 1_000,
        answerTokens: 100,
        bytesPerToken: 4,
        maxConcurrentQuestions: 1
      }
    }
  },
  loop: {
    maxSteps: 1,
    stepTimeout: Duration.seconds(1),
    requestTimeout: Duration.seconds(1),
    modelRetries: 0,
    modelRetryBaseDelay: Duration.millis(10),
    toolConcurrency: 1
  },
  tools: {
    callTimeout: Duration.seconds(1),
    reconnectBaseDelay: Duration.millis(10),
    reconnectMaxDelay: Duration.millis(10)
  },
  api: { keepaliveInterval: Duration.seconds(1) },
  trace: { writeTimeout: Duration.seconds(5), writeRetries: 0, writeRetryBaseDelay: Duration.millis(10) },
  prompt: { file: "unused", version: "test" }
}

/** Synthetic energy settings: only `open_cloud` is estimated, with made-up factors, never CLEER's. */
const ENERGY: EnergyConfigFile = {
  cacheReadRatio: 0.1,
  comparison: { candidate: "open_cloud", baseline: "frontier" },
  monthlyAnswers: [1000, 10000],
  phoneCharge: { wh: 19, source: "Test source", url: "https://example.org" },
  facility: { method: "TEST-METHOD", hostUplift: 2, idleCapacity: 1, powerUsageEffectiveness: 1 },
  configurations: { open_cloud: { release: "TEST-01", cleerModel: "model-a" } }
}
const MADE_UP_FACTORS = new Map([
  [
    sourceKey({ release: "TEST-01", cleerModel: "model-a" }),
    { inputWhPerToken: 0.001, inputSdWhPerToken: null, outputWhPerToken: 0.01, outputSdWhPerToken: null }
  ]
])

/** Records a request as the backend would for an evaluation run, through the trace store. */
const recordRequest = (url: string, requestId: string, modelConfig: string, evaluationRunId: string | null) =>
  Effect.gen(function* () {
    const store = yield* TraceStore
    yield* store.write({
      requestId,
      receivedAt: new Date("2026-11-27T16:50:00Z"),
      question: "Can my rent go up?",
      modelConfig,
      modelId: `${modelConfig}-model`,
      modelSettings: {},
      evaluationRunId,
      cities: ["sf"],
      promptVersion: "test",
      unavailableServers: [],
      latencyMs: 500,
      trace: { ...emptyTrace, steps: 1, outcome: "answered", inputTokens: 900, outputTokens: 120 }
    })
  }).pipe(
    Effect.provide(
      TraceStore.layer.pipe(
        Layer.provide(Layer.succeed(AgentConfig, CONFIG)),
        Layer.provide(Layer.succeed(AppDatabaseConfig, { url: Redacted.make(url) }))
      )
    )
  )

/** The groups these tests do not ask, as handlers that are never run. */
const UnaskedGroups = Layer.mergeAll(
  HttpApiBuilder.group(PolicyHuisApi, "questions", (handlers) =>
    Effect.succeed(handlers.handle("ask", () => Effect.die("not asked in these tests")))
  ),
  HttpApiBuilder.group(PolicyHuisApi, "models", (handlers) =>
    Effect.succeed(handlers.handle("list", () => Effect.die("not asked in these tests")))
  ),
  HttpApiBuilder.group(PolicyHuisApi, "cities", (handlers) =>
    Effect.succeed(handlers.handle("list", () => Effect.die("not asked in these tests")))
  )
)

/** The environment file a pinned comparison is reported against. */
const ENVIRONMENT_FILE = "test.yaml"

/**
 * A backend on a local port with only the evaluations endpoint answering, writing to `url`, its dashboard pinned to
 * `pinned` when given.
 */
const backend = (url: string, pinned: string | null = null) =>
  HttpRouter.serve(
    HttpApiBuilder.layer(PolicyHuisApi).pipe(Layer.provide(Layer.mergeAll(EvaluationsLive, UnaskedGroups))),
    {
      disableListenLog: true,
      disableLogger: true
    }
  ).pipe(
    Layer.provide(ComparisonStore.layer),
    Layer.provide(Layer.succeed(DashboardConfig, { pinned, path: ENVIRONMENT_FILE })),
    Layer.provide(Layer.succeed(AgentConfig, CONFIG)),
    Layer.provide(Layer.succeed(EnergyConfig, ENERGY)),
    Layer.provide(Layer.succeed(FactorStore, { factorsFor: () => Effect.succeed(MADE_UP_FACTORS) })),
    Layer.provide(Layer.succeed(AppDatabaseConfig, { url: Redacted.make(url) })),
    Layer.provideMerge(NodeHttpServer.layerTest)
  )

/** Posts `posted` to the evaluations endpoint with the typed client. */
const post = (url: string, posted: PostedComparison) =>
  Effect.gen(function* () {
    const client = yield* HttpApiClient.make(PolicyHuisApi)
    return yield* client.evaluations.post({ payload: posted })
  }).pipe(Effect.provide(backend(url)))

/** The comparison the dashboard shows, as it reads it, from a backend pinned to `pinned` when given. */
const latest = (url: string, pinned: string | null = null) =>
  Effect.gen(function* () {
    const client = yield* HttpApiClient.make(PolicyHuisApi)
    return yield* client.evaluations.latest()
  }).pipe(Effect.provide(backend(url, pinned)))

/** One question's answers in a comparison, as the dashboard reads them when a row is opened. */
const question = (url: string, comparisonId: string, questionId: string) =>
  Effect.gen(function* () {
    const client = yield* HttpApiClient.make(PolicyHuisApi)
    return yield* client.evaluations.question({ params: { comparisonId, questionId } })
  }).pipe(Effect.provide(backend(url)))

/** Posts `posted` as raw JSON, for the response's status. */
const postStatus = (url: string, posted: PostedComparison) =>
  Effect.gen(function* () {
    const body = yield* Schema.encodeEffect(PostedComparison)(posted)
    const request = yield* HttpClientRequest.post("/api/v1/evaluation-comparisons").pipe(
      HttpClientRequest.bodyJson(body)
    )
    const response = yield* HttpClient.execute(request)
    return response.status
  }).pipe(Effect.provide(backend(url)))

const counts = (url: string) =>
  query(
    url,
    `SELECT
       (SELECT count(*)::int FROM app.evaluation_comparisons) AS comparisons,
       (SELECT count(*)::int FROM app.evaluation_questions) AS questions,
       (SELECT count(*)::int FROM app.evaluation_checks) AS checks,
       (SELECT count(*)::int FROM app.evaluation_answers) AS answers,
       (SELECT count(*)::int FROM app.evaluation_check_results) AS results`
  )

const reset = (url: string) =>
  query(
    url,
    `TRUNCATE app.evaluation_check_results, app.evaluation_answers, app.evaluation_checks, app.evaluation_questions,
       app.evaluation_question_sets, app.evaluation_comparisons, app.tool_calls, app.requests`
  )

layer(Database.layer, { timeout: 120_000 })("POST /api/v1/evaluation-comparisons", (it) => {
  describe("a consistent comparison", () => {
    it.effect("is stored, every answer and check result a row, its requests linked", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", OPEN_RUN)
        yield* recordRequest(url, FRONTIER_REQUEST, "frontier", FRONTIER_RUN)
        const received = yield* post(
          url,
          comparison([
            answer("open_cloud", { requestId: OPEN_REQUEST }),
            answer("frontier", {
              requestId: FRONTIER_REQUEST,
              outcome: "failed",
              checks: [
                { check: "completed", pass: true, reason: null },
                { check: "citesFigures", pass: false, reason: "1.6% has no citation" }
              ]
            }),
            answer("frontier", {
              questionId: "sf-test-02",
              outcome: "error",
              error: "The stream ended without Complete",
              checks: []
            })
          ])
        )
        expect(received).toEqual({ comparisonId: COMPARISON_ID, unrecordedRequests: [] })
        expect(yield* counts(url)).toEqual([{ comparisons: 1, questions: 2, checks: 2, answers: 3, results: 4 }])
        const failed = yield* query(
          url,
          `SELECT a.configuration, a.attempt, a.request_id::text AS request_id, r.reason
           FROM app.evaluation_answers AS a JOIN app.evaluation_check_results AS r USING (answer_id)
           WHERE NOT r.pass`
        )
        expect(failed).toEqual([
          { configuration: "frontier", attempt: 1, request_id: FRONTIER_REQUEST, reason: "1.6% has no citation" }
        ])
      })
    )

    it.effect("posted again, answers the same and changes nothing, even with different answers", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", OPEN_RUN)
        const first = yield* post(url, comparison([answer("open_cloud", { requestId: OPEN_REQUEST })]))
        const [before] = yield* query(url, "SELECT posted_at FROM app.evaluation_comparisons")
        const again = yield* post(url, comparison([answer("open_cloud", { requestId: OPEN_REQUEST })]))
        const different = yield* post(url, comparison([answer("frontier")]))
        expect([again, different]).toEqual([first, first])
        expect(yield* query(url, "SELECT posted_at FROM app.evaluation_comparisons")).toEqual([before])
        expect(yield* counts(url)).toEqual([{ comparisons: 1, questions: 2, checks: 2, answers: 1, results: 2 }])
      })
    )

    it.effect("stores an answer whose request the backend has no record of without it, and names the request", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", OPEN_RUN)
        const posted = comparison([
          answer("open_cloud", { requestId: OPEN_REQUEST }),
          answer("frontier", { requestId: FRONTIER_REQUEST })
        ])
        const received = yield* post(url, posted)
        expect(received).toEqual({ comparisonId: COMPARISON_ID, unrecordedRequests: [FRONTIER_REQUEST] })
        expect(yield* post(url, posted)).toEqual(received)
        const stored = yield* query(
          url,
          "SELECT configuration, request_id::text AS request_id FROM app.evaluation_answers ORDER BY configuration"
        )
        expect(stored).toEqual([
          { configuration: "frontier", request_id: null },
          { configuration: "open_cloud", request_id: OPEN_REQUEST }
        ])
      })
    )
  })

  describe("the status", () => {
    it.effect("is 201 for the first post and for a repeat", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        const posted = comparison([answer("open_cloud")])
        expect([yield* postStatus(url, posted), yield* postStatus(url, posted)]).toEqual([201, 201])
      })
    )

    it.effect("is 400 for a comparison that contradicts itself", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        expect(yield* postStatus(url, comparison([answer("open_cloud", { questionId: "sf-test-99" })]))).toBe(400)
      })
    )
  })

  describe("an inconsistent comparison", () => {
    it.effect("is refused with its problems and writes nothing", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", null)
        yield* recordRequest(url, FRONTIER_REQUEST, "open_cloud", OPEN_RUN)
        const refused = yield* post(
          url,
          comparison([
            answer("open_cloud", { requestId: OPEN_REQUEST }),
            answer("frontier", { requestId: FRONTIER_REQUEST })
          ])
        ).pipe(Effect.flip)
        expect(refused._tag).toBe("InvalidComparison")
        if (refused._tag !== "InvalidComparison") return
        expect(refused.problems).toEqual([
          `Request ${OPEN_REQUEST} was not part of an evaluation run`,
          `Request ${FRONTIER_REQUEST} was answered by open_cloud, not frontier`
        ])
        expect(yield* counts(url)).toEqual([{ comparisons: 0, questions: 0, checks: 0, answers: 0, results: 0 }])
      })
    )

    it.effect("that contradicts itself is refused before the database is read", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        const refused = yield* post(url, comparison([answer("open_cloud", { questionId: "sf-test-99" })])).pipe(
          Effect.flip
        )
        expect(refused._tag === "InvalidComparison" ? refused.problems : []).toEqual([
          "open_cloud's answer to sf-test-99 is to a question the comparison does not declare"
        ])
      })
    )
  })

  describe("GET /api/v1/evaluation-comparisons/latest", () => {
    it.effect("is null before any comparison is posted", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        expect(yield* latest(url)).toBeNull()
      })
    )

    it.effect("is the comparison that started last, whichever was posted last", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* post(url, comparison([answer("open_cloud")], { startedAt: "2026-11-28T12:00:00.000Z" }))
        yield* post(
          url,
          comparison([answer("open_cloud")], { comparisonId: EARLIER_ID, startedAt: "2026-11-20T12:00:00.000Z" })
        )
        expect((yield* latest(url))?.comparisonId).toBe(COMPARISON_ID)
      })
    )

    it.effect("is the pinned comparison when the environment pins one, though a later one is stored", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* post(
          url,
          comparison([answer("open_cloud")], { comparisonId: EARLIER_ID, startedAt: "2026-11-20T12:00:00.000Z" })
        )
        yield* post(url, comparison([answer("open_cloud")], { startedAt: "2026-11-28T12:00:00.000Z" }))
        expect((yield* latest(url, EARLIER_ID))?.comparisonId).toBe(EARLIER_ID)
      })
    )

    it.effect("fails at startup, naming the environment file, when the pinned comparison is not stored", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* post(url, comparison([answer("open_cloud")]))
        const failure = yield* Effect.flip(latest(url, EARLIER_ID))
        expect(failure).toMatchObject({
          _tag: "ConfigFileError",
          path: ENVIRONMENT_FILE,
          message: `dashboard.comparison "${EARLIER_ID}" is not a stored comparison`
        })
      })
    )

    it.effect("tallies the posted comparison, with each run's model from its requests", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", OPEN_RUN)
        yield* recordRequest(url, FRONTIER_REQUEST, "frontier", FRONTIER_RUN)
        yield* post(
          url,
          comparison([
            answer("open_cloud", { requestId: OPEN_REQUEST }),
            answer("frontier", {
              requestId: FRONTIER_REQUEST,
              outcome: "failed",
              checks: [
                { check: "completed", pass: true, reason: null },
                { check: "citesFigures", pass: false, reason: "1.6% has no citation" }
              ]
            })
          ])
        )
        const read = yield* latest(url)
        expect(read?.comparisonId).toBe(COMPARISON_ID)
        expect(read?.questionCount).toBe(2)
        expect(
          read?.runs.map(({ configuration, label, modelId, answers, passed, errors, passRate }) => ({
            configuration,
            label,
            modelId,
            answers,
            passed,
            errors,
            passRate
          }))
        ).toEqual([
          {
            configuration: "open_cloud",
            label: "Test model",
            modelId: "open_cloud-model",
            answers: 1,
            passed: 1,
            errors: 0,
            passRate: 1
          },
          {
            configuration: "frontier",
            label: "frontier",
            modelId: "frontier-model",
            answers: 1,
            passed: 0,
            errors: 0,
            passRate: 0
          }
        ])
        const first = read?.questions.find((question) => question.questionId === "sf-test-01")
        expect(
          first?.results.map(({ configuration, verdict, failures }) => ({ configuration, verdict, failures }))
        ).toEqual([
          { configuration: "open_cloud", verdict: "passed", failures: [] },
          { configuration: "frontier", verdict: "failed", failures: ["Stated a figure without a source"] }
        ])
        expect([first?.differs, first?.failedIn, first?.errored]).toEqual([true, ["frontier"], false])
        expect(read?.questions.find((question) => question.questionId === "sf-test-02")?.results).toEqual([])
        expect(read?.questionTallies).toEqual({
          all: 2,
          differ: 1,
          errored: 0,
          failedIn: [
            { configuration: "open_cloud", questions: 0 },
            { configuration: "frontier", questions: 1 }
          ]
        })
        // 900 input tokens, none read from cache, and 120 output: (900 × 0.001 + 120 × 0.01) × 2 = 4.2 Wh.
        const energy = read?.runs[0]?.energy
        expect(energy?.total.wh).toBeCloseTo(4.2)
        expect(energy?.perAnswer.wh).toBeCloseTo(4.2)
        expect(energy?.perCorrectAnswer?.wh).toBeCloseTo(4.2)
        expect([energy?.total.lowWh, energy?.total.highWh]).toEqual([energy?.total.wh, energy?.total.wh])
        expect([energy?.tokensPerAnswer, energy?.cachedInputShare]).toEqual([1020, 0])
        expect(first?.results[0]?.wh).toBeCloseTo(4.2)
        expect(read?.phoneCharge.wh).toBe(19)
        expect([energy?.answersEstimated, energy?.answersWithoutCacheSplit, energy?.cleerModel]).toEqual([
          1,
          0,
          "model-a"
        ])
        expect(read?.runs[1]?.energy).toBeNull()
        expect(read?.versus).toMatchObject({
          candidate: "open_cloud",
          baseline: "frontier",
          perCorrectAnswer: null,
          total: null,
          errorDifference: 0,
          monthlySavings: []
        })
        expect(read?.warnings).toEqual([{ severity: "info", text: "Energy is not estimated for the frontier." }])
        expect(read?.conditions.find((row) => row.name === "Model")).toEqual({
          name: "Model",
          values: ["open_cloud-model", "frontier-model"],
          differs: true
        })
      })
    )

    it.effect("serves one question's answers in full, each check worded for its outcome", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* reset(url)
        yield* recordRequest(url, OPEN_REQUEST, "open_cloud", OPEN_RUN)
        yield* post(
          url,
          comparison([
            answer("open_cloud", { requestId: OPEN_REQUEST }),
            answer("frontier", {
              outcome: "failed",
              checks: [
                { check: "completed", pass: true, reason: null },
                { check: "citesFigures", pass: false, reason: "1.6% has no citation" }
              ]
            })
          ])
        )
        const detail = yield* question(url, COMPARISON_ID, "sf-test-01")
        expect(detail.question).toBe("Can my rent go up?")
        expect(detail.answers.map(({ configuration, outcome, text }) => ({ configuration, outcome, text }))).toEqual([
          { configuration: "open_cloud", outcome: "passed", text: "" },
          { configuration: "frontier", outcome: "failed", text: null }
        ])
        expect(detail.answers[0]?.wh).toBeCloseTo(4.2)
        expect(detail.answers[1]?.checks.find((check) => check.check === "citesFigures")).toEqual({
          check: "citesFigures",
          pass: false,
          label: "Stated a figure without a source",
          description: "Every figure has a citation.",
          reason: "1.6% has no citation"
        })
        expect(detail.answers[0]?.checks.find((check) => check.check === "citesFigures")?.label).toBe(
          "Cites its figures"
        )
        const missing = yield* question(url, COMPARISON_ID, "sf-test-99").pipe(Effect.flip)
        expect(missing._tag).toBe("QuestionNotFound")
      })
    )
  })
})

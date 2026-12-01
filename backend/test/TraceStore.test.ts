import { describe, expect, it, layer } from "@effect/vitest"
import { PostgreSqlContainer } from "@testcontainers/postgresql"
import { Context, Duration, Effect, Fiber, Layer, Redacted } from "effect"
import pg from "pg"

import type { AgentConfigFile } from "../src/config/AgentConfig.ts"
import { AgentConfig } from "../src/config/AgentConfig.ts"
import { AppDatabaseConfig } from "../src/config/BackendConfig.ts"
import { runMigrations } from "../src/db/Migrations.ts"
import type { Trace } from "../src/trace/Trace.ts"
import { emptyTrace } from "../src/trace/Trace.ts"
import type { TraceRecord } from "../src/trace/TraceStore.ts"
import { TraceStore } from "../src/trace/TraceStore.ts"

const POSTGRES_IMAGE = "postgres:17"

/** A throwaway Postgres, as its connection URL. */
class Database extends Context.Service<Database, string>()("test/Database") {
  static readonly layer = Layer.effect(
    this,
    Effect.acquireRelease(
      Effect.tryPromise(() => new PostgreSqlContainer(POSTGRES_IMAGE).start()),
      (started) => Effect.promise(() => started.stop())
    ).pipe(Effect.map((started) => started.getConnectionUri()))
  )
}

const query = (url: string, text: string) =>
  Effect.acquireUseRelease(
    Effect.sync(() => new pg.Client({ connectionString: url })),
    (client) =>
      Effect.tryPromise(async (): Promise<ReadonlyArray<unknown>> => {
        await client.connect()
        const result = await client.query<Record<string, unknown>>(text)
        return result.rows
      }),
    (client) => Effect.promise(() => client.end())
  )

/** Synthetic settings; the trace store reads only `trace`. */
const CONFIG: AgentConfigFile = {
  model: {
    default: "local",
    offered: ["local"],
    configurations: {
      local: {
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

/** Writes `record` with a trace store on `url`, under `config`. */
const write = (url: string, written: TraceRecord, config: AgentConfigFile = CONFIG) =>
  Effect.gen(function* () {
    const store = yield* TraceStore
    return yield* store.write(written)
  }).pipe(Effect.provide(storeFor(url, config)))

const storeFor = (url: string, config: AgentConfigFile) =>
  TraceStore.layer.pipe(
    Layer.provide(Layer.succeed(AgentConfig, config)),
    Layer.provide(Layer.succeed(AppDatabaseConfig, { url: Redacted.make(url) }))
  )

const call = (callId: string, step: number) => ({
  callId,
  providerCallId: "call_0",
  step,
  tool: "sf_lookup",
  arguments: { key: String(step) },
  outcome: "success" as const,
  result: { value: String(step) },
  startedAt: 1_000,
  endedAt: 1_200
})

const record = (requestId: string, trace: Trace): TraceRecord => ({
  requestId,
  receivedAt: new Date("2026-11-05T12:00:00Z"),
  question: "What is the word?",
  modelConfig: "local",
  modelId: "test-model",
  modelSettings: { reasoning_effort: "low" },
  evaluationRunId: null,
  cities: ["sf"],
  promptVersion: "test",
  unavailableServers: [],
  latencyMs: 500,
  trace
})

/** `CONFIG` retrying a failed write up to five times, from 200 milliseconds. */
const RETRYING: AgentConfigFile = {
  ...CONFIG,
  trace: { ...CONFIG.trace, writeRetries: 5, writeRetryBaseDelay: Duration.millis(200) }
}

layer(Database.layer, { timeout: 120_000 })("app schema", (it) => {
  it.effect("writes nothing, and succeeds, when the request is already written", () =>
    Effect.gen(function* () {
      const url = yield* Database
      yield* runMigrations(Redacted.make(url))
      const requestId = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b"
      const written = record(requestId, {
        ...emptyTrace,
        steps: 1,
        outcome: "answered",
        toolCalls: [call("33333333-3333-4333-8333-333333333333", 0)]
      })
      yield* write(url, written)
      yield* write(url, written)
      const rows = yield* query(
        url,
        `SELECT (SELECT count(*)::int FROM app.requests WHERE request_id = '${requestId}') AS requests,
                (SELECT count(*)::int FROM app.tool_calls WHERE request_id = '${requestId}') AS calls`
      )
      expect(rows).toEqual([{ requests: 1, calls: 1 }])
    })
  )

  it.effect("writes calls whose provider reused a call ID across steps", () =>
    Effect.gen(function* () {
      const url = yield* Database
      yield* runMigrations(Redacted.make(url))
      const requestId = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d"
      yield* write(
        url,
        record(requestId, {
          ...emptyTrace,
          steps: 2,
          outcome: "answered",
          toolCalls: [call("11111111-1111-4111-8111-111111111111", 0), call("22222222-2222-4222-8222-222222222222", 1)]
        })
      )
      const rows = yield* query(
        url,
        `SELECT call_id::text AS call_id, provider_call_id, step FROM app.tool_calls
         WHERE request_id = '${requestId}' ORDER BY step`
      )
      expect(rows).toEqual([
        { call_id: "11111111-1111-4111-8111-111111111111", provider_call_id: "call_0", step: 0 },
        { call_id: "22222222-2222-4222-8222-222222222222", provider_call_id: "call_0", step: 1 }
      ])
    })
  )

  it.effect("records the model's settings, the evaluation run and the cities", () =>
    Effect.gen(function* () {
      const url = yield* Database
      yield* runMigrations(Redacted.make(url))
      const requestId = "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f"
      const runId = "0f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f"
      yield* write(url, {
        ...record(requestId, { ...emptyTrace, outcome: "answered" }),
        evaluationRunId: runId,
        cities: ["sf", "ams"]
      })
      const rows = yield* query(
        url,
        `SELECT model_settings, evaluation_run_id::text AS evaluation_run_id, cities FROM app.requests
         WHERE request_id = '${requestId}'`
      )
      expect(rows).toEqual([
        { model_settings: { reasoning_effort: "low" }, evaluation_run_id: runId, cities: ["sf", "ams"] }
      ])
    })
  )
  it.effect("records the cache and reasoning counts, leaving an unreported one null", () =>
    Effect.gen(function* () {
      const url = yield* Database
      yield* runMigrations(Redacted.make(url))
      const requestId = "6e7f8091-a2b3-4c4d-9e5f-6a7b8c9d0e1f"
      yield* write(
        url,
        record(requestId, {
          ...emptyTrace,
          outcome: "answered",
          cacheReadTokens: 900,
          cacheWriteTokens: null,
          reasoningTokens: 12
        })
      )
      const rows = yield* query(
        url,
        `SELECT cache_read_tokens, cache_write_tokens, reasoning_tokens FROM app.requests
         WHERE request_id = '${requestId}'`
      )
      expect(rows).toEqual([{ cache_read_tokens: 900, cache_write_tokens: null, reasoning_tokens: 12 }])
    })
  )
})

describe("TraceStore retrying", () => {
  it.live(
    "retries a failed write until the database accepts it",
    () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* query(url, "CREATE DATABASE retried")
        const retried = url.replace(/\/[^/?]+(\?|$)/, "/retried$1")
        const requestId = "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c"
        const writing = yield* Effect.forkChild(write(retried, record(requestId, emptyTrace), RETRYING))
        yield* Effect.sleep(Duration.millis(100))
        yield* runMigrations(Redacted.make(retried))
        yield* Fiber.join(writing)
        const rows = yield* query(
          retried,
          `SELECT count(*)::int AS n FROM app.requests WHERE request_id = '${requestId}'`
        )
        expect(rows).toEqual([{ n: 1 }])
      }).pipe(Effect.provide(Database.layer)),
    120_000
  )
})

describe("TraceStore without its database", () => {
  layer(Layer.empty)((it) => {
    it.effect("fails the write with TraceWriteFailed instead of waiting", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          write("postgresql://u:p@127.0.0.1:1/db", record("3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f", emptyTrace))
        )
        expect(error._tag).toBe("TraceWriteFailed")
      })
    )
  })
})

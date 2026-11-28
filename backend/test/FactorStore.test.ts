import { describe, expect, layer } from "@effect/vitest"
import { PostgreSqlContainer } from "@testcontainers/postgresql"
import { Context, Effect, Layer, Redacted } from "effect"
import pg from "pg"

import { AppDatabaseConfig } from "../src/config/BackendConfig.ts"
import { FactorStore, sourceKey } from "../src/energy/FactorStore.ts"

class Database extends Context.Service<Database, string>()("test/Database") {
  static readonly layer = Layer.effect(
    this,
    Effect.acquireRelease(
      Effect.tryPromise(() => new PostgreSqlContainer("postgres:17").start()),
      (started) => Effect.promise(() => started.stop())
    ).pipe(Effect.map((started) => started.getConnectionUri()))
  )
}

const run = (url: string, text: string) =>
  Effect.acquireUseRelease(
    Effect.sync(() => new pg.Client({ connectionString: url })),
    (client) =>
      Effect.tryPromise(async () => {
        await client.connect()
        await client.query(text)
      }),
    (client) => Effect.promise(() => client.end())
  )

const factorsFor = (url: string, sources: Parameters<FactorStore["Service"]["factorsFor"]>[0]) =>
  Effect.gen(function* () {
    const store = yield* FactorStore
    return yield* store.factorsFor(sources)
  }).pipe(
    Effect.provide(FactorStore.layer.pipe(Layer.provide(Layer.succeed(AppDatabaseConfig, { url: Redacted.make(url) }))))
  )

const SOURCE = { release: "TEST-01", cleerModel: "model-a" }

layer(Database.layer, { timeout: 120_000 })("FactorStore", (it) => {
  describe("without the energy schema", () => {
    it.effect("finds no factors, rather than failing", () =>
      Effect.gen(function* () {
        const url = yield* Database
        expect((yield* factorsFor(url, [SOURCE])).size).toBe(0)
      })
    )
  })

  describe("with made-up factors loaded", () => {
    it.effect("reads the named sources' factors, a missing deviation as null", () =>
      Effect.gen(function* () {
        const url = yield* Database
        yield* run(
          url,
          `CREATE SCHEMA IF NOT EXISTS energy;
           CREATE TABLE IF NOT EXISTS energy.cleer_factors (
             release text, cleer_model text, input_wh_per_token numeric, input_sd_wh_per_token numeric,
             output_wh_per_token numeric, output_sd_wh_per_token numeric);
           TRUNCATE energy.cleer_factors;
           INSERT INTO energy.cleer_factors VALUES
             ('TEST-01', 'model-a', 4.0E-06, NULL, 2.5E-05, NULL),
             ('TEST-01', 'model-b', 1.0E-06, 1.0E-07, 1.0E-05, 2.0E-06)`
        )
        const found = yield* factorsFor(url, [SOURCE, { release: "TEST-01", cleerModel: "missing" }])
        expect([...found.keys()]).toEqual([sourceKey(SOURCE)])
        expect(found.get(sourceKey(SOURCE))).toEqual({
          inputWhPerToken: 0.000004,
          inputSdWhPerToken: null,
          outputWhPerToken: 0.000025,
          outputSdWhPerToken: null
        })
      })
    )
  })
})

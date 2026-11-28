import { Context, Effect, Layer, Predicate, Redacted, Schema } from "effect"
import pg from "pg"

import { AppDatabaseConfig } from "../config/BackendConfig.ts"
import type { EnergySource } from "../config/EnergyConfig.ts"
import type { Factors } from "./Estimate.ts"

export class FactorReadFailed extends Schema.TaggedError<FactorReadFailed>()("FactorReadFailed", {
  message: Schema.String
}) {}

/** The key a source's factors are found under. */
export const sourceKey = (source: EnergySource): string => `${source.release}\u0000${source.cleerModel}`

/** Postgres's error code for a table that does not exist. */
const UNDEFINED_TABLE = "42P01"

const NumericText = Schema.NumberFromString
const FactorRow = Schema.Struct({
  release: Schema.String,
  cleer_model: Schema.String,
  input_wh_per_token: NumericText,
  input_sd_wh_per_token: Schema.NullOr(NumericText),
  output_wh_per_token: NumericText,
  output_sd_wh_per_token: Schema.NullOr(NumericText)
})
const decodeRows = Schema.decodeUnknownSync(Schema.Array(FactorRow))

const isUndefinedTable = (cause: unknown): boolean =>
  Predicate.hasProperty(cause, "code") && cause.code === UNDEFINED_TABLE

/**
 * The CLEER factors in `energy.cleer_factors`, which `energy/ingest` loads into the `app` database. They are read on
 * each request, so a newly loaded file needs no restart, and never logged or sent: only estimates computed from them
 * leave the backend.
 */
export class FactorStore extends Context.Service<
  FactorStore,
  {
    /** The factors of each source found, by `sourceKey`; empty when the table has not been created. */
    readonly factorsFor: (
      sources: ReadonlyArray<EnergySource>
    ) => Effect.Effect<ReadonlyMap<string, Factors>, FactorReadFailed>
  }
>()("backend/FactorStore") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { url } = yield* AppDatabaseConfig
      const pool = yield* Effect.acquireRelease(
        Effect.sync(() => new pg.Pool({ connectionString: Redacted.value(url), max: 1 })),
        (opened) => Effect.promise(() => opened.end())
      )
      return {
        factorsFor: (sources: ReadonlyArray<EnergySource>) =>
          sources.length === 0
            ? Effect.succeed(new Map<string, Factors>())
            : Effect.tryPromise({
                try: async () => {
                  try {
                    const result = await pool.query(
                      `SELECT release, cleer_model, input_wh_per_token::text, input_sd_wh_per_token::text,
                              output_wh_per_token::text, output_sd_wh_per_token::text
                       FROM energy.cleer_factors
                       WHERE (release, cleer_model) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
                      [sources.map((source) => source.release), sources.map((source) => source.cleerModel)]
                    )
                    return decodeRows(result.rows)
                  } catch (cause) {
                    if (isUndefinedTable(cause)) return []
                    throw cause
                  }
                },
                catch: (cause) =>
                  new FactorReadFailed({ message: `energy.cleer_factors could not be read: ${String(cause)}` })
              }).pipe(
                Effect.map(
                  (rows) =>
                    new Map(
                      rows.map((row): [string, Factors] => [
                        sourceKey({ release: row.release, cleerModel: row.cleer_model }),
                        {
                          inputWhPerToken: row.input_wh_per_token,
                          inputSdWhPerToken: row.input_sd_wh_per_token,
                          outputWhPerToken: row.output_wh_per_token,
                          outputSdWhPerToken: row.output_sd_wh_per_token
                        }
                      ])
                    )
                )
              )
      }
    })
  )
}

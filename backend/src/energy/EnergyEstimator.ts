import { Context, Effect, Layer } from "effect"

import type { EnergyEstimate, Usage } from "@policyhuis/protocol/QuestionsApi"

import { EnergyConfig } from "../config/EnergyConfig.ts"
import { estimateAnswer } from "./Estimate.ts"
import { FactorStore, sourceKey } from "./FactorStore.ts"

/**
 * Estimates one answer's energy as it ends, from its token counts and the factors `energy.yaml` names for its
 * configuration, read from `energy.cleer_factors` each time. Null when `energy.yaml` names no source for the
 * configuration, its factors are not loaded, or they could not be read, which is logged without any value.
 */
export class EnergyEstimator extends Context.Service<
  EnergyEstimator,
  { readonly estimate: (configuration: string, usage: Usage) => Effect.Effect<EnergyEstimate | null> }
>()("backend/EnergyEstimator") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const config = yield* EnergyConfig
      const store = yield* FactorStore
      return {
        estimate: Effect.fn("EnergyEstimator.estimate")(function* (configuration: string, usage: Usage) {
          const source = config.configurations[configuration]
          if (source === undefined) return null
          const factors = yield* store.factorsFor([source]).pipe(
            Effect.map((found) => found.get(sourceKey(source)) ?? null),
            Effect.catchTag("FactorReadFailed", (error) =>
              Effect.as(Effect.logWarning(`The answer's energy was not estimated: ${error.message}`), null)
            )
          )
          if (factors === null) return null
          const { wh } = estimateAnswer(
            {
              inputTokens: usage.inputTokens,
              outputTokens: usage.outputTokens,
              cacheReadTokens: usage.cacheReadTokens
            },
            factors,
            config
          )
          return {
            wh,
            cleerRelease: source.release,
            cleerModel: source.cleerModel,
            caiecVersion: config.facility.method
          }
        })
      }
    })
  )
}

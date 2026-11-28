import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer } from "effect"

import type { Usage } from "@policyhuis/protocol/QuestionsApi"

import type { EnergyConfigFile } from "../src/config/EnergyConfig.ts"
import { EnergyConfig } from "../src/config/EnergyConfig.ts"
import { EnergyEstimator } from "../src/energy/EnergyEstimator.ts"
import type { Factors } from "../src/energy/Estimate.ts"
import { FactorReadFailed, FactorStore, sourceKey } from "../src/energy/FactorStore.ts"

/** Made-up settings and factors, chosen so the arithmetic is easy to follow; never CLEER's. */
const CONFIG: EnergyConfigFile = {
  cacheReadRatio: 0.1,
  comparison: { candidate: "open_cloud", baseline: "frontier" },
  monthlyAnswers: [1000, 10000],
  phoneCharge: { wh: 19, source: "Test source", url: "https://example.org" },
  facility: { method: "TEST-METHOD", hostUplift: 2, idleCapacity: 1, powerUsageEffectiveness: 1 },
  configurations: {
    open_cloud: { release: "TEST-01", cleerModel: "model-a" },
    frontier: { release: "TEST-01", cleerModel: "model-b" }
  }
}
const FACTORS: Factors = {
  inputWhPerToken: 0.001,
  inputSdWhPerToken: 0.0002,
  outputWhPerToken: 0.01,
  outputSdWhPerToken: 0.004
}
const USAGE: Usage = {
  inputTokens: 1000,
  outputTokens: 50,
  cacheReadTokens: 600,
  cacheWriteTokens: null,
  reasoningTokens: null
}

const estimate = (configuration: string, factorsFor: FactorStore["Service"]["factorsFor"]) =>
  Effect.gen(function* () {
    const estimator = yield* EnergyEstimator
    return yield* estimator.estimate(configuration, USAGE)
  }).pipe(
    Effect.provide(
      EnergyEstimator.layer.pipe(
        Layer.provide(Layer.succeed(EnergyConfig, CONFIG)),
        Layer.provide(Layer.succeed(FactorStore, { factorsFor }))
      )
    )
  )

const loaded = () => Effect.succeed(new Map([[sourceKey({ release: "TEST-01", cleerModel: "model-a" }), FACTORS]]))

describe("EnergyEstimator", () => {
  it.effect("estimates an answer at the factors' mean, naming the release, CLEER model and method", () =>
    Effect.gen(function* () {
      // (1,000 − 600) uncached + 600 × 0.1 = 460 input tokens' worth; (460 × 0.001 + 50 × 0.01) × 2 = 1.92 Wh.
      const energy = yield* estimate("open_cloud", loaded)
      expect(energy?.wh).toBeCloseTo(1.92)
      expect(energy === null ? null : { ...energy, wh: 0 }).toEqual({
        wh: 0,
        cleerRelease: "TEST-01",
        cleerModel: "model-a",
        caiecVersion: "TEST-METHOD"
      })
    })
  )

  it.effect("estimates nothing for a configuration energy.yaml names no source for", () =>
    Effect.gen(function* () {
      expect(yield* estimate("local", loaded)).toBeNull()
    })
  )

  it.effect("estimates nothing when the configuration's factors are not loaded", () =>
    Effect.gen(function* () {
      expect(yield* estimate("frontier", loaded)).toBeNull()
    })
  )

  it.effect("estimates nothing when the factors cannot be read", () =>
    Effect.gen(function* () {
      expect(
        yield* estimate("open_cloud", () => Effect.fail(new FactorReadFailed({ message: "connection refused" })))
      ).toBeNull()
    })
  )
})

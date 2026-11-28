import { describe, expect, it } from "@effect/vitest"

import type { EnergyConfigFile } from "../src/config/EnergyConfig.ts"
import { binEdges, estimateAnswer, facilityMultiplier, histogram, summarizeRun } from "../src/energy/Estimate.ts"

/** Made-up settings and factors, chosen so the arithmetic is easy to follow; never CLEER's. */
const CONFIG: EnergyConfigFile = {
  cacheReadRatio: 0.1,
  comparison: { candidate: "open_cloud", baseline: "frontier" },
  monthlyAnswers: [1000, 10000],
  phoneCharge: { wh: 19, source: "Test source", url: "https://example.org" },
  facility: { method: "TEST", hostUplift: 1.5, idleCapacity: 1.1, powerUsageEffectiveness: 1.45 },
  configurations: {}
}
const FACTORS = { inputWhPerToken: 0.001, inputSdWhPerToken: 0.0002, outputWhPerToken: 0.01, outputSdWhPerToken: 0.004 }

describe("estimateAnswer", () => {
  it("counts a cache read at the ratio and the rest of the input in full, times the facility multiplier", () => {
    const multiplier = facilityMultiplier(CONFIG)
    expect(multiplier).toBeCloseTo(2.3925)
    // (1,000 − 600) uncached + 600 × 0.1 = 460 input tokens' worth; 460 × 0.001 + 50 × 0.01 = 0.96 Wh at the accelerator.
    const energy = estimateAnswer({ inputTokens: 1000, outputTokens: 50, cacheReadTokens: 600 }, FACTORS, CONFIG)
    expect(energy.wh).toBeCloseTo(0.96 * multiplier)
    // 460 × 0.0008 + 50 × 0.006 = 0.668; 460 × 0.0012 + 50 × 0.014 = 1.252.
    expect(energy.lowWh).toBeCloseTo(0.668 * multiplier)
    expect(energy.highWh).toBeCloseTo(1.252 * multiplier)
    expect(energy.cacheSplit).toBe(true)
  })

  it("counts every input token uncached when the provider reported no cache reads", () => {
    const energy = estimateAnswer({ inputTokens: 1000, outputTokens: 50, cacheReadTokens: null }, FACTORS, CONFIG)
    expect(energy.wh).toBeCloseTo(1.5 * facilityMultiplier(CONFIG))
    expect(energy.cacheSplit).toBe(false)
  })

  it("gives measured factors, with no deviation, no range", () => {
    const measured = { ...FACTORS, inputSdWhPerToken: null, outputSdWhPerToken: null }
    const energy = estimateAnswer({ inputTokens: 100, outputTokens: 10, cacheReadTokens: 0 }, measured, CONFIG)
    expect([energy.lowWh, energy.highWh]).toEqual([energy.wh, energy.wh])
  })
})

describe("summarizeRun", () => {
  const at = (wh: number, cacheSplit = true) => ({ wh, lowWh: wh / 2, highWh: wh * 2, cacheSplit })

  it("gives the totals at the factors' mean, low and high, and counts the answers", () => {
    expect(summarizeRun([at(1), at(3), at(2), at(10, false)])).toEqual({
      totalWh: 16,
      totalLowWh: 8,
      totalHighWh: 32,
      answersEstimated: 4,
      answersWithoutCacheSplit: 1
    })
  })

  it("has no summary without answers", () => {
    expect(summarizeRun([])).toBeNull()
  })
})

describe("histogram", () => {
  it("bins from zero in a round width shared by every run, the top edge inclusive", () => {
    const edges = binEdges([0.05, 0.31, 1.18], 12)
    expect(edges[0]).toBe(0)
    expect(edges[1]).toBeCloseTo(0.1)
    expect(edges.at(-1)).toBeCloseTo(1.2)
    const bins = histogram([0.05, 0.31, 1.2], edges)
    expect(bins.map((bin) => bin.answers)).toEqual([1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1])
  })
})

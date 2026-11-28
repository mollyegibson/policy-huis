import type { EnergyConfigFile } from "../config/EnergyConfig.ts"

/** One CLEER model's per-token accelerator energy, in watt-hours, with its standard deviation where SAIG gave one. */
export interface Factors {
  readonly inputWhPerToken: number
  readonly inputSdWhPerToken: number | null
  readonly outputWhPerToken: number
  readonly outputSdWhPerToken: number | null
}

/** An answer's token counts, as `app.requests` stores them: input includes cache reads and writes. */
export interface AnswerTokens {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number | null
}

/** An answer's facility energy at the factors' mean, mean − 1 SD and mean + 1 SD, in watt-hours. */
export interface AnswerEnergy {
  readonly wh: number
  readonly lowWh: number
  readonly highWh: number
  /** False when the provider reported no cache-read count, so every input token was counted uncached. */
  readonly cacheSplit: boolean
}

/** CAIEC's facility multiplier: host uplift × idle capacity × power usage effectiveness. */
export const facilityMultiplier = (config: EnergyConfigFile): number =>
  config.facility.hostUplift * config.facility.idleCapacity * config.facility.powerUsageEffectiveness

/**
 * An answer's facility energy (CAIEC-0926, sections 4 and 5): a cache read counts `cacheReadRatio` of an input
 * token, a cache write as an uncached input token, and reasoning tokens are within the output count, so
 * `E = ((input − cacheRead) × ē_in + cacheRead × r × ē_in + output × ē_out) × multiplier`. The low and high values
 * use each factor ∓ its deviation, the two deviations taken together, with a factor never below zero.
 */
export const estimateAnswer = (tokens: AnswerTokens, factors: Factors, config: EnergyConfigFile): AnswerEnergy => {
  const cacheRead = tokens.cacheReadTokens ?? 0
  const uncached = Math.max(0, tokens.inputTokens - cacheRead)
  const inputEquivalent = uncached + cacheRead * config.cacheReadRatio
  const multiplier = facilityMultiplier(config)
  const at = (input: number, output: number) =>
    (inputEquivalent * Math.max(0, input) + tokens.outputTokens * Math.max(0, output)) * multiplier
  const inputSd = factors.inputSdWhPerToken ?? 0
  const outputSd = factors.outputSdWhPerToken ?? 0
  return {
    wh: at(factors.inputWhPerToken, factors.outputWhPerToken),
    lowWh: at(factors.inputWhPerToken - inputSd, factors.outputWhPerToken - outputSd),
    highWh: at(factors.inputWhPerToken + inputSd, factors.outputWhPerToken + outputSd),
    cacheSplit: tokens.cacheReadTokens !== null
  }
}

/** The `q` quantile of sorted values, interpolating linearly between the two nearest (Hyndman and Fan's type 7). */
export const quantile = (sorted: ReadonlyArray<number>, q: number): number => {
  if (sorted.length === 0) return Number.NaN
  const position = (sorted.length - 1) * q
  const below = Math.floor(position)
  const lower = sorted[below] ?? Number.NaN
  const upper = sorted[Math.min(below + 1, sorted.length - 1)] ?? lower
  return lower + (upper - lower) * (position - below)
}

const sortedOf = (values: ReadonlyArray<number>) => [...values].sort((a, b) => a - b)

/** A run's energy over its estimated answers, before it is labelled with its source. */
export interface RunTotals {
  readonly medianWh: number
  readonly quartile1Wh: number
  readonly quartile3Wh: number
  readonly medianLowWh: number
  readonly medianHighWh: number
  readonly totalWh: number
  readonly perPassingAnswerWh: number | null
  readonly answersEstimated: number
  readonly answersWithoutCacheSplit: number
}

/**
 * A run's aggregates: the median and quartiles of its answers' estimates, the median of their low and high values,
 * the total, and the total per answer that passed every check (`passed`, null when none did); null when no answer
 * was estimated.
 */
export const summarizeRun = (estimates: ReadonlyArray<AnswerEnergy>, passed: number): RunTotals | null => {
  if (estimates.length === 0) return null
  const values = sortedOf(estimates.map((estimate) => estimate.wh))
  const totalWh = values.reduce((sum, value) => sum + value, 0)
  return {
    medianWh: quantile(values, 0.5),
    quartile1Wh: quantile(values, 0.25),
    quartile3Wh: quantile(values, 0.75),
    medianLowWh: quantile(sortedOf(estimates.map((estimate) => estimate.lowWh)), 0.5),
    medianHighWh: quantile(sortedOf(estimates.map((estimate) => estimate.highWh)), 0.5),
    totalWh,
    perPassingAnswerWh: passed === 0 ? null : totalWh / passed,
    answersEstimated: estimates.length,
    answersWithoutCacheSplit: estimates.filter((estimate) => !estimate.cacheSplit).length
  }
}

/** A "nice" step at or above `rough`: 1, 2, 2.5 or 5 times a power of ten. */
const niceStep = (rough: number): number => {
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].find((multiple) => multiple * power >= rough) ?? 10
  return step * power
}

/** Bins of equal width from zero, shared by every run so their histograms compare: about `count` of them. */
export const binEdges = (values: ReadonlyArray<number>, count = 12): ReadonlyArray<number> => {
  const max = Math.max(0, ...values)
  if (max === 0) return [0, 1]
  const width = niceStep(max / count)
  const bins = Math.max(1, Math.ceil(max / width))
  return Array.from({ length: bins + 1 }, (_, index) => index * width)
}

/** How many of `values` fall in each bin of `edges`; the last bin includes its upper edge. */
export const histogram = (
  values: ReadonlyArray<number>,
  edges: ReadonlyArray<number>
): ReadonlyArray<{ readonly fromWh: number; readonly toWh: number; readonly answers: number }> =>
  edges.slice(0, -1).map((from, index) => {
    const to = edges[index + 1] ?? from
    const last = index === edges.length - 2
    return {
      fromWh: from,
      toWh: to,
      answers: values.filter((value) => value >= from && (last ? value <= to : value < to)).length
    }
  })

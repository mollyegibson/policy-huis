import { Predicate } from "effect"

import type {
  ComparedRun,
  ComparisonWarning,
  ConditionRow,
  EnergyRange,
  QuestionVerdict,
  RelativeChange
} from "@policyhuis/protocol/EvaluationsApi"

/** An energy range divided by `count`, such as a total over the answers it covers; null when `count` is zero. */
export const divideRange = (range: EnergyRange, count: number): EnergyRange | null =>
  count === 0 ? null : { wh: range.wh / count, lowWh: range.lowWh / count, highWh: range.highWh / count }

/**
 * How much `candidate` differs from `baseline`, as a fraction of `baseline` (−0.59 for 59% less), with the range from
 * the two estimates' ranges at their opposite ends; null when `baseline` or either end of its range is zero.
 */
export const relativeChange = (candidate: EnergyRange, baseline: EnergyRange): RelativeChange | null => {
  if (baseline.wh === 0 || baseline.lowWh === 0 || baseline.highWh === 0) return null
  return {
    change: candidate.wh / baseline.wh - 1,
    low: candidate.lowWh / baseline.highWh - 1,
    high: candidate.highWh / baseline.lowWh - 1
  }
}

const Z_95 = 1.959964

/** Wilson's score interval for a proportion of `successes` in `trials`, at 95%. */
export const wilson = (successes: number, trials: number): { readonly low: number; readonly high: number } => {
  const p = successes / trials
  const z2 = Z_95 * Z_95
  const centre = (p + z2 / (2 * trials)) / (1 + z2 / trials)
  const half = (Z_95 / (1 + z2 / trials)) * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))
  return { low: centre - half, high: centre + half }
}

/**
 * Whether `candidate`'s pass rate differs from `baseline`'s: Newcombe's hybrid score interval for the difference of
 * two proportions (Newcombe 1998, method 10) at 95%, from each run's Wilson interval; `tied` when it includes zero, so
 * the difference could be chance. Null when either run has no answers. The runs answered the same questions, but the
 * interval treats them as independent samples, the more cautious of the two ways to compare them.
 */
export const compareAccuracy = (
  candidate: { readonly passed: number; readonly answers: number },
  baseline: { readonly passed: number; readonly answers: number }
): "tied" | "candidate-ahead" | "baseline-ahead" | null => {
  if (candidate.answers === 0 || baseline.answers === 0) return null
  const p1 = candidate.passed / candidate.answers
  const p2 = baseline.passed / baseline.answers
  const i1 = wilson(candidate.passed, candidate.answers)
  const i2 = wilson(baseline.passed, baseline.answers)
  const difference = p1 - p2
  const low = difference - Math.sqrt((p1 - i1.low) ** 2 + (i2.high - p2) ** 2)
  const high = difference + Math.sqrt((i1.high - p1) ** 2 + (p2 - i2.low) ** 2)
  if (low <= 0 && high >= 0) return "tied"
  return difference > 0 ? "candidate-ahead" : "baseline-ahead"
}

/** How a configuration did on a question over its attempts. */
export const verdictOf = (asked: number, passed: number, errors: number): QuestionVerdict => {
  if (passed === asked) return "passed"
  if (errors === asked) return "error"
  if (passed === 0 && errors === 0) return "failed"
  return "mixed"
}

/** A setting's value as text: a string as is, anything else as JSON. */
const settingText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value))

/** A settings object flattened to `a.b` paths, so nested provider options show as rows. */
const flatten = (settings: Readonly<Record<string, unknown>>, prefix = ""): ReadonlyArray<readonly [string, string]> =>
  Object.entries(settings).flatMap(([key, value]) =>
    Predicate.isObject(value) ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, settingText(value)] as const]
  )

/** What each run's requests recorded: its model ID, prompt versions and model settings, one entry per distinct value. */
export interface RecordedConditions {
  readonly modelId: string
  readonly promptVersions: ReadonlyArray<string>
  readonly modelSettings: ReadonlyArray<Readonly<Record<string, unknown>>>
}

/**
 * The conditions each run answered under, in `runs` order: its model, prompt version and each model setting, with
 * whether the runs' values differ. A run whose requests recorded several values shows them all, joined.
 */
export const conditionRows = (runs: ReadonlyArray<RecordedConditions>): ReadonlyArray<ConditionRow> => {
  const joined = (values: ReadonlyArray<string>) => (values.length === 0 ? null : values.join(" / "))
  const settings = runs.map((run) => {
    const values = new Map<string, Array<string>>()
    for (const recorded of run.modelSettings) {
      for (const [name, value] of flatten(recorded)) {
        const seen = values.get(name) ?? []
        if (!seen.includes(value)) values.set(name, [...seen, value])
      }
    }
    return values
  })
  const names = [...new Set(settings.flatMap((values) => [...values.keys()]))].sort()
  const rows: ReadonlyArray<Omit<ConditionRow, "differs">> = [
    { name: "Model", values: runs.map((run) => run.modelId) },
    { name: "Prompt version", values: runs.map((run) => joined(run.promptVersions)) },
    ...names.map((name) => ({ name, values: settings.map((values) => joined(values.get(name) ?? [])) }))
  ]
  return rows.map((row) => ({ ...row, differs: new Set(row.values).size > 1 }))
}

/** The warnings that apply to a comparison: prompts that differ, runs not estimated or without the cache split. */
export const warningsFor = (
  runs: ReadonlyArray<ComparedRun>,
  promptVersions: ReadonlyArray<string>
): ReadonlyArray<ComparisonWarning> => {
  const warnings: Array<ComparisonWarning> = []
  const versions = [...new Set(promptVersions)]
  if (versions.length > 1) {
    warnings.push({
      severity: "warning",
      text: `The answers were written with different prompt versions (${versions.join(", ")}), so the models were not asked in quite the same way.`
    })
  }
  for (const run of runs) {
    if (run.energy === null) {
      warnings.push({ severity: "info", text: `Energy is not estimated for the ${run.label.toLowerCase()}.` })
    } else if (run.energy.answersWithoutCacheSplit > 0) {
      warnings.push({
        severity: "info",
        text: `${String(run.energy.answersWithoutCacheSplit)} of the ${run.label.toLowerCase()}'s answers did not report how much input came from a cache, so all of their input is counted in full.`
      })
    }
  }
  return warnings
}

/** A check's wording for an answer that failed it; a comparison posted before checks carried one says so plainly. */
export const failureWording = (check: { readonly label: string; readonly failedLabel: string | null }): string =>
  check.failedLabel ?? `Did not pass: ${check.label}`

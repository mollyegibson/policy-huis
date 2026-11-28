import { Predicate } from "effect"

import type {
  CheckDefinition,
  ComparedQuestion,
  ComparedRun,
  LatestComparison,
  QuestionRunResult
} from "@policyhuis/protocol/EvaluationsApi"

/** A run's share of answers that passed every check; an answer that ended in an error counts as not passed. */
export const passRate = (run: ComparedRun): number | null => (run.answers === 0 ? null : run.passed / run.answers)

/** A share as a whole percentage, such as "96%". */
export const percent = (share: number): string => `${String(Math.round(share * 100))}%`

/** How one configuration did on one question, summed over its attempts. */
export type QuestionVerdict = "passed" | "failed" | "error" | "mixed"

export const verdictOf = (result: QuestionRunResult): QuestionVerdict => {
  if (result.passed === result.asked) return "passed"
  if (result.errors === result.asked) return "error"
  if (result.passed === 0 && result.errors === 0) return "failed"
  return "mixed"
}

/** Whether the configurations' results on a question differ: a verdict, or the checks that failed. */
export const resultsDiffer = (question: ComparedQuestion): boolean => {
  const summaries = question.results.map(
    (result) => `${verdictOf(result)}:${[...result.failedChecks].sort().join(",")}:${String(result.passed)}`
  )
  return new Set(summaries).size > 1
}

/** The questions where the configurations' results differ, then the rest, each in ID order. */
export const orderQuestions = (questions: ReadonlyArray<ComparedQuestion>): ReadonlyArray<ComparedQuestion> => {
  const byId = [...questions].sort((a, b) => a.questionId.localeCompare(b.questionId))
  return [...byId.filter(resultsDiffer), ...byId.filter((question) => !resultsDiffer(question))]
}

/** Each check's label and description by name, with the name itself for a check the comparison does not define. */
export const checkLabel = (checks: ReadonlyArray<CheckDefinition>, name: string): string =>
  checks.find((check) => check.name === name)?.label ?? name

/** A setting's value as text: a string as is, anything else as JSON. */
const settingText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value))

/** A settings object flattened to `a.b` paths, so nested provider options show as rows. */
const flatten = (settings: Readonly<Record<string, unknown>>, prefix = ""): ReadonlyArray<readonly [string, string]> =>
  Object.entries(settings).flatMap(([key, value]) =>
    Predicate.isObject(value) ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, settingText(value)] as const]
  )

/** One row of the conditions table: a name, each run's value (null when it has none), and whether they differ. */
export interface ConditionRow {
  readonly name: string
  readonly values: ReadonlyArray<string | null>
  readonly differs: boolean
}

/**
 * The conditions each run answered under, as its requests recorded them: its model, prompt version and each model
 * setting. A run whose requests recorded several values shows them all, joined.
 */
export const conditionRows = (runs: ReadonlyArray<ComparedRun>): ReadonlyArray<ConditionRow> => {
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

/** A warning to show above the results, with whether it is a caution or only information. */
export interface Warning {
  readonly severity: "warning" | "info"
  readonly text: string
}

/** The warnings that apply to a comparison: prompts that differ, answers that ended in an error, runs not estimated. */
export const warningsFor = (comparison: LatestComparison): ReadonlyArray<Warning> => {
  const warnings: Array<Warning> = []
  const versions = new Set(comparison.runs.flatMap((run) => run.promptVersions))
  if (versions.size > 1) {
    warnings.push({
      severity: "warning",
      text: `The answers were written with different prompt versions (${[...versions].join(", ")}), so the models were not asked in quite the same way.`
    })
  }
  for (const run of comparison.runs) {
    if (run.errors > 0) {
      warnings.push({
        severity: "warning",
        text: `${String(run.errors)} of the ${run.label.toLowerCase()}'s answers ended in an error and count as not passed.`
      })
    }
  }
  for (const run of comparison.runs) {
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

/**
 * The categorical colours each configuration keeps everywhere it appears, light mode: the validated default palette's
 * first slots, blue then orange then aqua, assigned to the configuration rather than to its place in a list.
 */
const CONFIGURATION_COLORS: Readonly<Record<string, string>> = {
  open_cloud: "#2a78d6",
  frontier: "#eb6834",
  local: "#1baf7a"
}
const FALLBACK_COLORS = ["#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"]

export const configurationColor = (configuration: string, index: number): string =>
  CONFIGURATION_COLORS[configuration] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length] ?? "#52514e"

/** Watt-hours for a reader: two decimals below 10, one above, three significant figures below 0.01. */
export const formatWh = (wh: number): string => {
  if (wh === 0) return "0 Wh"
  if (wh < 0.01) return `${wh.toPrecision(3)} Wh`
  return `${wh.toFixed(wh < 10 ? 2 : 1)} Wh`
}

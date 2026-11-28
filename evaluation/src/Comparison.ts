import { Result, Schema } from "effect"

import type { CheckDefinition, PostedAnswer, PostedCheck, PostedComparison } from "@policyhuis/protocol/EvaluationsApi"
import { PostedSet } from "@policyhuis/protocol/EvaluationsApi"

import type { LoadedSet } from "./Questions.ts"
import type { ResultRow } from "./results.ts"
import { ERROR } from "./results.ts"

/** The name of the file, in a run's folder, that records what the run asked, so its results can be posted again. */
export const COMPARISON_FILE = "comparison.json"

/** Which model configuration each promptfoo provider label is. */
export const AskedConfiguration = Schema.Struct({
  configuration: Schema.String,
  label: Schema.String
})
export type AskedConfiguration = typeof AskedConfiguration.Type

/**
 * `comparison.json`: what a run asked, written before it asks. `commit` is the evaluation code's commit, marked
 * `-dirty` when the tree had changes. `note` says how the file was made when it was not written by the run itself.
 */
export const ComparisonFile = Schema.Struct({
  comparisonId: Schema.String.pipe(Schema.check(Schema.isUUID())),
  startedAt: Schema.DateTimeUtcFromString,
  commit: Schema.String,
  repeat: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
  sets: Schema.Array(PostedSet),
  configurations: Schema.Array(AskedConfiguration),
  note: Schema.optionalKey(Schema.String)
})
export type ComparisonFile = typeof ComparisonFile.Type

/** The questions asked from each loaded set, with its file's hash; a set none of `asked` is from is left out. */
export const askedSets = (sets: ReadonlyArray<LoadedSet>, asked: ReadonlySet<string>): ReadonlyArray<PostedSet> =>
  sets.flatMap(({ set, sha256 }) => {
    const questions = set.questions
      .filter((question) => asked.has(question.id))
      .map((question) => ({ id: question.id, type: question.type, question: question.question }))
    return questions.length === 0 ? [] : [{ prefix: set.prefix, city: set.city, sha256, questions }]
  })

const labelOf = (row: ResultRow): string => row.provider.label ?? row.provider.id

/**
 * Each check that ran on an answer, by metric: a metric several assertions report under, such as one per expected
 * document, passes only when each of them did, with the reasons of those that failed.
 */
const checksOf = (row: ResultRow): ReadonlyArray<PostedCheck> => {
  const byMetric = new Map<string, { pass: boolean; reasons: Array<string> }>()
  for (const component of row.gradingResult?.componentResults ?? []) {
    const check = component.assertion?.metric ?? "unnamed"
    const entry = byMetric.get(check) ?? { pass: true, reasons: [] }
    if (!component.pass) {
      entry.pass = false
      if (component.reason !== undefined && component.reason !== null) entry.reasons.push(component.reason)
    }
    byMetric.set(check, entry)
  }
  return [...byMetric].map(([check, { pass, reasons }]) => ({
    check,
    pass,
    reason: reasons.length === 0 ? null : reasons.join("; ")
  }))
}

/**
 * The comparison to post: `file`'s record of what was asked, the evaluation's `checks`, and one answer per promptfoo
 * result. An answer is an `error` when promptfoo could not get one (its failure reason is an error, not a failed
 * check), and then carries no checks; otherwise it `passed` when promptfoo counted it a success, and `failed` if not.
 * A result whose provider label `file` does not name is listed instead, and nothing is posted.
 */
export const toPostedComparison = (
  file: ComparisonFile,
  checks: ReadonlyArray<CheckDefinition>,
  rows: ReadonlyArray<ResultRow>
): Result.Result<PostedComparison, ReadonlyArray<string>> => {
  const configurations = new Map(file.configurations.map((entry) => [entry.label, entry.configuration]))
  const unknown = [...new Set(rows.map(labelOf).filter((label) => !configurations.has(label)))]
  if (unknown.length > 0) return Result.fail(unknown)
  const answers = rows.map((row): PostedAnswer => {
    const isError = row.failureReason === ERROR
    return {
      configuration: configurations.get(labelOf(row)) ?? labelOf(row),
      questionId: row.testCase.vars.id,
      requestId: row.response?.metadata?.answer?.requestId ?? null,
      outcome: isError ? "error" : row.success ? "passed" : "failed",
      error: isError ? (row.error ?? "No message") : null,
      checks: isError ? [] : checksOf(row)
    }
  })
  return Result.succeed({
    comparisonId: file.comparisonId,
    startedAt: file.startedAt,
    commit: file.commit,
    repeat: file.repeat,
    sets: file.sets,
    checks,
    answers
  })
}

/**
 * The start a run's folder name records, such as `2026-11-27T16-48-08_open_cloud+frontier`, as an ISO time in UTC;
 * undefined for a name in another shape.
 */
export const folderStart = (folderName: string): string | undefined => {
  const match = /^(?<date>\d{4}-\d{2}-\d{2})T(?<hours>\d{2})-(?<minutes>\d{2})-(?<seconds>\d{2})_/.exec(folderName)
  const parts = match?.groups
  if (parts === undefined) return undefined
  const { date, hours, minutes, seconds } = parts
  return date === undefined || hours === undefined || minutes === undefined || seconds === undefined
    ? undefined
    : `${date}T${hours}:${minutes}:${seconds}.000Z`
}

/**
 * What a run from before `comparison.json` asked, recovered from its results: the questions its results name, as
 * `sets` declare them now; the configuration of each provider label, from the answers it attached; and its repeat
 * count, the most answers one configuration gave to one question. Lists what it cannot recover instead.
 */
export const recoverAsked = (
  sets: ReadonlyArray<LoadedSet>,
  rows: ReadonlyArray<ResultRow>
): Result.Result<
  {
    readonly sets: ReadonlyArray<PostedSet>
    readonly configurations: ReadonlyArray<AskedConfiguration>
    readonly repeat: number
  },
  ReadonlyArray<string>
> => {
  const problems: Array<string> = []
  const asked = new Set(rows.map((row) => row.testCase.vars.id))
  const declared = new Set(sets.flatMap(({ set }) => set.questions.map((question) => question.id)))
  for (const id of asked) if (!declared.has(id)) problems.push(`Question ${id} is in no question file now`)
  const configurations = new Map<string, string>()
  for (const row of rows) {
    const configuration = row.response?.metadata?.answer?.model?.configuration
    if (configuration !== undefined && !configurations.has(labelOf(row)))
      configurations.set(labelOf(row), configuration)
  }
  for (const label of new Set(rows.map(labelOf))) {
    if (!configurations.has(label)) problems.push(`No answer from ${label} says which configuration it is`)
  }
  const attempts = new Map<string, number>()
  for (const row of rows) {
    const key = `${labelOf(row)}\u0000${row.testCase.vars.id}`
    attempts.set(key, (attempts.get(key) ?? 0) + 1)
  }
  if (problems.length > 0) return Result.fail(problems)
  return Result.succeed({
    sets: askedSets(sets, asked),
    configurations: [...configurations].map(([label, configuration]) => ({ configuration, label })),
    repeat: Math.max(1, ...attempts.values())
  })
}

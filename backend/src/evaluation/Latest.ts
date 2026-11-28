import { DateTime, Predicate } from "effect"

import type {
  AnswerOutcome,
  ComparedQuestion,
  ComparedRun,
  LatestComparison,
  RunEnergy
} from "@policyhuis/protocol/EvaluationsApi"

import type { EnergyConfigFile } from "../config/EnergyConfig.ts"
import type { AnswerEnergy, Factors } from "../energy/Estimate.ts"
import { binEdges, estimateAnswer, histogram, summarizeRun } from "../energy/Estimate.ts"
import { sourceKey } from "../energy/FactorStore.ts"

/** The stored rows of one comparison, as the dashboard's read needs them. */
export interface StoredComparison {
  readonly comparison: {
    readonly comparisonId: string
    readonly startedAt: Date
    readonly commit: string
    readonly repeat: number
  }
  readonly sets: ReadonlyArray<{ readonly prefix: string; readonly city: string }>
  readonly questions: ReadonlyArray<{
    readonly questionId: string
    readonly setPrefix: string
    readonly type: string
    readonly question: string
  }>
  readonly checks: ReadonlyArray<{ readonly checkName: string; readonly label: string; readonly description: string }>
  /** Each answer with what its request recorded, all null when it has no request. */
  readonly answers: ReadonlyArray<{
    readonly answerId: string
    readonly configuration: string
    readonly questionId: string
    readonly outcome: AnswerOutcome
    readonly evaluationRunId: string | null
    readonly modelId: string | null
    readonly promptVersion: string | null
    readonly modelSettings: unknown
    readonly inputTokens: number | null
    readonly outputTokens: number | null
    readonly cacheReadTokens: number | null
  }>
  readonly checkResults: ReadonlyArray<{
    readonly answerId: string
    readonly checkName: string
    readonly pass: boolean
  }>
}

/** What estimates energy: `energy.yaml`, and the factors found for the sources it names, by `sourceKey`. */
export interface EnergyInputs {
  readonly config: EnergyConfigFile
  readonly factors: ReadonlyMap<string, Factors>
}

/** What the backend's configuration says of a configuration: its label and model ID, when it still lists it. */
export interface ConfigurationInfo {
  readonly order: ReadonlyArray<string>
  readonly describe: (configuration: string) => { readonly label: string; readonly modelId: string } | undefined
}

const distinct = <A>(values: ReadonlyArray<A>, key: (value: A) => string = String): ReadonlyArray<A> => {
  const seen = new Map<string, A>()
  for (const value of values) if (!seen.has(key(value))) seen.set(key(value), value)
  return [...seen.values()]
}

/**
 * The latest comparison as the dashboard reads it: counts only, never rates, with each configuration's run in the
 * order `info` lists configurations, then any others by name. A run's model ID, prompt versions and model settings
 * are those its requests recorded; its label is the backend's configuration's. Its energy is estimated from its
 * answers' token counts with the factors `energy` names for its configuration, and is null when `energy.yaml` names
 * none or they are not loaded; an answer without token counts (no request) is not estimated.
 */
export const assembleLatest = (
  stored: StoredComparison,
  info: ConfigurationInfo,
  energy: EnergyInputs
): LatestComparison => {
  const failedByAnswer = new Map<string, Array<string>>()
  for (const result of stored.checkResults) {
    if (!result.pass)
      failedByAnswer.set(result.answerId, [...(failedByAnswer.get(result.answerId) ?? []), result.checkName])
  }
  const passedBy = (answers: StoredComparison["answers"]) =>
    answers.filter((answer) => answer.outcome === "passed").length
  const errorsBy = (answers: StoredComparison["answers"]) =>
    answers.filter((answer) => answer.outcome === "error").length

  const present = distinct(stored.answers.map((answer) => answer.configuration))
  const configurations = [
    ...distinct(info.order).filter((configuration) => present.includes(configuration)),
    ...present.filter((configuration) => !info.order.includes(configuration)).sort()
  ]

  const estimates = new Map<string, ReadonlyArray<AnswerEnergy>>()
  for (const configuration of configurations) {
    const source = energy.config.configurations[configuration]
    const factors = source === undefined ? undefined : energy.factors.get(sourceKey(source))
    if (factors === undefined) continue
    estimates.set(
      configuration,
      stored.answers.flatMap((answer) =>
        answer.configuration !== configuration || answer.inputTokens === null || answer.outputTokens === null
          ? []
          : [
              estimateAnswer(
                {
                  inputTokens: answer.inputTokens,
                  outputTokens: answer.outputTokens,
                  cacheReadTokens: answer.cacheReadTokens
                },
                factors,
                energy.config
              )
            ]
      )
    )
  }
  const edges = binEdges([...estimates.values()].flatMap((each) => each.map((estimate) => estimate.wh)))
  const energyOf = (configuration: string, passed: number): RunEnergy | null => {
    const source = energy.config.configurations[configuration]
    const each = estimates.get(configuration)
    const totals = each === undefined ? null : summarizeRun(each, passed)
    if (source === undefined || each === undefined || totals === null) return null
    const estimated = stored.answers.filter(
      (answer) => answer.configuration === configuration && answer.inputTokens !== null && answer.outputTokens !== null
    )
    const input = estimated.reduce((sum, answer) => sum + (answer.inputTokens ?? 0), 0)
    const cached = estimated.reduce((sum, answer) => sum + (answer.cacheReadTokens ?? 0), 0)
    return {
      ...totals,
      cachedInputShare: input === 0 ? 0 : cached / input,
      histogram: histogram(
        each.map((estimate) => estimate.wh),
        edges
      ),
      cleerRelease: source.release,
      cleerModel: source.cleerModel,
      caiecVersion: energy.config.facility.method,
      cacheReadRatio: energy.config.cacheReadRatio
    }
  }

  const runs = configurations.map((configuration): ComparedRun => {
    const answers = stored.answers.filter((answer) => answer.configuration === configuration)
    const ids = new Set(answers.map((answer) => answer.answerId))
    const results = stored.checkResults.filter((result) => ids.has(result.answerId))
    const described = info.describe(configuration)
    const runIds = distinct(
      answers.flatMap((answer) => (answer.evaluationRunId === null ? [] : [answer.evaluationRunId]))
    )
    const modelIds = distinct(answers.flatMap((answer) => (answer.modelId === null ? [] : [answer.modelId])))
    return {
      evaluationRunId: runIds[0] ?? null,
      configuration,
      label: described?.label ?? configuration,
      modelId: modelIds[0] ?? described?.modelId ?? "unknown",
      promptVersions: distinct(
        answers.flatMap((answer) => (answer.promptVersion === null ? [] : [answer.promptVersion]))
      ),
      modelSettings: distinct(
        answers.flatMap((answer) => (Predicate.isObject(answer.modelSettings) ? [answer.modelSettings] : [])),
        (settings) => JSON.stringify(settings)
      ),
      answers: answers.length,
      passed: passedBy(answers),
      errors: errorsBy(answers),
      checks: stored.checks.flatMap(({ checkName }) => {
        const ran = results.filter((result) => result.checkName === checkName)
        return ran.length === 0
          ? []
          : [{ check: checkName, passed: ran.filter((result) => result.pass).length, applied: ran.length }]
      }),
      energy: energyOf(configuration, passedBy(answers))
    }
  })

  const questions = stored.questions.map((question): ComparedQuestion => ({
    questionId: question.questionId,
    set: question.setPrefix,
    type: question.type,
    question: question.question,
    results: configurations.flatMap((configuration) => {
      const answers = stored.answers.filter(
        (answer) => answer.configuration === configuration && answer.questionId === question.questionId
      )
      return answers.length === 0
        ? []
        : [
            {
              configuration,
              asked: answers.length,
              passed: passedBy(answers),
              errors: errorsBy(answers),
              failedChecks: distinct(answers.flatMap((answer) => failedByAnswer.get(answer.answerId) ?? []))
            }
          ]
    })
  }))

  return {
    comparisonId: stored.comparison.comparisonId,
    startedAt: DateTime.fromDateUnsafe(stored.comparison.startedAt),
    commit: stored.comparison.commit,
    repeat: stored.comparison.repeat,
    sets: stored.sets.map((set) => ({
      prefix: set.prefix,
      city: set.city,
      questionCount: stored.questions.filter((question) => question.setPrefix === set.prefix).length
    })),
    checks: stored.checks.map((check) => ({
      name: check.checkName,
      label: check.label,
      description: check.description
    })),
    runs,
    questions
  }
}

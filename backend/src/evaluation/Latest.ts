import { DateTime, Predicate } from "effect"

import type {
  AnswerOutcome,
  ComparedQuestion,
  ComparedRun,
  LatestComparison,
  RunEnergy,
  Versus
} from "@policyhuis/protocol/EvaluationsApi"

import type { EnergyConfigFile } from "../config/EnergyConfig.ts"
import type { AnswerEnergy, Factors } from "../energy/Estimate.ts"
import { binEdges, estimateAnswer, histogram, summarizeRun } from "../energy/Estimate.ts"
import { sourceKey } from "../energy/FactorStore.ts"
import {
  compareAccuracy,
  conditionRows,
  divideRange,
  failureWording,
  relativeChange,
  verdictOf,
  warningsFor
} from "./Figures.ts"

/** The stored rows of one comparison, as the dashboard's read needs them. */
export interface StoredComparison {
  readonly comparison: {
    readonly comparisonId: string
    readonly startedAt: Date
    readonly commit: string
    readonly repeat: number
  }
  readonly questions: ReadonlyArray<{
    readonly questionId: string
    readonly setPrefix: string
    readonly type: string
    readonly question: string
  }>
  readonly checks: ReadonlyArray<{
    readonly checkName: string
    readonly label: string
    readonly failedLabel: string | null
    readonly description: string
  }>
  /** Each answer with what its request recorded, all null when it has no request. */
  readonly answers: ReadonlyArray<StoredAnswer>
  readonly checkResults: ReadonlyArray<{
    readonly answerId: string
    readonly checkName: string
    readonly pass: boolean
  }>
}

/** One stored answer with what its request recorded, all null when it has no request. */
export interface StoredAnswer {
  readonly answerId: string
  readonly configuration: string
  readonly questionId: string
  readonly outcome: AnswerOutcome
  readonly modelId: string | null
  readonly promptVersion: string | null
  readonly modelSettings: unknown
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly cacheReadTokens: number | null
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

const countOf = (answers: ReadonlyArray<StoredAnswer>, outcome: AnswerOutcome) =>
  answers.filter((answer) => answer.outcome === outcome).length

/**
 * Each answer's energy estimate, by answer ID, from its token counts and the factors `energy` names for its
 * configuration; an answer without token counts (no request), or of a configuration without factors, has none.
 */
export const estimateAnswers = (
  answers: ReadonlyArray<
    Pick<StoredAnswer, "answerId" | "configuration" | "inputTokens" | "outputTokens" | "cacheReadTokens">
  >,
  energy: EnergyInputs
): ReadonlyMap<string, AnswerEnergy> => {
  const estimates = new Map<string, AnswerEnergy>()
  for (const answer of answers) {
    const source = energy.config.configurations[answer.configuration]
    const factors = source === undefined ? undefined : energy.factors.get(sourceKey(source))
    if (factors === undefined || answer.inputTokens === null || answer.outputTokens === null) continue
    estimates.set(
      answer.answerId,
      estimateAnswer(
        { inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, cacheReadTokens: answer.cacheReadTokens },
        factors,
        energy.config
      )
    )
  }
  return estimates
}

/**
 * The latest comparison as the dashboard shows it, every figure computed, with each configuration's run in the order
 * `info` lists configurations, then any others by name. A run's model ID is the one its requests recorded, and its
 * label the backend's configuration's. Its energy is estimated from its answers' token counts with the factors
 * `energy` names for its configuration, and is null when `energy.yaml` names none or they are not loaded.
 */
export const assembleLatest = (
  stored: StoredComparison,
  info: ConfigurationInfo,
  energy: EnergyInputs
): LatestComparison => {
  const present = distinct(stored.answers.map((answer) => answer.configuration))
  const configurations = [
    ...distinct(info.order).filter((configuration) => present.includes(configuration)),
    ...present.filter((configuration) => !info.order.includes(configuration)).sort()
  ]
  const answersOf = (configuration: string) => stored.answers.filter((answer) => answer.configuration === configuration)
  const estimates = estimateAnswers(stored.answers, energy)
  const edges = binEdges([...estimates.values()].map((estimate) => estimate.wh))

  const energyOf = (configuration: string, passed: number): RunEnergy | null => {
    const source = energy.config.configurations[configuration]
    const estimated = answersOf(configuration).flatMap((answer) => {
      const estimate = estimates.get(answer.answerId)
      return estimate === undefined ? [] : [{ answer, estimate }]
    })
    const totals = summarizeRun(estimated.map(({ estimate }) => estimate))
    if (source === undefined || totals === null) return null
    const total = { wh: totals.totalWh, lowWh: totals.totalLowWh, highWh: totals.totalHighWh }
    const perAnswer = divideRange(total, totals.answersEstimated)
    if (perAnswer === null) return null
    const summed = (tokens: (answer: StoredAnswer) => number | null) =>
      estimated.reduce((sum, { answer }) => sum + (tokens(answer) ?? 0), 0)
    const input = summed((answer) => answer.inputTokens)
    return {
      total,
      perAnswer,
      perCorrectAnswer: divideRange(total, passed),
      answersEstimated: totals.answersEstimated,
      answersWithoutCacheSplit: totals.answersWithoutCacheSplit,
      tokensPerAnswer: (input + summed((answer) => answer.outputTokens)) / totals.answersEstimated,
      cachedInputShare: input === 0 ? 0 : summed((answer) => answer.cacheReadTokens) / input,
      histogram: histogram(
        estimated.map(({ estimate }) => estimate.wh),
        edges
      ),
      cleerRelease: source.release,
      cleerModel: source.cleerModel,
      caiecVersion: energy.config.facility.method,
      cacheReadRatio: energy.config.cacheReadRatio
    }
  }

  const runs = configurations.map((configuration): ComparedRun => {
    const answers = answersOf(configuration)
    const passed = countOf(answers, "passed")
    const modelIds = distinct(answers.flatMap((answer) => (answer.modelId === null ? [] : [answer.modelId])))
    const described = info.describe(configuration)
    return {
      configuration,
      label: described?.label ?? configuration,
      modelId: modelIds[0] ?? described?.modelId ?? "unknown",
      answers: answers.length,
      passed,
      errors: countOf(answers, "error"),
      passRate: answers.length === 0 ? null : passed / answers.length,
      energy: energyOf(configuration, passed)
    }
  })

  const recorded = configurations.map((configuration, index) => {
    const answers = answersOf(configuration)
    return {
      modelId: runs[index]?.modelId ?? "unknown",
      promptVersions: distinct(
        answers.flatMap((answer) => (answer.promptVersion === null ? [] : [answer.promptVersion]))
      ),
      modelSettings: distinct(
        answers.flatMap((answer) => (Predicate.isObject(answer.modelSettings) ? [answer.modelSettings] : [])),
        (settings) => JSON.stringify(settings)
      )
    }
  })

  const checkByName = new Map(stored.checks.map((check) => [check.checkName, check]))
  const failedByAnswer = new Map<string, Array<string>>()
  for (const result of stored.checkResults) {
    if (!result.pass)
      failedByAnswer.set(result.answerId, [...(failedByAnswer.get(result.answerId) ?? []), result.checkName])
  }

  const questions = stored.questions.map((question): ComparedQuestion => {
    const results = configurations.flatMap((configuration) => {
      const answers = answersOf(configuration).filter((answer) => answer.questionId === question.questionId)
      if (answers.length === 0) return []
      const passed = countOf(answers, "passed")
      const errors = countOf(answers, "error")
      const energies = answers.flatMap((answer) => {
        const estimate = estimates.get(answer.answerId)
        return estimate === undefined ? [] : [estimate.wh]
      })
      const failed = distinct(answers.flatMap((answer) => failedByAnswer.get(answer.answerId) ?? []))
      return [
        {
          configuration,
          verdict: verdictOf(answers.length, passed, errors),
          asked: answers.length,
          passed,
          errors,
          wh: energies.length === 0 ? null : energies.reduce((sum, wh) => sum + wh, 0) / energies.length,
          failures: failed.map((name) => {
            const check = checkByName.get(name)
            return check === undefined ? name : failureWording(check)
          })
        }
      ]
    })
    return {
      questionId: question.questionId,
      set: question.setPrefix,
      type: question.type,
      question: question.question,
      results,
      differs: new Set(results.map((result) => result.verdict)).size > 1,
      failedIn: results
        .filter(
          (result) =>
            countOf(answersOfQuestion(stored.answers, question.questionId, result.configuration), "failed") > 0
        )
        .map((result) => result.configuration),
      errored: results.some((result) => result.errors > 0)
    }
  })

  return {
    comparisonId: stored.comparison.comparisonId,
    startedAt: DateTime.fromDateUnsafe(stored.comparison.startedAt),
    commit: stored.comparison.commit,
    repeat: stored.comparison.repeat,
    questionCount: stored.questions.length,
    checks: stored.checks.map((check) => ({
      name: check.checkName,
      label: check.label,
      failedLabel: failureWording(check),
      description: check.description
    })),
    runs,
    versus: versusOf(runs, energy.config),
    conditions: conditionRows(recorded),
    warnings: warningsFor(
      runs,
      recorded.flatMap((run) => run.promptVersions)
    ),
    questions,
    questionTallies: {
      all: questions.length,
      differ: questions.filter((question) => question.differs).length,
      errored: questions.filter((question) => question.errored).length,
      failedIn: configurations.map((configuration) => ({
        configuration,
        questions: questions.filter((question) => question.failedIn.includes(configuration)).length
      }))
    },
    phoneCharge: energy.config.phoneCharge
  }
}

const answersOfQuestion = (answers: ReadonlyArray<StoredAnswer>, questionId: string, configuration: string) =>
  answers.filter((answer) => answer.questionId === questionId && answer.configuration === configuration)

/**
 * How `energy.yaml`'s candidate compares with its baseline: null unless the comparison has a run of each. An energy
 * figure is null when either run lacks it, and there is no monthly saving unless both were estimated.
 */
const versusOf = (runs: ReadonlyArray<ComparedRun>, config: EnergyConfigFile): Versus | null => {
  const candidate = runs.find((run) => run.configuration === config.comparison.candidate)
  const baseline = runs.find((run) => run.configuration === config.comparison.baseline)
  if (candidate === undefined || baseline === undefined) return null
  const ours = candidate.energy
  const theirs = baseline.energy
  const ourCorrect = ours?.perCorrectAnswer ?? null
  const theirCorrect = theirs?.perCorrectAnswer ?? null
  return {
    candidate: candidate.configuration,
    baseline: baseline.configuration,
    perCorrectAnswer: ourCorrect === null || theirCorrect === null ? null : relativeChange(ourCorrect, theirCorrect),
    total: ours === null || theirs === null ? null : relativeChange(ours.total, theirs.total),
    accuracy: compareAccuracy(candidate, baseline),
    errorDifference: candidate.errors - baseline.errors,
    baselineTokensRatio:
      ours === null || theirs === null || ours.tokensPerAnswer === 0
        ? null
        : theirs.tokensPerAnswer / ours.tokensPerAnswer,
    monthlySavings:
      ours === null || theirs === null
        ? []
        : config.monthlyAnswers.map((answers) => {
            const wh = (theirs.perAnswer.wh - ours.perAnswer.wh) * answers
            return { answers, wh, phoneCharges: wh / config.phoneCharge.wh }
          })
  }
}

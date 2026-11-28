import type { Citation } from "@policyhuis/protocol/Citation"
import type { AnswerOutcome, QuestionDetail } from "@policyhuis/protocol/EvaluationsApi"

import { compareRepeat } from "../agent/RepeatedCitation.ts"
import { readCitations } from "../loop/ToolResults.ts"
import { failureWording } from "./Figures.ts"
import type { ConfigurationInfo, EnergyInputs } from "./Latest.ts"
import { estimateAnswers } from "./Latest.ts"

/** The stored rows of one question in one comparison, as its detail needs them. */
export interface StoredQuestion {
  readonly questionId: string
  readonly question: string
  readonly checks: ReadonlyArray<{
    readonly checkName: string
    readonly label: string
    readonly failedLabel: string | null
    readonly description: string
  }>
  /** Each answer with what its request recorded, all null when it has no request. */
  readonly answers: ReadonlyArray<{
    readonly answerId: string
    readonly configuration: string
    readonly attempt: number
    readonly outcome: AnswerOutcome
    readonly error: string | null
    readonly requestId: string | null
    readonly answerText: string | null
    readonly inputTokens: number | null
    readonly outputTokens: number | null
    readonly cacheReadTokens: number | null
  }>
  readonly checkResults: ReadonlyArray<{
    readonly answerId: string
    readonly checkName: string
    readonly pass: boolean
    readonly reason: string | null
  }>
  /** The stored result of each successful lookup the answers' requests made, in the order they were made. */
  readonly lookups: ReadonlyArray<{ readonly requestId: string; readonly result: unknown }>
}

/**
 * The citations a request's lookups returned, as the stream sent them: one per citation ID, a later, fuller quote of
 * the same citation in place of the earlier one, and any other repeat dropped.
 */
const citationsOf = (results: ReadonlyArray<unknown>): ReadonlyArray<Citation> => {
  const kept = new Map<string, Citation>()
  for (const result of results) {
    for (const citation of readCitations(result).citations) {
      const earlier = kept.get(citation.citationId)
      if (earlier === undefined || compareRepeat(earlier, citation) === "fuller")
        kept.set(citation.citationId, citation)
    }
  }
  return [...kept.values()]
}

/**
 * A question's answers in a comparison, each configuration's attempts in the order `info` lists configurations: each
 * answer's outcome and estimated energy, its text and citations from its request, and each check that ran on it,
 * worded for its outcome.
 */
export const assembleQuestion = (
  stored: StoredQuestion,
  info: ConfigurationInfo,
  energy: EnergyInputs
): QuestionDetail => {
  const estimates = estimateAnswers(stored.answers, energy)
  const rank = (configuration: string) => {
    const index = info.order.indexOf(configuration)
    return index === -1 ? info.order.length : index
  }
  const ordered = [...stored.answers].sort(
    (a, b) =>
      rank(a.configuration) - rank(b.configuration) ||
      a.configuration.localeCompare(b.configuration) ||
      a.attempt - b.attempt
  )
  return {
    questionId: stored.questionId,
    question: stored.question,
    answers: ordered.map((answer) => {
      const results = stored.checkResults.filter((result) => result.answerId === answer.answerId)
      return {
        configuration: answer.configuration,
        attempt: answer.attempt,
        outcome: answer.outcome,
        wh: estimates.get(answer.answerId)?.wh ?? null,
        text: answer.answerText,
        citations:
          answer.requestId === null
            ? []
            : citationsOf(
                stored.lookups.filter((lookup) => lookup.requestId === answer.requestId).map((lookup) => lookup.result)
              ),
        error: answer.error,
        checks: stored.checks.flatMap((check) => {
          const result = results.find((each) => each.checkName === check.checkName)
          return result === undefined
            ? []
            : [
                {
                  check: check.checkName,
                  pass: result.pass,
                  label: result.pass ? check.label : failureWording(check),
                  description: check.description,
                  reason: result.reason
                }
              ]
        })
      }
    })
  }
}

import type { PostedAnswer, PostedComparison } from "@policyhuis/protocol/EvaluationsApi"

/** A posted answer with its attempt: its place among the answers to the same question by the same configuration. */
export interface NumberedAnswer {
  readonly answer: PostedAnswer
  readonly attempt: number
}

/** What `app.requests` recorded for a request a posted answer names. */
export interface RecordedRequest {
  readonly requestId: string
  readonly modelConfig: string
  readonly evaluationRunId: string | null
}

const repeated = (values: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index))
]

/** Numbers each answer from 1, in posted order, among the answers to its question by its configuration. */
export const numberAttempts = (answers: ReadonlyArray<PostedAnswer>): ReadonlyArray<NumberedAnswer> => {
  const seen = new Map<string, number>()
  return answers.map((answer) => {
    const key = `${answer.configuration}\u0000${answer.questionId}`
    const attempt = (seen.get(key) ?? 0) + 1
    seen.set(key, attempt)
    return { answer, attempt }
  })
}

/**
 * Every way a posted comparison contradicts itself, each as a sentence; empty when it is consistent. It must declare
 * each set, question and check once; every answer must name a declared question and declared checks, each check once;
 * no question may be answered more often than `repeat` by one configuration; a passed answer must pass every check it
 * ran, and an error must say what it was; and no request may answer twice.
 */
export const comparisonProblems = (posted: PostedComparison): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const prefixes = posted.sets.map((set) => set.prefix)
  const questionIds = posted.sets.flatMap((set) => set.questions.map((question) => question.id))
  const checkNames = posted.checks.map((check) => check.name)
  for (const prefix of repeated(prefixes)) problems.push(`Question set ${prefix} is declared more than once`)
  for (const id of repeated(questionIds)) problems.push(`Question ${id} is declared more than once`)
  for (const name of repeated(checkNames)) problems.push(`Check ${name} is declared more than once`)

  const questions = new Set(questionIds)
  const checks = new Set(checkNames)
  for (const { answer, attempt } of numberAttempts(posted.answers)) {
    const which = `${answer.configuration}'s answer to ${answer.questionId}`
    if (!questions.has(answer.questionId)) problems.push(`${which} is to a question the comparison does not declare`)
    if (attempt > posted.repeat) {
      problems.push(`${which} is attempt ${String(attempt)}, beyond the repeat count of ${String(posted.repeat)}`)
    }
    const ran = answer.checks.map((check) => check.check)
    for (const name of ran.filter((check) => !checks.has(check))) {
      problems.push(`${which} ran check ${name}, which the comparison does not declare`)
    }
    for (const name of repeated(ran)) problems.push(`${which} ran check ${name} more than once`)
    if (answer.outcome === "passed" && answer.checks.some((check) => !check.pass)) {
      problems.push(`${which} passed, but failed a check`)
    }
    if (answer.outcome === "error" && answer.error === null) problems.push(`${which} is an error without its error`)
  }
  const requestIds = posted.answers.flatMap((answer) => (answer.requestId === null ? [] : [answer.requestId]))
  for (const id of repeated(requestIds)) problems.push(`Request ${id} answers more than once`)
  return problems
}

/**
 * Every way the posted answers' requests disagree with `app.requests`: a request asked of another configuration or
 * outside an evaluation run, and a configuration whose requests span several runs or share a run with another
 * configuration. `recorded` holds the rows found for the answers' request IDs; a request it does not hold is not a
 * problem (see `unrecordedRequests`).
 */
export const requestProblems = (
  answers: ReadonlyArray<PostedAnswer>,
  recorded: ReadonlyArray<RecordedRequest>
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const byId = new Map(recorded.map((request) => [request.requestId, request]))
  const runsByConfiguration = new Map<string, Set<string>>()
  for (const answer of answers) {
    if (answer.requestId === null) continue
    const request = byId.get(answer.requestId)
    if (request === undefined) {
      continue
    } else if (request.modelConfig !== answer.configuration) {
      problems.push(`Request ${answer.requestId} was answered by ${request.modelConfig}, not ${answer.configuration}`)
    } else if (request.evaluationRunId === null) {
      problems.push(`Request ${answer.requestId} was not part of an evaluation run`)
    } else {
      const runs = runsByConfiguration.get(answer.configuration) ?? new Set<string>()
      runs.add(request.evaluationRunId)
      runsByConfiguration.set(answer.configuration, runs)
    }
  }
  const owners = new Map<string, string>()
  for (const [configuration, runs] of runsByConfiguration) {
    if (runs.size > 1) problems.push(`${configuration}'s requests span ${String(runs.size)} evaluation runs`)
    for (const run of runs) {
      const owner = owners.get(run)
      if (owner !== undefined) problems.push(`${owner} and ${configuration} share evaluation run ${run}`)
      owners.set(run, configuration)
    }
  }
  return problems
}

/**
 * The answers' request IDs that `recorded` does not hold: requests the backend answered but whose trace it failed to
 * write. Their answers are stored without a request, as an answer whose stream ended before `Complete` is, so they
 * count toward accuracy and have no energy estimate.
 */
export const unrecordedRequests = (
  answers: ReadonlyArray<PostedAnswer>,
  recorded: ReadonlyArray<RecordedRequest>
): ReadonlyArray<string> => {
  const known = new Set(recorded.map((request) => request.requestId))
  return answers.flatMap((answer) =>
    answer.requestId === null || known.has(answer.requestId) ? [] : [answer.requestId]
  )
}

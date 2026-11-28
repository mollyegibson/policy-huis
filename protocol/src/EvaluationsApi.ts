import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
const Uuid = Schema.String.pipe(Schema.check(Schema.isUUID()))
const WattHours = Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

/** How a graded answer ended: `error` when the evaluation got no answer to check. */
export const ANSWER_OUTCOMES = ["passed", "failed", "error"] as const
export const AnswerOutcome = Schema.Literals(ANSWER_OUTCOMES)
export type AnswerOutcome = typeof AnswerOutcome.Type

/** A check the evaluation runs on each answer: its name, as the evaluation reports it, and how to show it. */
export const CheckDefinition = Schema.Struct({
  name: Schema.String,
  label: Schema.String,
  description: Schema.String
})
export type CheckDefinition = typeof CheckDefinition.Type

/** A question set the comparison asked: its ID prefix, its city, and how many of its questions were asked. */
export const AskedSet = Schema.Struct({
  prefix: Schema.String,
  city: Schema.String,
  questionCount: Count
})
export type AskedSet = typeof AskedSet.Type

/** One check's passes in a run, out of the answers it applied to. */
export const CheckTally = Schema.Struct({
  check: Schema.String,
  passed: Count,
  applied: Count
})
export type CheckTally = typeof CheckTally.Type

/**
 * A run's estimated facility energy, in watt-hours, from CLEER's per-token factors and CAIEC's facility multipliers.
 * `medianLowWh` and `medianHighWh` are the median at the factors' mean minus and plus one standard deviation, equal to
 * `medianWh` when the factors were measured. `perPassingAnswerWh` is the total over the answers that passed every
 * check, null when none did. `answersEstimated` counts the answers with token counts, of which
 * `answersWithoutCacheSplit` had no cache-read count and were estimated with every input token uncached.
 * `cachedInputShare` is the share of the estimated answers' input tokens that were read from a cache.
 * `histogram` counts the answers by their estimate, in bins every run of the comparison shares.
 */
/** How many of a run's answers fall between two energies; every run's bins share the same edges. */
export const EnergyBin = Schema.Struct({
  fromWh: WattHours,
  toWh: WattHours,
  answers: Count
})
export type EnergyBin = typeof EnergyBin.Type

export const RunEnergy = Schema.Struct({
  medianWh: WattHours,
  quartile1Wh: WattHours,
  quartile3Wh: WattHours,
  medianLowWh: WattHours,
  medianHighWh: WattHours,
  totalWh: WattHours,
  perPassingAnswerWh: Schema.NullOr(WattHours),
  answersEstimated: Count,
  answersWithoutCacheSplit: Count,
  cachedInputShare: Schema.Number.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
  histogram: Schema.Array(EnergyBin),
  cleerRelease: Schema.String,
  cleerModel: Schema.String,
  caiecVersion: Schema.String,
  cacheReadRatio: Schema.Number
})
export type RunEnergy = typeof RunEnergy.Type

/**
 * One configuration's run in a comparison. `evaluationRunId` is the one its requests carry, null when none reached
 * the backend. `promptVersions` and `modelSettings` are what its requests recorded, one
 * entry per distinct value, so more than one means the backend changed during the run. `answers` counts every
 * question asked, each time it was asked; `passed` those that passed every check; `errors` those that ended without an
 * answer to check. `energy` is null when the run was not estimated.
 */
export const ComparedRun = Schema.Struct({
  evaluationRunId: Schema.NullOr(Uuid),
  configuration: Schema.String,
  label: Schema.String,
  modelId: Schema.String,
  promptVersions: Schema.Array(Schema.String),
  modelSettings: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  answers: Count,
  passed: Count,
  errors: Count,
  checks: Schema.Array(CheckTally),
  energy: Schema.NullOr(RunEnergy)
})
export type ComparedRun = typeof ComparedRun.Type

/**
 * One question's results in one configuration's run: how many times it was asked, passed and ended in an error, and
 * the checks that failed.
 */
export const QuestionRunResult = Schema.Struct({
  configuration: Schema.String,
  asked: Count,
  passed: Count,
  errors: Count,
  failedChecks: Schema.Array(Schema.String)
})
export type QuestionRunResult = typeof QuestionRunResult.Type

/** One question the comparison asked, with its results in each run. No energy is sent per question. */
export const ComparedQuestion = Schema.Struct({
  questionId: Schema.String,
  set: Schema.String,
  type: Schema.String,
  question: Schema.String,
  results: Schema.Array(QuestionRunResult)
})
export type ComparedQuestion = typeof ComparedQuestion.Type

/**
 * The runs one evaluation command started together, one per configuration, over the same questions. It carries
 * counts, never rates: clients compute rates and their intervals.
 */
export const LatestComparison = Schema.Struct({
  comparisonId: Uuid,
  startedAt: Schema.DateTimeUtcFromString,
  commit: Schema.String,
  repeat: Count,
  sets: Schema.Array(AskedSet),
  checks: Schema.Array(CheckDefinition),
  runs: Schema.Array(ComparedRun),
  questions: Schema.Array(ComparedQuestion)
})
export type LatestComparison = typeof LatestComparison.Type

/** A question the evaluation asked, as its set declares it. */
export const PostedQuestion = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  question: Schema.String
})
export type PostedQuestion = typeof PostedQuestion.Type

/** A question set the comparison asked: its prefix, city and file SHA-256, and the questions asked from it. */
export const PostedSet = Schema.Struct({
  prefix: Schema.String,
  city: Schema.String,
  sha256: Schema.String.pipe(Schema.check(Schema.isPattern(/^[0-9a-f]{64}$/))),
  questions: Schema.Array(PostedQuestion)
})
export type PostedSet = typeof PostedSet.Type

/** One check that ran on an answer. */
export const PostedCheck = Schema.Struct({
  check: Schema.String,
  pass: Schema.Boolean,
  reason: Schema.NullOr(Schema.String)
})
export type PostedCheck = typeof PostedCheck.Type

/**
 * One answer the evaluation graded. `requestId` is null when the stream ended before `Complete`. `outcome` is
 * promptfoo's: `error` when it got no answer to check, `passed` when every check passed, otherwise `failed`.
 */
export const PostedAnswer = Schema.Struct({
  configuration: Schema.String,
  questionId: Schema.String,
  requestId: Schema.NullOr(Uuid),
  outcome: AnswerOutcome,
  error: Schema.NullOr(Schema.String),
  checks: Schema.Array(PostedCheck)
})
export type PostedAnswer = typeof PostedAnswer.Type

/**
 * What the evaluation posts after a run: the comparison, its question sets and checks, and every answer it graded.
 * `commit` is the evaluation code's commit, marked `-dirty` when the tree had changes.
 */
export const PostedComparison = Schema.Struct({
  comparisonId: Uuid,
  startedAt: Schema.DateTimeUtcFromString,
  commit: Schema.String,
  repeat: Count,
  sets: Schema.Array(PostedSet),
  checks: Schema.Array(CheckDefinition),
  answers: Schema.Array(PostedAnswer)
})
export type PostedComparison = typeof PostedComparison.Type

/**
 * The answer to a posted comparison, the same whether this post wrote it or an earlier post of the same ID did: a
 * repeated post changes nothing.
 */
export const ComparisonReceived = Schema.Struct({
  comparisonId: Uuid
}).pipe(HttpApiSchema.status(201))
export type ComparisonReceived = typeof ComparisonReceived.Type

/**
 * Returned as `400` when a posted comparison contradicts itself or `app`: an answer to a question or check it does not
 * declare, more attempts than its repeat count, or a request the backend did not record for that configuration's
 * evaluation run. `problems` lists each.
 */
export class InvalidComparison extends Schema.TaggedError<InvalidComparison>()(
  "InvalidComparison",
  {
    problems: Schema.Array(Schema.String),
    message: Schema.String
  },
  { httpApiStatus: 400 }
) {}

/**
 * `POST /api/v1/evaluation-comparisons`: the evaluation posts a graded comparison after a run. Idempotent: a repeated
 * post of a comparison ID answers as the first did and changes nothing. Reachable only from a team machine's backend.
 *
 * `GET /api/v1/evaluation-comparisons/latest`: the latest comparison, by its start, for the dashboard, or null when
 * none has been posted. Public.
 */
export const EvaluationsApi = HttpApiGroup.make("evaluations")
  .add(
    HttpApiEndpoint.post("post", "/evaluation-comparisons", {
      payload: PostedComparison,
      success: ComparisonReceived,
      error: InvalidComparison
    })
  )
  .add(
    HttpApiEndpoint.get("latest", "/evaluation-comparisons/latest", {
      success: Schema.NullOr(LatestComparison)
    })
  )

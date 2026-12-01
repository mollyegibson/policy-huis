import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"

import { Citation } from "./Citation.ts"

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
const Uuid = Schema.String.pipe(Schema.check(Schema.isUUID()))
const WattHours = Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

/** How a graded answer ended: `error` when the evaluation got no answer to check. */
export const ANSWER_OUTCOMES = ["passed", "failed", "error"] as const
export const AnswerOutcome = Schema.Literals(ANSWER_OUTCOMES)
export type AnswerOutcome = typeof AnswerOutcome.Type

/**
 * A check the evaluation runs on each answer: its name, as the evaluation reports it, and how to show it: `label` says
 * what an answer that passed it did, `failedLabel` what one that failed it did, and `description` what it checks.
 */
export const CheckDefinition = Schema.Struct({
  name: Schema.String,
  label: Schema.String,
  failedLabel: Schema.String,
  description: Schema.String
})
export type CheckDefinition = typeof CheckDefinition.Type

const Share = Schema.Number.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 1 })))

/** How many of a run's answers fall between two energies; every run's bins share the same edges. */
export const EnergyBin = Schema.Struct({
  fromWh: WattHours,
  toWh: WattHours,
  answers: Count
})
export type EnergyBin = typeof EnergyBin.Type

/**
 * An energy at the factors' mean, with its value at the mean minus and plus one standard deviation; all three are
 * equal when the factors were measured, with no deviation.
 */
export const EnergyRange = Schema.Struct({
  wh: WattHours,
  lowWh: WattHours,
  highWh: WattHours
})
export type EnergyRange = typeof EnergyRange.Type

/**
 * A run's estimated facility energy, from CLEER's per-token factors and CAIEC's facility multipliers. `total` is over
 * its estimated answers; `perAnswer` is their mean; `perCorrectAnswer` is the total over the answers that passed every
 * check, null when none did. `answersEstimated` counts the answers with token counts, of which
 * `answersWithoutCacheSplit` had no cache-read count and were estimated with every input token uncached.
 * `tokensPerAnswer` is the estimated answers' mean input and output tokens; `cachedInputShare` the share of their input
 * read from a cache. `histogram` counts the answers by their estimate, in bins every run of the comparison shares.
 */
export const RunEnergy = Schema.Struct({
  total: EnergyRange,
  perAnswer: EnergyRange,
  perCorrectAnswer: Schema.NullOr(EnergyRange),
  answersEstimated: Count,
  answersWithoutCacheSplit: Count,
  tokensPerAnswer: Schema.Number,
  cachedInputShare: Share,
  histogram: Schema.Array(EnergyBin),
  cleerRelease: Schema.String,
  cleerModel: Schema.String,
  caiecVersion: Schema.String,
  cacheReadRatio: Schema.Number
})
export type RunEnergy = typeof RunEnergy.Type

/**
 * One configuration's run in a comparison: `answers` counts every question asked, each time it was asked; `passed`
 * those that passed every check; `errors` those that ended without an answer to check; `passRate` is `passed` over
 * `answers`, null with none. `energy` is null when the run was not estimated.
 */
export const ComparedRun = Schema.Struct({
  configuration: Schema.String,
  label: Schema.String,
  modelId: Schema.String,
  answers: Count,
  passed: Count,
  errors: Count,
  passRate: Schema.NullOr(Share),
  energy: Schema.NullOr(RunEnergy)
})
export type ComparedRun = typeof ComparedRun.Type

/** A change from the baseline as a fraction of it (−0.59 for 59% less), with its range, lowest first. */
export const RelativeChange = Schema.Struct({
  change: Schema.Number,
  low: Schema.Number,
  high: Schema.Number
})
export type RelativeChange = typeof RelativeChange.Type

/** The energy saved in a month of `answers`, and as phone charges; negative when the candidate would use more. */
export const MonthlySaving = Schema.Struct({
  answers: Count,
  wh: Schema.Number,
  phoneCharges: Schema.Number
})
export type MonthlySaving = typeof MonthlySaving.Type

/**
 * How the candidate configuration compares with its baseline, as `energy.yaml` names them. `perCorrectAnswer` and
 * `total` are its energy's change; `accuracy` is whether their pass rates differ (Newcombe's interval at 95%: `tied`
 * when it includes no difference); `errorDifference` is the candidate's errors less the baseline's;
 * `baselineTokensRatio` the baseline's tokens per answer over the candidate's; `monthlySavings` what the candidate
 * saves at each monthly volume, from their energy per answer. A figure either run lacks is null.
 */
export const Versus = Schema.Struct({
  candidate: Schema.String,
  baseline: Schema.String,
  perCorrectAnswer: Schema.NullOr(RelativeChange),
  total: Schema.NullOr(RelativeChange),
  accuracy: Schema.NullOr(Schema.Literals(["tied", "candidate-ahead", "baseline-ahead"])),
  errorDifference: Schema.Int,
  baselineTokensRatio: Schema.NullOr(Schema.Number),
  monthlySavings: Schema.Array(MonthlySaving)
})
export type Versus = typeof Versus.Type

/** One condition the runs answered under, each run's value in `runs` order (null when it has none), and whether they differ. */
export const ConditionRow = Schema.Struct({
  name: Schema.String,
  values: Schema.Array(Schema.NullOr(Schema.String)),
  differs: Schema.Boolean
})
export type ConditionRow = typeof ConditionRow.Type

/** A caution about the comparison, or only information, to show above it. */
export const ComparisonWarning = Schema.Struct({
  severity: Schema.Literals(["warning", "info"]),
  text: Schema.String
})
export type ComparisonWarning = typeof ComparisonWarning.Type

/** How a configuration did on a question over its attempts: all passed, all failed, all errors, or a mix. */
export const QuestionVerdict = Schema.Literals(["passed", "failed", "error", "mixed"])
export type QuestionVerdict = typeof QuestionVerdict.Type

/**
 * One question's results in one configuration's run: its verdict, how many times it was asked, passed and ended in
 * an error, the mean energy of its estimated attempts (null when none was), and what its failed checks found, worded
 * as failures.
 */
export const QuestionRunResult = Schema.Struct({
  configuration: Schema.String,
  verdict: QuestionVerdict,
  asked: Count,
  passed: Count,
  errors: Count,
  wh: Schema.NullOr(WattHours),
  failures: Schema.Array(Schema.String)
})
export type QuestionRunResult = typeof QuestionRunResult.Type

/**
 * One question the comparison asked, with its results in each run. `differs` when the runs' verdicts differ;
 * `failedIn` names the configurations with a failed attempt; `errored` when any attempt ended in an error.
 */
export const ComparedQuestion = Schema.Struct({
  questionId: Schema.String,
  set: Schema.String,
  type: Schema.String,
  question: Schema.String,
  results: Schema.Array(QuestionRunResult),
  differs: Schema.Boolean,
  failedIn: Schema.Array(Schema.String),
  errored: Schema.Boolean
})
export type ComparedQuestion = typeof ComparedQuestion.Type

/** How many questions each of the question filters holds. */
export const QuestionTallies = Schema.Struct({
  all: Count,
  differ: Count,
  errored: Count,
  failedIn: Schema.Array(Schema.Struct({ configuration: Schema.String, questions: Count }))
})
export type QuestionTallies = typeof QuestionTallies.Type

/**
 * The latest comparison as the dashboard shows it, every figure computed: the runs one evaluation command started
 * together, one per configuration, over the same `questionCount` questions; how the candidate compares with its
 * baseline (`versus`, null without both); the conditions each run answered under; the warnings that apply; and each
 * question in ID order. `phoneCharge` is the energy of one smartphone charge and its source.
 */
export const LatestComparison = Schema.Struct({
  comparisonId: Uuid,
  startedAt: Schema.DateTimeUtcFromString,
  commit: Schema.String,
  repeat: Count,
  questionCount: Count,
  checks: Schema.Array(CheckDefinition),
  runs: Schema.Array(ComparedRun),
  versus: Schema.NullOr(Versus),
  conditions: Schema.Array(ConditionRow),
  warnings: Schema.Array(ComparisonWarning),
  questions: Schema.Array(ComparedQuestion),
  questionTallies: QuestionTallies,
  phoneCharge: Schema.Struct({ wh: WattHours, source: Schema.String, url: Schema.String })
})
export type LatestComparison = typeof LatestComparison.Type

/**
 * One check that ran on an answer, worded for its outcome (`label` or `failedLabel`), with what it checks and its
 * reason, such as the fact it found missing.
 */
export const AnswerCheck = Schema.Struct({
  check: Schema.String,
  pass: Schema.Boolean,
  label: Schema.String,
  description: Schema.String,
  reason: Schema.NullOr(Schema.String)
})
export type AnswerCheck = typeof AnswerCheck.Type

/**
 * One attempt of one configuration at a question: its outcome and estimated energy (null when not estimated), the
 * answer's text and the citations its lookups returned (null and empty when the backend has no record of it), the
 * error when it ended without an answer, and each check that ran.
 */
export const AnswerDetail = Schema.Struct({
  configuration: Schema.String,
  attempt: Schema.Int,
  outcome: AnswerOutcome,
  wh: Schema.NullOr(WattHours),
  text: Schema.NullOr(Schema.String),
  citations: Schema.Array(Citation),
  error: Schema.NullOr(Schema.String),
  checks: Schema.Array(AnswerCheck)
})
export type AnswerDetail = typeof AnswerDetail.Type

/** A question's answers in a comparison, every configuration's attempts in `runs` order. */
export const QuestionDetail = Schema.Struct({
  questionId: Schema.String,
  question: Schema.String,
  answers: Schema.Array(AnswerDetail)
})
export type QuestionDetail = typeof QuestionDetail.Type

/** Returned as `404` when the comparison did not ask the question, or there is no such comparison. */
export class QuestionNotFound extends Schema.TaggedError<QuestionNotFound>()(
  "QuestionNotFound",
  { message: Schema.String },
  { httpApiStatus: 404 }
) {}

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
 * repeated post changes nothing. `unrecordedRequests` are the posted request IDs the backend has no record of, because
 * their traces were not written; their answers are stored without a request, so they count toward accuracy and have
 * no energy estimate.
 */
export const ComparisonReceived = Schema.Struct({
  comparisonId: Uuid,
  unrecordedRequests: Schema.Array(Uuid)
}).pipe(HttpApiSchema.status(201))
export type ComparisonReceived = typeof ComparisonReceived.Type

/**
 * Returned as `400` when a posted comparison contradicts itself or `app`: an answer to a question or check it does not
 * declare, more attempts than its repeat count, or a request the backend recorded for another configuration or outside
 * that configuration's evaluation run. `problems` lists each.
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
 * `GET /api/v1/evaluation-comparisons/latest`: the comparison the dashboard shows, the one the backend's environment
 * pins it to or else the latest by its start, or null when none has been posted. Public.
 *
 * `GET /api/v1/evaluation-comparisons/{comparisonId}/questions/{questionId}`: one question's answers in a comparison,
 * in full. Serves only answers the evaluation posted, never a user's question. Public.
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
  .add(
    HttpApiEndpoint.get("question", "/evaluation-comparisons/:comparisonId/questions/:questionId", {
      params: { comparisonId: Uuid, questionId: Schema.String },
      success: QuestionDetail,
      error: QuestionNotFound
    })
  )

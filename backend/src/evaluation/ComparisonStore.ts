import { randomUUID } from "node:crypto"

import { and, asc, desc, eq, inArray } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Context, DateTime, Effect, Layer, Redacted, Schema } from "effect"
import pg from "pg"

import { ConfigFileError } from "@policyhuis/node-config"
import type { LatestComparison, PostedComparison, QuestionDetail } from "@policyhuis/protocol/EvaluationsApi"
import { AnswerOutcome } from "@policyhuis/protocol/EvaluationsApi"

import { AgentConfig } from "../config/AgentConfig.ts"
import { AppDatabaseConfig } from "../config/BackendConfig.ts"
import { EnergyConfig } from "../config/EnergyConfig.ts"
import { DashboardConfig } from "../config/Environment.ts"
import {
  evaluationAnswers,
  evaluationCheckResults,
  evaluationChecks,
  evaluationComparisons,
  evaluationQuestions,
  evaluationQuestionSets,
  requests,
  toolCalls
} from "../db/schema.ts"
import { FactorStore } from "../energy/FactorStore.ts"
import { comparisonProblems, numberAttempts, requestProblems, unrecordedRequests } from "./Comparison.ts"
import type { ConfigurationInfo } from "./Latest.ts"
import { assembleLatest } from "./Latest.ts"
import { assembleQuestion } from "./QuestionAnswers.ts"

/** A posted comparison that contradicts itself or `app`; `problems` says how, and nothing was written. */
export class ComparisonRejected extends Schema.TaggedError<ComparisonRejected>()("ComparisonRejected", {
  problems: Schema.Array(Schema.String)
}) {}

export class ComparisonWriteFailed extends Schema.TaggedError<ComparisonWriteFailed>()("ComparisonWriteFailed", {
  message: Schema.String
}) {}

export class ComparisonReadFailed extends Schema.TaggedError<ComparisonReadFailed>()("ComparisonReadFailed", {
  message: Schema.String
}) {}

/** The comparison is not stored, or did not ask the question. */
export class QuestionNotStored extends Schema.TaggedError<QuestionNotStored>()("QuestionNotStored", {
  comparisonId: Schema.String,
  questionId: Schema.String
}) {}

const decodeOutcome = Schema.decodeUnknownSync(AnswerOutcome)

/**
 * How a post ended: `written`, or `existing` when a comparison with its ID was already stored and nothing changed,
 * with the posted request IDs the backend has no record of, whose answers are stored without them.
 */
export interface Recorded {
  readonly status: "written" | "existing"
  readonly unrecordedRequests: ReadonlyArray<string>
}

export class ComparisonStore extends Context.Service<
  ComparisonStore,
  {
    readonly record: (posted: PostedComparison) => Effect.Effect<Recorded, ComparisonRejected | ComparisonWriteFailed>
    /**
     * The comparison the dashboard shows, as it reads it: the pinned one (`DashboardConfig`), or else the one that
     * started last, or null when none is stored.
     */
    readonly latest: () => Effect.Effect<LatestComparison | null, ComparisonReadFailed>
    /** One question's answers in a comparison, in full. */
    readonly question: (
      comparisonId: string,
      questionId: string
    ) => Effect.Effect<QuestionDetail, QuestionNotStored | ComparisonReadFailed>
  }
>()("backend/ComparisonStore") {
  /**
   * Writes and reads the `evaluation_*` tables of the `app` database (`AppDatabaseConfig`), over a pool of its own. A
   * run is labelled with its configuration's label in `agent.yaml`. Fails at startup with a `ConfigFileError` naming
   * the environment file when the comparison it pins the dashboard to is not stored.
   */
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { url } = yield* AppDatabaseConfig
      const config = yield* AgentConfig
      const energyConfig = yield* EnergyConfig
      const factorStore = yield* FactorStore
      const { pinned, path } = yield* DashboardConfig
      const configurations: Readonly<Record<string, { readonly label: string; readonly modelId: string } | undefined>> =
        config.model.configurations
      const info: ConfigurationInfo = {
        order: [...config.model.offered, ...Object.keys(config.model.configurations)],
        describe: (configuration) => configurations[configuration]
      }
      const pool = yield* Effect.acquireRelease(
        Effect.sync(() => new pg.Pool({ connectionString: Redacted.value(url), max: 2 })),
        (opened) => Effect.promise(() => opened.end())
      )
      const db = drizzle(pool)
      if (pinned !== null) {
        const stored = yield* Effect.tryPromise({
          try: () => isStored(db, pinned),
          catch: (cause) => new ComparisonReadFailed({ message: String(cause) })
        })
        if (!stored) {
          return yield* new ConfigFileError({
            path,
            message: `dashboard.comparison "${pinned}" is not a stored comparison`
          })
        }
      }
      const attempt = <A>(run: () => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (cause) => new ComparisonWriteFailed({ message: String(cause) }) })

      return {
        record: Effect.fn("ComparisonStore.record")(function* (posted: PostedComparison) {
          const own = comparisonProblems(posted)
          if (own.length > 0) return yield* new ComparisonRejected({ problems: own })
          const ids = posted.answers.flatMap((answer) => (answer.requestId === null ? [] : [answer.requestId]))
          const recorded =
            ids.length === 0
              ? []
              : yield* attempt(() =>
                  db
                    .select({
                      requestId: requests.requestId,
                      modelConfig: requests.modelConfig,
                      evaluationRunId: requests.evaluationRunId
                    })
                    .from(requests)
                    .where(inArray(requests.requestId, ids))
                )
          const against = requestProblems(posted.answers, recorded)
          if (against.length > 0) return yield* new ComparisonRejected({ problems: against })
          const unrecorded = unrecordedRequests(posted.answers, recorded)
          const missing = new Set(unrecorded)
          const storable: PostedComparison = {
            ...posted,
            answers: posted.answers.map((answer) =>
              answer.requestId !== null && missing.has(answer.requestId) ? { ...answer, requestId: null } : answer
            )
          }
          const status = yield* attempt(() => db.transaction((tx) => insertComparison(tx, storable)))
          return { status, unrecordedRequests: unrecorded }
        }),
        latest: Effect.fn("ComparisonStore.latest")(
          function* () {
            const stored = yield* Effect.tryPromise(() => readShown(db, pinned))
            if (stored === null) return null
            const factors = yield* factorStore.factorsFor(Object.values(energyConfig.configurations))
            return assembleLatest(stored, info, { config: energyConfig, factors })
          },
          Effect.mapError((error) => new ComparisonReadFailed({ message: String(error) }))
        ),
        question: Effect.fn("ComparisonStore.question")(function* (comparisonId: string, questionId: string) {
          const stored = yield* Effect.tryPromise({
            try: () => readQuestion(db, comparisonId, questionId),
            catch: (error) => new ComparisonReadFailed({ message: String(error) })
          })
          if (stored === null) return yield* new QuestionNotStored({ comparisonId, questionId })
          const factors = yield* factorStore
            .factorsFor(Object.values(energyConfig.configurations))
            .pipe(Effect.mapError((error) => new ComparisonReadFailed({ message: error.message })))
          return assembleQuestion(stored, info, { config: energyConfig, factors })
        })
      }
    })
  )
}

type Transaction = Parameters<Parameters<ReturnType<typeof drizzle>["transaction"]>[0]>[0]

/**
 * Inserts the comparison and everything in it, unless a comparison with its ID is already stored, in which case it
 * inserts nothing.
 */
const insertComparison = async (tx: Transaction, posted: PostedComparison): Promise<Recorded["status"]> => {
  const comparisonId = posted.comparisonId
  const inserted = await tx
    .insert(evaluationComparisons)
    .values({
      comparisonId,
      startedAt: DateTime.toDateUtc(posted.startedAt),
      commit: posted.commit,
      repeat: posted.repeat
    })
    .onConflictDoNothing({ target: evaluationComparisons.comparisonId })
    .returning({ comparisonId: evaluationComparisons.comparisonId })
  if (inserted.length === 0) return "existing"

  await tx
    .insert(evaluationQuestionSets)
    .values(posted.sets.map((set) => ({ comparisonId, prefix: set.prefix, city: set.city, fileSha256: set.sha256 })))
  const questions = posted.sets.flatMap((set) =>
    set.questions.map((question) => ({
      comparisonId,
      questionId: question.id,
      setPrefix: set.prefix,
      type: question.type,
      question: question.question
    }))
  )
  if (questions.length > 0) await tx.insert(evaluationQuestions).values(questions)
  if (posted.checks.length > 0) {
    await tx.insert(evaluationChecks).values(
      posted.checks.map((check) => ({
        comparisonId,
        checkName: check.name,
        label: check.label,
        failedLabel: check.failedLabel,
        description: check.description
      }))
    )
  }
  const answers = numberAttempts(posted.answers).map(({ answer, attempt }) => ({ answer, attempt, id: randomUUID() }))
  if (answers.length > 0) {
    await tx.insert(evaluationAnswers).values(
      answers.map(({ answer, attempt, id }) => ({
        answerId: id,
        comparisonId,
        configuration: answer.configuration,
        questionId: answer.questionId,
        attempt,
        requestId: answer.requestId,
        outcome: answer.outcome,
        error: answer.error
      }))
    )
  }
  const results = answers.flatMap(({ answer, id }) =>
    answer.checks.map((check) => ({
      answerId: id,
      comparisonId,
      checkName: check.check,
      pass: check.pass,
      reason: check.reason
    }))
  )
  if (results.length > 0) await tx.insert(evaluationCheckResults).values(results)
  return "written"
}

type Database = ReturnType<typeof drizzle>

const isStored = async (db: Database, comparisonId: string) => {
  const rows = await db
    .select({ comparisonId: evaluationComparisons.comparisonId })
    .from(evaluationComparisons)
    .where(eq(evaluationComparisons.comparisonId, comparisonId))
  return rows.length > 0
}

/** The rows of the comparison `pinned` names, or else of the one that started last; null when none is stored. */
const readShown = async (db: Database, pinned: string | null) => {
  const [comparison] = await (pinned === null
    ? db
        .select()
        .from(evaluationComparisons)
        .orderBy(desc(evaluationComparisons.startedAt), desc(evaluationComparisons.postedAt))
        .limit(1)
    : db.select().from(evaluationComparisons).where(eq(evaluationComparisons.comparisonId, pinned)))
  if (comparison === undefined) return null
  const id = comparison.comparisonId
  const [questions, checks, answers, checkResults] = await Promise.all([
    db
      .select({
        questionId: evaluationQuestions.questionId,
        setPrefix: evaluationQuestions.setPrefix,
        type: evaluationQuestions.type,
        question: evaluationQuestions.question
      })
      .from(evaluationQuestions)
      .where(eq(evaluationQuestions.comparisonId, id))
      .orderBy(asc(evaluationQuestions.setPrefix), asc(evaluationQuestions.questionId)),
    checksOf(db, id),
    db
      .select({
        answerId: evaluationAnswers.answerId,
        configuration: evaluationAnswers.configuration,
        questionId: evaluationAnswers.questionId,
        outcome: evaluationAnswers.outcome,
        modelId: requests.modelId,
        promptVersion: requests.promptVersion,
        modelSettings: requests.modelSettings,
        inputTokens: requests.inputTokens,
        outputTokens: requests.outputTokens,
        cacheReadTokens: requests.cacheReadTokens
      })
      .from(evaluationAnswers)
      .leftJoin(requests, eq(requests.requestId, evaluationAnswers.requestId))
      .where(eq(evaluationAnswers.comparisonId, id))
      .orderBy(asc(evaluationAnswers.questionId), asc(evaluationAnswers.attempt)),
    db
      .select({
        answerId: evaluationCheckResults.answerId,
        checkName: evaluationCheckResults.checkName,
        pass: evaluationCheckResults.pass
      })
      .from(evaluationCheckResults)
      .where(eq(evaluationCheckResults.comparisonId, id))
  ])
  return {
    comparison,
    questions,
    checks,
    answers: answers.map((answer) => ({ ...answer, outcome: decodeOutcome(answer.outcome) })),
    checkResults
  }
}

/** A comparison's check definitions. */
const checksOf = (db: Database, comparisonId: string) =>
  db
    .select({
      checkName: evaluationChecks.checkName,
      label: evaluationChecks.label,
      failedLabel: evaluationChecks.failedLabel,
      description: evaluationChecks.description
    })
    .from(evaluationChecks)
    .where(eq(evaluationChecks.comparisonId, comparisonId))

/**
 * The rows of one question in a comparison: its answers with their requests' text and token counts, their check
 * results, and their requests' successful lookups; null when the comparison did not ask it. Only requests an
 * evaluation answer names are read.
 */
const readQuestion = async (db: Database, comparisonId: string, questionId: string) => {
  const [question] = await db
    .select({ questionId: evaluationQuestions.questionId, question: evaluationQuestions.question })
    .from(evaluationQuestions)
    .where(and(eq(evaluationQuestions.comparisonId, comparisonId), eq(evaluationQuestions.questionId, questionId)))
  if (question === undefined) return null
  const [checks, answers] = await Promise.all([
    checksOf(db, comparisonId),
    db
      .select({
        answerId: evaluationAnswers.answerId,
        configuration: evaluationAnswers.configuration,
        attempt: evaluationAnswers.attempt,
        outcome: evaluationAnswers.outcome,
        error: evaluationAnswers.error,
        requestId: evaluationAnswers.requestId,
        answerText: requests.answerText,
        inputTokens: requests.inputTokens,
        outputTokens: requests.outputTokens,
        cacheReadTokens: requests.cacheReadTokens
      })
      .from(evaluationAnswers)
      .leftJoin(requests, eq(requests.requestId, evaluationAnswers.requestId))
      .where(and(eq(evaluationAnswers.comparisonId, comparisonId), eq(evaluationAnswers.questionId, questionId)))
  ])
  const answerIds = answers.map((answer) => answer.answerId)
  const requestIds = answers.flatMap((answer) => (answer.requestId === null ? [] : [answer.requestId]))
  const [checkResults, lookups] = await Promise.all([
    answerIds.length === 0
      ? []
      : db
          .select({
            answerId: evaluationCheckResults.answerId,
            checkName: evaluationCheckResults.checkName,
            pass: evaluationCheckResults.pass,
            reason: evaluationCheckResults.reason
          })
          .from(evaluationCheckResults)
          .where(inArray(evaluationCheckResults.answerId, answerIds)),
    requestIds.length === 0
      ? []
      : db
          .select({ requestId: toolCalls.requestId, result: toolCalls.result })
          .from(toolCalls)
          .where(and(inArray(toolCalls.requestId, requestIds), eq(toolCalls.outcome, "success")))
          .orderBy(asc(toolCalls.step))
  ])
  return {
    ...question,
    checks,
    answers: answers.map((answer) => ({ ...answer, outcome: decodeOutcome(answer.outcome) })),
    checkResults,
    lookups
  }
}

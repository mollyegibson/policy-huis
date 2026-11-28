import { randomUUID } from "node:crypto"

import { asc, desc, eq, inArray } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Context, DateTime, Effect, Layer, Redacted, Schema } from "effect"
import pg from "pg"

import type { LatestComparison, PostedComparison } from "@policyhuis/protocol/EvaluationsApi"
import { AnswerOutcome } from "@policyhuis/protocol/EvaluationsApi"

import { AgentConfig } from "../config/AgentConfig.ts"
import { AppDatabaseConfig } from "../config/BackendConfig.ts"
import { EnergyConfig } from "../config/EnergyConfig.ts"
import {
  evaluationAnswers,
  evaluationCheckResults,
  evaluationChecks,
  evaluationComparisons,
  evaluationQuestions,
  evaluationQuestionSets,
  requests
} from "../db/schema.ts"
import { FactorStore } from "../energy/FactorStore.ts"
import { comparisonProblems, numberAttempts, requestProblems } from "./Comparison.ts"
import type { ConfigurationInfo } from "./Latest.ts"
import { assembleLatest } from "./Latest.ts"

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

const decodeOutcome = Schema.decodeUnknownSync(AnswerOutcome)

/** How a post ended: `written`, or `existing` when a comparison with its ID was already stored and nothing changed. */
export type Recorded = "written" | "existing"

export class ComparisonStore extends Context.Service<
  ComparisonStore,
  {
    readonly record: (posted: PostedComparison) => Effect.Effect<Recorded, ComparisonRejected | ComparisonWriteFailed>
    /** The comparison that started last, as the dashboard reads it, or null when none is stored. */
    readonly latest: () => Effect.Effect<LatestComparison | null, ComparisonReadFailed>
  }
>()("backend/ComparisonStore") {
  /**
   * Writes and reads the `evaluation_*` tables of the `app` database (`AppDatabaseConfig`), over a pool of its own. A
   * run is labelled with its configuration's label in `agent.yaml`.
   */
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { url } = yield* AppDatabaseConfig
      const config = yield* AgentConfig
      const energyConfig = yield* EnergyConfig
      const factorStore = yield* FactorStore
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
          return yield* attempt(() => db.transaction((tx) => insertComparison(tx, posted)))
        }),
        latest: Effect.fn("ComparisonStore.latest")(
          function* () {
            const stored = yield* Effect.tryPromise(() => readLatest(db))
            if (stored === null) return null
            const factors = yield* factorStore.factorsFor(Object.values(energyConfig.configurations))
            return assembleLatest(stored, info, { config: energyConfig, factors })
          },
          Effect.mapError((error) => new ComparisonReadFailed({ message: String(error) }))
        )
      }
    })
  )
}

type Transaction = Parameters<Parameters<ReturnType<typeof drizzle>["transaction"]>[0]>[0]

/**
 * Inserts the comparison and everything in it, unless a comparison with its ID is already stored, in which case it
 * inserts nothing.
 */
const insertComparison = async (tx: Transaction, posted: PostedComparison): Promise<Recorded> => {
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

/** The rows of the comparison that started last, or null when none is stored. */
const readLatest = async (db: Database) => {
  const [comparison] = await db
    .select()
    .from(evaluationComparisons)
    .orderBy(desc(evaluationComparisons.startedAt), desc(evaluationComparisons.postedAt))
    .limit(1)
  if (comparison === undefined) return null
  const id = comparison.comparisonId
  const [sets, questions, checks, answers, checkResults] = await Promise.all([
    db
      .select({ prefix: evaluationQuestionSets.prefix, city: evaluationQuestionSets.city })
      .from(evaluationQuestionSets)
      .where(eq(evaluationQuestionSets.comparisonId, id))
      .orderBy(asc(evaluationQuestionSets.prefix)),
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
    db
      .select({
        checkName: evaluationChecks.checkName,
        label: evaluationChecks.label,
        description: evaluationChecks.description
      })
      .from(evaluationChecks)
      .where(eq(evaluationChecks.comparisonId, id)),
    db
      .select({
        answerId: evaluationAnswers.answerId,
        configuration: evaluationAnswers.configuration,
        questionId: evaluationAnswers.questionId,
        outcome: evaluationAnswers.outcome,
        evaluationRunId: requests.evaluationRunId,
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
    sets,
    questions,
    checks,
    answers: answers.map((answer) => ({ ...answer, outcome: decodeOutcome(answer.outcome) })),
    checkResults
  }
}

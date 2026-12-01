import { sql } from "drizzle-orm"
import {
  boolean,
  char,
  check,
  foreignKey,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid
} from "drizzle-orm/pg-core"

import { ANSWER_OUTCOMES } from "@policyhuis/protocol/EvaluationsApi"

import { TOOL_OUTCOMES } from "../loop/Outcome.ts"
import { TRACE_OUTCOMES } from "../trace/Trace.ts"

/** A `CHECK … IN (…)` list; the values are the domain's own literals, never user input. */
const inList = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(", "))

/**
 * The backend's own schema: one row per question in `requests`, one per tool call in `tool_calls`, and the graded
 * evaluation comparisons the evaluation posts, in the `evaluation_*` tables.
 */
export const app = pgSchema("app")

export const requests = app.table(
  "requests",
  {
    requestId: uuid("request_id").primaryKey(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    question: text("question").notNull(),
    /** The model configuration's key in `config/agent.yaml`. */
    modelConfig: text("model_config").notNull(),
    modelId: text("model_id").notNull(),
    /** The configuration's settings beyond its model ID, such as its effort; empty for a configuration with none. */
    modelSettings: jsonb("model_settings").notNull().default({}),
    /** The evaluation run the question was asked in; null for a question from a user. */
    evaluationRunId: uuid("evaluation_run_id"),
    /** The cities the question named, whose servers alone were offered for it; null for a question asked before cities. */
    cities: text("cities").array(),
    promptVersion: text("prompt_version").notNull(),
    outcome: text("outcome").notNull(),
    steps: integer("steps").notNull(),
    modelRetries: integer("model_retries").notNull(),
    /** The raw error when the outcome is failed; never sent to the browser. */
    errorDetail: text("error_detail"),
    unavailableServers: text("unavailable_servers").array().notNull(),
    /** Every input token, cache reads and writes included. */
    inputTokens: integer("input_tokens").notNull(),
    /** Every output token, reasoning included. */
    outputTokens: integer("output_tokens").notNull(),
    /** Null when the provider did not report the count for every step. */
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    reasoningTokens: integer("reasoning_tokens"),
    latencyMs: integer("latency_ms").notNull(),
    answerText: text("answer_text").notNull()
  },
  (table) => [check("requests_outcome_check", sql`${table.outcome} IN (${inList(TRACE_OUTCOMES)})`)]
)

export const toolCalls = app.table(
  "tool_calls",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => requests.requestId),
    /** The UUID the backend gave the call. */
    callId: uuid("call_id").notNull(),
    /** The ID the model's provider gave the call, which the provider need not keep unique. */
    providerCallId: text("provider_call_id").notNull(),
    step: integer("step").notNull(),
    tool: text("tool").notNull(),
    arguments: jsonb("arguments").notNull(),
    outcome: text("outcome").notNull(),
    /** The tool's `structuredContent`, including its citations. */
    result: jsonb("result").notNull(),
    /** Null when the call's end was never recorded. */
    latencyMs: integer("latency_ms")
  },
  (table) => [
    primaryKey({ columns: [table.requestId, table.callId] }),
    check("tool_calls_outcome_check", sql`${table.outcome} IN (${inList(TOOL_OUTCOMES)})`)
  ]
)

/** One row per evaluation command: the runs it started together, one per model configuration. */
export const evaluationComparisons = app.table(
  "evaluation_comparisons",
  {
    /** Made by the evaluation, so a repeated post is recognized. */
    comparisonId: uuid("comparison_id").primaryKey(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
    /** The evaluation code's commit, marked `-dirty` when the tree had changes. */
    commit: text("commit").notNull(),
    /** How many times each question was asked of each configuration. */
    repeat: integer("repeat").notNull()
  },
  (table) => [check("evaluation_comparisons_repeat_check", sql`${table.repeat} >= 1`)]
)

/** The question sets a comparison asked, with each file's SHA-256. */
export const evaluationQuestionSets = app.table(
  "evaluation_question_sets",
  {
    comparisonId: uuid("comparison_id")
      .notNull()
      .references(() => evaluationComparisons.comparisonId),
    prefix: text("prefix").notNull(),
    city: text("city").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull()
  },
  (table) => [primaryKey({ columns: [table.comparisonId, table.prefix] })]
)

/** Each question a comparison asked, as its set declared it then. */
export const evaluationQuestions = app.table(
  "evaluation_questions",
  {
    comparisonId: uuid("comparison_id").notNull(),
    questionId: text("question_id").notNull(),
    setPrefix: text("set_prefix").notNull(),
    type: text("type").notNull(),
    question: text("question").notNull()
  },
  (table) => [
    primaryKey({ columns: [table.comparisonId, table.questionId] }),
    foreignKey({
      columns: [table.comparisonId, table.setPrefix],
      foreignColumns: [evaluationQuestionSets.comparisonId, evaluationQuestionSets.prefix]
    })
  ]
)

/** The checks a comparison's evaluation defined, with the label and description the dashboard shows. */
export const evaluationChecks = app.table(
  "evaluation_checks",
  {
    comparisonId: uuid("comparison_id")
      .notNull()
      .references(() => evaluationComparisons.comparisonId),
    checkName: text("check_name").notNull(),
    label: text("label").notNull(),
    /** Null for a comparison posted before checks carried a failure wording. */
    failedLabel: text("failed_label"),
    description: text("description").notNull()
  },
  (table) => [primaryKey({ columns: [table.comparisonId, table.checkName] })]
)

/** One row per graded answer: a question asked of one configuration, once per attempt. */
export const evaluationAnswers = app.table(
  "evaluation_answers",
  {
    answerId: uuid("answer_id").primaryKey(),
    comparisonId: uuid("comparison_id").notNull(),
    configuration: text("configuration").notNull(),
    questionId: text("question_id").notNull(),
    /** From 1 to the comparison's `repeat`, in the order the evaluation reported the answers. */
    attempt: integer("attempt").notNull(),
    /** The request that answered; null when the stream ended before `Complete`. */
    requestId: uuid("request_id")
      .unique()
      .references(() => requests.requestId),
    outcome: text("outcome").notNull(),
    /** The evaluation's error, when the outcome is `error`. */
    error: text("error")
  },
  (table) => [
    unique("evaluation_answers_attempt_unique").on(
      table.comparisonId,
      table.configuration,
      table.questionId,
      table.attempt
    ),
    foreignKey({
      columns: [table.comparisonId, table.questionId],
      foreignColumns: [evaluationQuestions.comparisonId, evaluationQuestions.questionId]
    }),
    check("evaluation_answers_outcome_check", sql`${table.outcome} IN (${inList(ANSWER_OUTCOMES)})`),
    check("evaluation_answers_attempt_check", sql`${table.attempt} >= 1`)
  ]
)

/** One row per check that ran on an answer; a check applied to an answer when it has a row here. */
export const evaluationCheckResults = app.table(
  "evaluation_check_results",
  {
    answerId: uuid("answer_id")
      .notNull()
      .references(() => evaluationAnswers.answerId),
    comparisonId: uuid("comparison_id").notNull(),
    checkName: text("check_name").notNull(),
    pass: boolean("pass").notNull(),
    reason: text("reason")
  },
  (table) => [
    primaryKey({ columns: [table.answerId, table.checkName] }),
    foreignKey({
      columns: [table.comparisonId, table.checkName],
      foreignColumns: [evaluationChecks.comparisonId, evaluationChecks.checkName]
    })
  ]
)

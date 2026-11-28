import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"

import { InvalidComparison, QuestionNotFound } from "@policyhuis/protocol/EvaluationsApi"
import { PolicyHuisApi } from "@policyhuis/protocol/QuestionsApi"

import { ComparisonStore } from "../evaluation/ComparisonStore.ts"

/**
 * `GET /api/v1/evaluation-comparisons/latest`: the latest comparison for the dashboard; a database that cannot be read
 * is a `500`.
 *
 * `GET /api/v1/evaluation-comparisons/{comparisonId}/questions/{questionId}`: one question's answers in full, `404`
 * when the comparison did not ask it.
 *
 * `POST /api/v1/evaluation-comparisons`: stores a graded comparison, answering `201` with its ID whether this post
 * wrote it or an earlier one did, and with the posted requests it has no record of, whose answers are stored without
 * them. A comparison that contradicts itself or `app` is answered `400` with its problems.
 */
export const EvaluationsLive = HttpApiBuilder.group(PolicyHuisApi, "evaluations", (handlers) =>
  Effect.gen(function* () {
    const store = yield* ComparisonStore
    return handlers
      .handle("latest", () => store.latest().pipe(Effect.orDie))
      .handle("question", ({ params }) =>
        store.question(params.comparisonId, params.questionId).pipe(
          Effect.catchTags({
            QuestionNotStored: ({ comparisonId, questionId }) =>
              Effect.fail(
                new QuestionNotFound({ message: `Comparison ${comparisonId} did not ask question ${questionId}` })
              ),
            ComparisonReadFailed: (error) => Effect.die(error)
          })
        )
      )
      .handle(
        "post",
        Effect.fn("Evaluations.post")(function* ({ payload }) {
          const recorded = yield* store.record(payload).pipe(
            Effect.catchTags({
              ComparisonRejected: ({ problems }) =>
                Effect.fail(
                  new InvalidComparison({
                    problems: [...problems],
                    message: `The comparison was not stored: ${problems.join("; ")}`
                  })
                ),
              ComparisonWriteFailed: (error) => Effect.die(error)
            })
          )
          yield* Effect.logInfo(
            recorded.status === "written" ? "Stored an evaluation comparison" : "Evaluation comparison already stored"
          ).pipe(Effect.annotateLogs({ comparisonId: payload.comparisonId, answers: payload.answers.length }))
          if (recorded.unrecordedRequests.length > 0) {
            yield* Effect.logWarning(
              `${String(recorded.unrecordedRequests.length)} posted requests were not recorded, so their answers have no energy estimate`
            ).pipe(Effect.annotateLogs({ comparisonId: payload.comparisonId, requests: recorded.unrecordedRequests }))
          }
          return { comparisonId: payload.comparisonId, unrecordedRequests: [...recorded.unrecordedRequests] }
        })
      )
  })
)

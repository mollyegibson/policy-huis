import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"

import { InvalidComparison } from "@policyhuis/protocol/EvaluationsApi"
import { PolicyHuisApi } from "@policyhuis/protocol/QuestionsApi"

import { ComparisonStore } from "../evaluation/ComparisonStore.ts"

/**
 * `GET /api/v1/evaluation-comparisons/latest`: the latest comparison for the dashboard; a database that cannot be read
 * is a `500`.
 *
 * `POST /api/v1/evaluation-comparisons`: stores a graded comparison, answering `201` with its ID whether this post
 * wrote it or an earlier one did. A comparison that contradicts itself or `app` is answered `400` with its problems.
 */
export const EvaluationsLive = HttpApiBuilder.group(PolicyHuisApi, "evaluations", (handlers) =>
  Effect.gen(function* () {
    const store = yield* ComparisonStore
    return handlers
      .handle("latest", () => store.latest().pipe(Effect.orDie))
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
            recorded === "written" ? "Stored an evaluation comparison" : "Evaluation comparison already stored"
          ).pipe(Effect.annotateLogs({ comparisonId: payload.comparisonId, answers: payload.answers.length }))
          return { comparisonId: payload.comparisonId }
        })
      )
  })
)

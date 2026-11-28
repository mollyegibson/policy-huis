import { Effect } from "effect"

import { ApiClient } from "../api/ApiClient.ts"
import { apiRuntime } from "../api/runtime.ts"

/** The latest evaluation comparison, from `GET /api/v1/evaluation-comparisons/latest`, or null when none is posted. */
export const comparisonAtom = apiRuntime.atom(
  Effect.gen(function* () {
    const client = yield* ApiClient
    return yield* client.evaluations.latest()
  })
)

import { Effect } from "effect"
import { Atom } from "effect/reactivity"

import { ApiClient } from "../api/ApiClient.ts"
import { apiRuntime } from "../api/runtime.ts"

/** One question's answers in a comparison, fetched the first time its row is opened, by comparison then question. */
export const questionAtom = Atom.family((comparisonId: string) =>
  Atom.family((questionId: string) =>
    apiRuntime.atom(
      Effect.gen(function* () {
        const client = yield* ApiClient
        return yield* client.evaluations.question({ params: { comparisonId, questionId } })
      })
    )
  )
)

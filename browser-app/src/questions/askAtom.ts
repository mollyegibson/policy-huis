import { Effect, Stream } from "effect"

import { QuestionRequest } from "@policyhuis/protocol/QuestionsApi"

import { ApiClient } from "../api/ApiClient.ts"
import { apiRuntime } from "../api/runtime.ts"
import { initialState, reduce } from "./QuestionState.ts"

/**
 * A question to ask, the cities it is about, whose servers alone answer it, and the model configuration to answer it;
 * a null model leaves the choice to the backend's default.
 */
export interface Ask {
  readonly question: string
  readonly cities: ReadonlyArray<string>
  readonly model: string | null
}

/**
 * The current question's state, as a stream of states folded from the backend's events. Writing a question starts a
 * new answer and interrupts the one before it; writing `Atom.Interrupt` stops it.
 */
export const askAtom = apiRuntime.fn(({ question, cities, model }: Ask) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const client = yield* ApiClient
      const payload = QuestionRequest.make(model === null ? { question, cities } : { question, cities, model })
      return yield* client.questions.ask({ payload })
    })
  ).pipe(Stream.scan(() => initialState, reduce))
)

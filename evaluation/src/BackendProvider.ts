import { Context, Effect, Layer, Stream } from "effect"
import type { ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import type { ApiProvider, ProviderResponse } from "promptfoo"

import { PolicyHuisApi, QuestionRequest } from "@policyhuis/protocol/QuestionsApi"

import { foldAnswer } from "./Answer.ts"
import type { Answer } from "./Answer.ts"
import { BackendConfig } from "./EvaluationConfig.ts"

const makeClient = Effect.gen(function* () {
  const { url } = yield* BackendConfig
  return yield* HttpApiClient.make(PolicyHuisApi, { baseUrl: url })
})

/** The typed client for the backend's API, at `EVALUATION_BACKEND_URL`. */
export class BackendClient extends Context.Service<BackendClient, Effect.Success<typeof makeClient>>()(
  "evaluation/BackendClient"
) {
  static readonly layer = Layer.effect(this, makeClient).pipe(Layer.provide(FetchHttpClient.layer))
}

/**
 * Which of the backend's model configurations answers, the backend's default when `model` is absent, and the
 * evaluation run its traces are marked with.
 */
export interface Target {
  readonly model?: string
  readonly evaluationRunId: string
}

/**
 * Asks the backend one question about `cities`, the backend's keys for them, and collects every event it streams into
 * the question's `Answer`.
 */
export const ask = Effect.fn("BackendProvider.ask")(function* (
  question: string,
  cities: ReadonlyArray<string>,
  target: Target
) {
  const client = yield* BackendClient
  const events = yield* client.questions.ask({ payload: QuestionRequest.make({ question, cities, ...target }) })
  return foldAnswer(yield* Stream.runCollect(events))
})

/**
 * The promptfoo result for an answer. An answer cut short by something other than the model (the stream ended
 * without `Complete`, a server or the model could not be reached) is a promptfoo error, which is left out of the pass
 * rates; every other answer is graded, its `Answer` attached as `metadata.answer` for the checks.
 */
/**
 * The answer's lookups, one line each: its tool, its arguments and how it ended, numbered in the order the agent made
 * them, for reading in promptfoo's viewer and the run's summary.
 */
export const lookupLines = (answer: Answer): string =>
  answer.lookups
    .map(
      (lookup, index) =>
        `${String(index + 1)}. ${lookup.tool} ${JSON.stringify(lookup.arguments)} → ${lookup.outcome ?? "unfinished"}`
    )
    .join("\n")

export const toProviderResponse = (answer: Answer): ProviderResponse => {
  const metadata = { lookups: lookupLines(answer), answer }
  if (answer.outcome === null) return { error: "The stream ended without Complete", metadata }
  if (answer.unavailableServers.length > 0) {
    return { error: `Unavailable: ${answer.unavailableServers.join(", ")}`, metadata }
  }
  if (answer.outcome === "failed") return { error: `Failed: ${answer.message ?? "no message"}`, metadata }
  const usage = answer.usage
  return {
    output: answer.text,
    metadata,
    ...(usage === null
      ? {}
      : {
          tokenUsage: {
            prompt: usage.inputTokens,
            completion: usage.outputTokens,
            total: usage.inputTokens + usage.outputTokens,
            ...(usage.cacheReadTokens === null ? {} : { cached: usage.cacheReadTokens }),
            ...(usage.reasoningTokens === null ? {} : { completionDetails: { reasoning: usage.reasoningTokens } })
          }
        })
  }
}

/** The cities a test case names in `vars.cities` (see `testCaseFor`); empty when it names none. */
export const citiesOf = (vars: Readonly<Record<string, unknown>> | undefined): ReadonlyArray<string> => {
  const cities = vars?.["cities"]
  return typeof cities === "string" ? cities.split(",").filter((city) => city.length > 0) : []
}

/**
 * A promptfoo provider that answers with the running backend's `target` model configuration, through `runtime`,
 * which provides its client, about the cities each test case names. `label` names it in promptfoo's results.
 */
export const backendProvider = <E>(
  runtime: ManagedRuntime.ManagedRuntime<BackendClient, E>,
  target: Target,
  label: string
): ApiProvider => ({
  id: () => `policyhuis-backend:${label}`,
  label,
  callApi: (prompt, context) =>
    runtime.runPromise(
      ask(prompt, citiesOf(context?.vars), target).pipe(
        Effect.match({
          onFailure: (error): ProviderResponse => ({
            error: `The backend could not answer: ${error instanceof Error ? `${error._tag}: ${error.message}` : error._tag}`
          }),
          onSuccess: toProviderResponse
        })
      )
    )
})

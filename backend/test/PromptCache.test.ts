import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Layer, Redacted, Ref } from "effect"
import { LanguageModel, Prompt } from "effect/ai"
import { HttpClient } from "effect/http"

import { withCacheBreakpoints } from "../src/loop/PromptCache.ts"
import { languageModel } from "../src/model/ModelLayer.ts"

const PROMPT = Prompt.make([
  { role: "system", content: "You answer housing questions." },
  { role: "user", content: "Can my rent go up?" },
  { role: "assistant", content: [{ type: "text", text: "Let me look." }] },
  { role: "user", content: "And by how much?" }
])

const anthropicOptions = (message: Prompt.Message | undefined) => message?.options["anthropic"]

describe("withCacheBreakpoints", () => {
  it("marks the system message and the last message, and nothing between", () => {
    const marked = withCacheBreakpoints(PROMPT).content
    expect(marked.map(anthropicOptions)).toEqual([
      { cacheControl: { type: "ephemeral" } },
      undefined,
      undefined,
      { cacheControl: { type: "ephemeral" } }
    ])
    expect(marked.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"])
  })

  it.effect("reaches Anthropic's request as cache_control on the system text and the last message's last block", () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<unknown>(null)
      const client = HttpClient.make((request) =>
        Effect.gen(function* () {
          const body = request.body
          if (body._tag === "Uint8Array") yield* Ref.set(sent, JSON.parse(new TextDecoder().decode(body.body)))
          return yield* Effect.die("the request is only captured")
        })
      )
      const model = languageModel(
        {
          provider: "anthropic",
          label: "Test frontier model",
          modelId: "test-claude",
          effort: "low",
          contextTokens: 100_000,
          answerTokens: 1_000,
          bytesPerToken: 4,
          maxConcurrentQuestions: 1
        },
        Redacted.make("test-key")
      ).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)))
      const exit = yield* LanguageModel.generateText({ prompt: withCacheBreakpoints(PROMPT) }).pipe(
        Effect.provide(model),
        Effect.exit
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(yield* Ref.get(sent)).toMatchObject({
        system: [{ type: "text", text: "You answer housing questions.", cache_control: { type: "ephemeral" } }],
        messages: [
          { role: "user", content: [{ type: "text", text: "Can my rent go up?" }] },
          { role: "assistant" },
          { role: "user", content: [{ type: "text", text: "And by how much?", cache_control: { type: "ephemeral" } }] }
        ]
      })
    })
  )
})

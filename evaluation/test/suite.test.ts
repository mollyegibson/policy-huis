import { fileURLToPath } from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Schema } from "effect"
import type { AssertionValueFunctionContext } from "promptfoo"

import { foldAnswer } from "../src/Answer.ts"
import { citiesOf, toProviderResponse } from "../src/BackendProvider.ts"
import { loadQuestions, QuestionFile, selectSets } from "../src/Questions.ts"
import { assertionsFor, testCaseFor } from "../src/suite.ts"
import { Complete, LookupEnded, LookupStarted, Sources, TextChunk } from "@policyhuis/protocol/QuestionsApi"
import { answer, ordinance } from "./fixtures.ts"

const QUESTIONS = fileURLToPath(new URL("../questions/sf.yaml", import.meta.url))
const AMS_QUESTIONS = fileURLToPath(new URL("../questions/ams.yaml", import.meta.url))

describe("the question file", () => {
  it.effect("decodes, with 77 questions", () =>
    Effect.gen(function* () {
      const { questions } = yield* loadQuestions(QUESTIONS)
      expect(questions).toHaveLength(77)
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect("decodes Amsterdam's set, whose every ID carries its prefix", () =>
    Effect.gen(function* () {
      const { prefix, questions } = yield* loadQuestions(AMS_QUESTIONS)
      expect(prefix).toBe("ams")
      expect(questions.length).toBeGreaterThan(0)
      expect(questions.filter((question) => !question.id.startsWith("ams-"))).toEqual([])
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect("gives the two sets no ID in common", () =>
    Effect.gen(function* () {
      const sf = yield* loadQuestions(QUESTIONS)
      const ams = yield* loadQuestions(AMS_QUESTIONS)
      const ids = new Set(sf.questions.map((question) => question.id))
      expect(ams.questions.filter((question) => ids.has(question.id))).toEqual([])
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it("rejects a repeated question ID", () => {
    const question = { id: "sf-bla-01", type: "report", question: "Q?", expect: {} }
    const decoded = Schema.decodeUnknownExit(QuestionFile)({
      city: "San Francisco",
      prefix: "sf",
      questions: [question, question]
    })
    expect(Exit.isFailure(decoded)).toBe(true)
  })

  it("rejects a file whose questions name another city", () => {
    const question = { id: "sf-bla-01", type: "report", question: "Q?", expect: {} }
    const decoded = Schema.decodeUnknownExit(QuestionFile)({ city: "Amsterdam", prefix: "ams", questions: [question] })
    expect(Exit.isFailure(decoded)).toBe(true)
  })
})

describe("selectSets", () => {
  const sf = { city: "San Francisco", prefix: "sf", questions: [] }
  const ams = { city: "Amsterdam", prefix: "ams", questions: [] }

  it("asks every set when none is named", () => {
    expect(selectSets([ams, sf], undefined)).toEqual({ selected: [ams, sf], unknown: [] })
  })

  it("asks the sets named by prefix, in their own order", () => {
    expect(selectSets([ams, sf], ["sf"])).toEqual({ selected: [sf], unknown: [] })
    expect(selectSets([ams, sf], ["sf", "ams"])).toEqual({ selected: [ams, sf], unknown: [] })
  })

  it("lists a named prefix no set declares", () => {
    expect(selectSets([ams, sf], ["sf", "nyc"]).unknown).toEqual(["nyc"])
  })
})

describe("assertionsFor", () => {
  it("gives every question the three answer checks, and the rest from its expectations", () => {
    const metrics = assertionsFor({
      id: "sf-mix-01",
      type: "rule + data",
      question: "Can my landlord raise my rent by 10%?",
      expect: {
        tools: ["sf_data_allowable_rent_increase"],
        documents: ["rent_ordinance"],
        notDocuments: ["bla_affordable_housing"],
        facts: [{ any: ["1.6%", "1.6 percent"], source: "allowable_rent_increase, version 2026-05-01" }]
      }
    }).map((assertion) => [assertion.type, assertion.metric, assertion.value])
    expect(metrics).toEqual([
      ["javascript", "completed", expect.any(Function)],
      ["javascript", "citationIdsExact", expect.any(Function)],
      ["javascript", "citesFigures", expect.any(Function)],
      ["javascript", "calledExpectedTool", expect.any(Function)],
      ["contains", "citedExpectedDocuments", "[sf_docs.rent_ordinance@"],
      ["not-contains", "notCitedDocuments", "[sf_docs.bla_affordable_housing@"],
      ["javascript", "expectedFacts", expect.any(Function)]
    ])
  })

  it.effect("turns each Amsterdam question's expectations into its checks", () =>
    Effect.gen(function* () {
      const { questions } = yield* loadQuestions(AMS_QUESTIONS)
      for (const question of questions) {
        const metrics = new Set(assertionsFor(question).map((assertion) => assertion.metric))
        expect(metrics.has("completed")).toBe(true)
        expect(metrics.has("calledExpectedTool")).toBe(question.expect.tools !== undefined)
        expect(metrics.has("calledWithArguments")).toBe(question.expect.arguments !== undefined)
        expect(metrics.has("mentions")).toBe(question.expect.mentions !== undefined)
        expect(metrics.has("citesNothing")).toBe(question.expect.citesNothing === true)
      }
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it("runs a check on the answer the provider attached, and fails a result that carries none", async () => {
    const [completedCheck] = assertionsFor({ id: "sf-decline-02", type: "decline", question: "Q?", expect: {} })
    const check = completedCheck?.value
    if (typeof check !== "function") throw new Error("expected a javascript assertion")
    const context = (metadata: Record<string, unknown> | undefined): AssertionValueFunctionContext => ({
      prompt: "Q?",
      vars: {},
      test: {},
      logProbs: undefined,
      provider: undefined,
      providerResponse: metadata === undefined ? undefined : { output: "A.", metadata }
    })
    expect(await check("A.", context({ answer: answer("A.") }))).toMatchObject({ pass: true })
    expect(await check("A.", context(undefined))).toMatchObject({ pass: false })
  })
})

describe("toProviderResponse", () => {
  const citation = ordinance("37.3(a)(1)")
  const lookupId = "0d5c2a3e-6a51-4a6f-8a0b-7d6b5e0c9f11"
  const requestId = "6f1c3c9e-2b8a-4b55-9d84-0f6a8c1d2e3f"

  it("grades an answered question, carrying everything the backend streamed", () => {
    const events = [
      LookupStarted.make({ lookupId, source: null, tool: "sf_docs_search_policy", title: "Search", arguments: {} }),
      LookupEnded.make({ lookupId, outcome: "succeeded", result: { passages: [] }, error: null }),
      Sources.make({ lookupId, citations: [citation] }),
      TextChunk.make({ text: "Up to the allowable " }),
      TextChunk.make({ text: `increase [${citation.citationId}].` }),
      Complete.make({
        requestId,
        outcome: "answered",
        message: null,
        cities: ["sf"],
        unavailableServers: [],
        model: { configuration: "frontier", modelId: "claude-opus-5-5" },
        usage: {
          inputTokens: 900,
          outputTokens: 120,
          cacheReadTokens: 300,
          cacheWriteTokens: 0,
          reasoningTokens: null
        },
        energy: null
      })
    ]
    const response = toProviderResponse(foldAnswer(events))
    expect(response.output).toBe(`Up to the allowable increase [${citation.citationId}].`)
    expect(response.metadata?.["lookups"]).toBe("1. sf_docs_search_policy {} → succeeded")
    expect(response.tokenUsage).toEqual({ prompt: 900, completion: 120, total: 1020, cached: 300 })
    expect(response.metadata?.["answer"]).toMatchObject({
      requestId,
      lookups: [{ tool: "sf_docs_search_policy", outcome: "succeeded" }],
      citations: [citation]
    })
  })

  it("keeps the last citation sent under each ID, as the backend sends a fuller quote again", () => {
    const outline = { ...citation, quote: "A landlord may increase the rent:" }
    const full = { ...citation, quote: "A landlord may increase the rent: once a year." }
    const other = ordinance("37.3(a)(2)")
    const events = [
      Sources.make({ lookupId, citations: [outline, other] }),
      Sources.make({ lookupId, citations: [full] })
    ]
    expect(foldAnswer(events).citations).toEqual([full, other])
  })

  it("makes a stream without Complete, or with a server unavailable, an error rather than a failed answer", () => {
    expect(toProviderResponse(foldAnswer([TextChunk.make({ text: "Partial" })])).error).toBe(
      "The stream ended without Complete"
    )
    const unavailable = Complete.make({
      requestId,
      outcome: "answered",
      message: null,
      cities: ["sf"],
      unavailableServers: ["sf-data"],
      model: { configuration: "local", modelId: "gpt-oss:20b" },
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: null, cacheWriteTokens: null, reasoningTokens: null },
      energy: null
    })
    expect(toProviderResponse(foldAnswer([unavailable])).error).toBe("Unavailable: sf-data")
  })
})

describe("the cities a question is asked about", () => {
  it("travel from the test case's vars to the provider, one city or several", () => {
    const question = {
      id: "ams-data-01",
      type: "ground" as const,
      question: "How many homes does the city own?",
      expect: {}
    }
    expect(citiesOf(testCaseFor(question, ["ams"]).vars)).toEqual(["ams"])
    expect(citiesOf(testCaseFor(question, ["sf", "ams"]).vars)).toEqual(["sf", "ams"])
  })

  it("are none for a test case that names none, so its question is refused", () => {
    expect(citiesOf({ id: "sf-rent-01" })).toEqual([])
    expect(citiesOf(undefined)).toEqual([])
  })
})

import { describe, expect, it } from "@effect/vitest"
import { DateTime, Result } from "effect"

import type { ComparisonFile } from "../src/Comparison.ts"
import { askedSets, folderStart, recoverAsked, toPostedComparison } from "../src/Comparison.ts"
import type { LoadedSet } from "../src/Questions.ts"
import type { ResultRow } from "../src/results.ts"
import { checkDefinitions, CHECKS } from "../src/suite.ts"

const OPEN = "open_cloud (deepseek/deepseek-v4-flash-0731)"
const FRONTIER = "frontier (claude-opus-5-5)"
const REQUEST = "6f1c3c9e-2b8a-4b55-9d84-0f6a8c1d2e3f"

const SF: LoadedSet = {
  sha256: "b".repeat(64),
  set: {
    city: "San Francisco",
    prefix: "sf",
    questions: [
      { id: "sf-rent-01", type: "rule", question: "Can my rent go up?", expect: {} },
      { id: "sf-decline-01", type: "decline", question: "Who wins?", expect: {} }
    ]
  }
}

const row = (label: string, id: string, overrides: Partial<ResultRow> = {}): ResultRow => ({
  success: true,
  failureReason: 0,
  testCase: { vars: { id } },
  provider: { label, id: "backend" },
  response: { metadata: { answer: { requestId: REQUEST, model: { configuration: label.split(" ")[0] ?? label } } } },
  gradingResult: {
    componentResults: [
      { pass: true, reason: "ok", assertion: { metric: "completed" } },
      { pass: true, reason: "ok", assertion: { metric: "citesFigures" } }
    ]
  },
  ...overrides
})

const FILE: ComparisonFile = {
  comparisonId: "5b0e6a1c-3f1d-4c3e-9a77-2d8f0c1b6e01",
  startedAt: DateTime.makeUnsafe("2026-11-27T16:48:08.000Z"),
  commit: "abc123",
  repeat: 1,
  sets: askedSets([SF], new Set(["sf-rent-01"])),
  configurations: [
    { configuration: "open_cloud", label: OPEN },
    { configuration: "frontier", label: FRONTIER }
  ]
}

describe("checkDefinitions", () => {
  it("labels and describes every check", () => {
    expect(checkDefinitions().map((check) => check.name)).toEqual([...CHECKS])
    expect(checkDefinitions().every((check) => check.label !== "" && check.description !== "")).toBe(true)
  })
})

describe("askedSets", () => {
  it("keeps only the questions asked, and only the sets they are from", () => {
    expect(askedSets([SF], new Set(["sf-decline-01"]))).toEqual([
      {
        prefix: "sf",
        city: "San Francisco",
        sha256: "b".repeat(64),
        questions: [{ id: "sf-decline-01", type: "decline", question: "Who wins?" }]
      }
    ])
    expect(askedSets([SF], new Set(["ams-data-01"]))).toEqual([])
  })
})

describe("toPostedComparison", () => {
  it("maps a pass, a failure and an error, with each provider's configuration", () => {
    const failed = row(FRONTIER, "sf-rent-01", {
      success: false,
      failureReason: 1,
      error: "Missing: 1.6%",
      gradingResult: {
        componentResults: [
          { pass: true, reason: "ok", assertion: { metric: "completed" } },
          { pass: false, reason: "Missing: 1.6%", assertion: { metric: "expectedFacts" } }
        ]
      }
    })
    const errored = row(OPEN, "sf-decline-01", {
      success: false,
      failureReason: 2,
      error: "Unavailable: sf-data",
      response: { metadata: { answer: { requestId: null, model: null } } }
    })
    const posted = toPostedComparison(FILE, checkDefinitions(), [row(OPEN, "sf-rent-01"), failed, errored])
    if (Result.isFailure(posted)) throw new Error(posted.failure.join(", "))
    expect(posted.success.answers).toEqual([
      {
        configuration: "open_cloud",
        questionId: "sf-rent-01",
        requestId: REQUEST,
        outcome: "passed",
        error: null,
        checks: [
          { check: "completed", pass: true, reason: null },
          { check: "citesFigures", pass: true, reason: null }
        ]
      },
      {
        configuration: "frontier",
        questionId: "sf-rent-01",
        requestId: REQUEST,
        outcome: "failed",
        error: null,
        checks: [
          { check: "completed", pass: true, reason: null },
          { check: "expectedFacts", pass: false, reason: "Missing: 1.6%" }
        ]
      },
      {
        configuration: "open_cloud",
        questionId: "sf-decline-01",
        requestId: null,
        outcome: "error",
        error: "Unavailable: sf-data",
        checks: []
      }
    ])
    expect(posted.success.checks).toHaveLength(CHECKS.length)
  })

  it("merges assertions reported under one metric into one check, failing if any failed", () => {
    const twoDocuments = row(OPEN, "sf-rent-01", {
      success: false,
      failureReason: 1,
      gradingResult: {
        componentResults: [
          { pass: true, reason: "ok", assertion: { metric: "citedExpectedDocuments" } },
          { pass: false, reason: "Expected rent_ordinance", assertion: { metric: "citedExpectedDocuments" } }
        ]
      }
    })
    const posted = toPostedComparison(FILE, checkDefinitions(), [twoDocuments])
    expect(Result.isSuccess(posted) ? posted.success.answers[0]?.checks : []).toEqual([
      { check: "citedExpectedDocuments", pass: false, reason: "Expected rent_ordinance" }
    ])
  })

  it("lists a provider label the file does not name, rather than guessing", () => {
    const posted = toPostedComparison(FILE, checkDefinitions(), [row("local (gpt-oss:20b)", "sf-rent-01")])
    expect(Result.isFailure(posted) ? posted.failure : []).toEqual(["local (gpt-oss:20b)"])
  })
})

describe("recoverAsked", () => {
  it("recovers the questions, configurations and repeat count from a run's results", () => {
    const recovered = recoverAsked(
      [SF],
      [row(OPEN, "sf-rent-01"), row(OPEN, "sf-rent-01"), row(FRONTIER, "sf-rent-01")]
    )
    if (Result.isFailure(recovered)) throw new Error(recovered.failure.join(", "))
    expect(recovered.success.repeat).toBe(2)
    expect(recovered.success.configurations).toEqual([
      { configuration: "open_cloud", label: OPEN },
      { configuration: "frontier", label: FRONTIER }
    ])
    expect(recovered.success.sets.flatMap((set) => set.questions.map((question) => question.id))).toEqual([
      "sf-rent-01"
    ])
  })

  it("lists a question no file declares now, and a provider no answer names", () => {
    const silent = row(FRONTIER, "sf-rent-01", { response: { metadata: { answer: null } } })
    const recovered = recoverAsked([SF], [row(OPEN, "sf-gone-09"), silent])
    expect(Result.isFailure(recovered) ? recovered.failure : []).toEqual([
      "Question sf-gone-09 is in no question file now",
      `No answer from ${FRONTIER} says which configuration it is`
    ])
  })
})

describe("folderStart", () => {
  it("reads the start from a run folder's name", () => {
    expect(folderStart("2026-11-27T16-48-08_open_cloud+frontier")).toBe("2026-11-27T16:48:08.000Z")
    expect(folderStart("latest")).toBeUndefined()
  })
})

import { describe, expect, it } from "@effect/vitest"

import {
  comparisonProblems,
  numberAttempts,
  requestProblems,
  unrecordedRequests
} from "../src/evaluation/Comparison.ts"
import { answer, comparison, FRONTIER_REQUEST, FRONTIER_RUN, OPEN_REQUEST, OPEN_RUN } from "./support/Comparisons.ts"

describe("numberAttempts", () => {
  it("numbers each configuration's answers to a question in posted order", () => {
    const answers = [
      answer("open_cloud"),
      answer("frontier"),
      answer("open_cloud"),
      answer("open_cloud", { questionId: "sf-test-02" })
    ]
    expect(numberAttempts(answers).map(({ attempt }) => attempt)).toEqual([1, 1, 2, 1])
  })
})

describe("comparisonProblems", () => {
  it("finds a consistent comparison has none", () => {
    expect(comparisonProblems(comparison([answer("open_cloud"), answer("frontier")]))).toEqual([])
  })

  it("finds an answer to an undeclared question or check, or a check run twice", () => {
    const problems = comparisonProblems(
      comparison([
        answer("open_cloud", { questionId: "sf-test-99" }),
        answer("frontier", {
          checks: [
            { check: "mentions", pass: true, reason: null },
            { check: "completed", pass: true, reason: null },
            { check: "completed", pass: true, reason: null }
          ]
        })
      ])
    )
    expect(problems).toEqual([
      "open_cloud's answer to sf-test-99 is to a question the comparison does not declare",
      "frontier's answer to sf-test-01 ran check mentions, which the comparison does not declare",
      "frontier's answer to sf-test-01 ran check completed more than once"
    ])
  })

  it("finds more attempts than the repeat count", () => {
    expect(comparisonProblems(comparison([answer("open_cloud"), answer("open_cloud")]))).toEqual([
      "open_cloud's answer to sf-test-01 is attempt 2, beyond the repeat count of 1"
    ])
    expect(comparisonProblems(comparison([answer("open_cloud"), answer("open_cloud")], { repeat: 2 }))).toEqual([])
  })

  it("finds a pass with a failed check, an error without its error, and a request answering twice", () => {
    const problems = comparisonProblems(
      comparison(
        [
          answer("open_cloud", {
            checks: [{ check: "completed", pass: false, reason: "cut off" }],
            requestId: OPEN_REQUEST
          }),
          answer("open_cloud", { outcome: "error", checks: [], requestId: OPEN_REQUEST })
        ],
        { repeat: 2 }
      )
    )
    expect(problems).toEqual([
      "open_cloud's answer to sf-test-01 passed, but failed a check",
      "open_cloud's answer to sf-test-01 is an error without its error",
      `Request ${OPEN_REQUEST} answers more than once`
    ])
  })
})

describe("requestProblems", () => {
  const recorded = [
    { requestId: OPEN_REQUEST, modelConfig: "open_cloud", evaluationRunId: OPEN_RUN },
    { requestId: FRONTIER_REQUEST, modelConfig: "frontier", evaluationRunId: FRONTIER_RUN }
  ]

  it("finds requests the backend recorded for each configuration's run have none", () => {
    const answers = [
      answer("open_cloud", { requestId: OPEN_REQUEST }),
      answer("frontier", { requestId: FRONTIER_REQUEST }),
      answer("frontier", { requestId: null, outcome: "error", error: "The stream ended without Complete" })
    ]
    expect(requestProblems(answers, recorded)).toEqual([])
  })

  it("finds another configuration's request or one outside a run, but not an unrecorded one", () => {
    const unknown = "3b4c5d6e-7f80-4a9b-8c1d-2e3f4a5b6c7d"
    const user = "4c5d6e7f-8091-4bac-9d2e-3f4a5b6c7d8e"
    const answers = [
      answer("open_cloud", { requestId: unknown }),
      answer("open_cloud", { requestId: FRONTIER_REQUEST }),
      answer("frontier", { requestId: user })
    ]
    const withUser = [...recorded, { requestId: user, modelConfig: "frontier", evaluationRunId: null }]
    expect(requestProblems(answers, withUser)).toEqual([
      `Request ${FRONTIER_REQUEST} was answered by frontier, not open_cloud`,
      `Request ${user} was not part of an evaluation run`
    ])
  })

  it("finds a configuration spanning runs, and two configurations sharing one", () => {
    const other = "5d6e7f80-91a2-4bcd-8e3f-4a5b6c7d8e9f"
    const spanning = [...recorded, { requestId: other, modelConfig: "open_cloud", evaluationRunId: FRONTIER_RUN }]
    const answers = [
      answer("open_cloud", { requestId: OPEN_REQUEST }),
      answer("open_cloud", { requestId: other }),
      answer("frontier", { requestId: FRONTIER_REQUEST })
    ]
    expect(requestProblems(answers, spanning)).toEqual([
      "open_cloud's requests span 2 evaluation runs",
      `open_cloud and frontier share evaluation run ${FRONTIER_RUN}`
    ])
  })
})

describe("unrecordedRequests", () => {
  it("lists the answers' requests the backend has no record of, skipping answers without one", () => {
    const unknown = "3b4c5d6e-7f80-4a9b-8c1d-2e3f4a5b6c7d"
    const answers = [
      answer("open_cloud", { requestId: OPEN_REQUEST }),
      answer("frontier", { requestId: unknown }),
      answer("frontier", { requestId: null, outcome: "error", error: "The stream ended without Complete" })
    ]
    const recorded = [{ requestId: OPEN_REQUEST, modelConfig: "open_cloud", evaluationRunId: OPEN_RUN }]
    expect(unrecordedRequests(answers, recorded)).toEqual([unknown])
  })
})

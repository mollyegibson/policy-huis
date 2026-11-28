import { describe, expect, it } from "@effect/vitest"

import {
  compareAccuracy,
  conditionRows,
  divideRange,
  failureWording,
  relativeChange,
  verdictOf,
  wilson
} from "../src/evaluation/Figures.ts"

describe("relativeChange", () => {
  it("is the candidate as a fraction of the baseline, its range from the two ranges' opposite ends", () => {
    const change = relativeChange({ wh: 0.28, lowWh: 0.28, highWh: 0.28 }, { wh: 0.66, lowWh: 0.53, highWh: 0.8 })
    expect(change?.change).toBeCloseTo(0.28 / 0.66 - 1)
    expect(change?.low).toBeCloseTo(0.28 / 0.8 - 1)
    expect(change?.high).toBeCloseTo(0.28 / 0.53 - 1)
  })

  it("is null against a baseline of zero", () => {
    expect(relativeChange({ wh: 1, lowWh: 1, highWh: 1 }, { wh: 0, lowWh: 0, highWh: 0 })).toBeNull()
  })
})

describe("divideRange", () => {
  it("divides each end, and is null over nothing", () => {
    expect(divideRange({ wh: 10, lowWh: 8, highWh: 12 }, 4)).toEqual({ wh: 2.5, lowWh: 2, highWh: 3 })
    expect(divideRange({ wh: 10, lowWh: 8, highWh: 12 }, 0)).toBeNull()
  })
})

describe("wilson", () => {
  it("matches the published interval for 81 of 263 (Newcombe 1998, table I)", () => {
    const interval = wilson(81, 263)
    expect(interval.low).toBeCloseTo(0.2553, 3)
    expect(interval.high).toBeCloseTo(0.3662, 3)
  })
})

describe("compareAccuracy", () => {
  it("calls 70 of 77 against 71 of 77 tied", () => {
    expect(compareAccuracy({ passed: 70, answers: 77 }, { passed: 71, answers: 77 })).toBe("tied")
  })

  it("names the run ahead when the interval excludes no difference, and is null without answers", () => {
    expect(compareAccuracy({ passed: 75, answers: 77 }, { passed: 50, answers: 77 })).toBe("candidate-ahead")
    expect(compareAccuracy({ passed: 50, answers: 77 }, { passed: 75, answers: 77 })).toBe("baseline-ahead")
    expect(compareAccuracy({ passed: 0, answers: 0 }, { passed: 1, answers: 1 })).toBeNull()
  })
})

describe("verdictOf", () => {
  it("is passed, failed, error, or mixed over a question's attempts", () => {
    expect([verdictOf(1, 1, 0), verdictOf(1, 0, 0), verdictOf(1, 0, 1), verdictOf(3, 1, 1)]).toEqual([
      "passed",
      "failed",
      "error",
      "mixed"
    ])
  })
})

describe("conditionRows", () => {
  it("flattens nested settings and marks the rows whose values differ", () => {
    const rows = conditionRows([
      { modelId: "a", promptVersions: ["v3"], modelSettings: [{ reasoning: { effort: "none" } }] },
      { modelId: "b", promptVersions: ["v3"], modelSettings: [{ effort: "low" }] }
    ])
    expect(rows.map((row) => [row.name, row.values, row.differs])).toEqual([
      ["Model", ["a", "b"], true],
      ["Prompt version", ["v3", "v3"], false],
      ["effort", [null, "low"], true],
      ["reasoning.effort", ["none", null], true]
    ])
  })
})

describe("failureWording", () => {
  it("is the check's failure wording, or says plainly that it did not pass when it has none", () => {
    expect(failureWording({ label: "Gave the right facts", failedLabel: "Missed a fact it needed" })).toBe(
      "Missed a fact it needed"
    )
    expect(failureWording({ label: "Gave the right facts", failedLabel: null })).toBe(
      "Did not pass: Gave the right facts"
    )
  })
})

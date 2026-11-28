import { describe, expect, it } from "@effect/vitest"

import {
  passRate,
  formatWh,
  conditionRows,
  configurationColor,
  orderQuestions,
  percent,
  verdictOf,
  warningsFor
} from "./comparison.ts"
import { comparisonFixture, run } from "./fixtures.ts"

describe("orderQuestions", () => {
  it("puts the questions where the models differ first, then the rest by ID", () => {
    expect(orderQuestions(comparisonFixture().questions).map((question) => question.questionId)).toEqual([
      "sf-rent-01",
      "sf-rent-02"
    ])
  })

  it("reads each configuration's verdict over its attempts", () => {
    expect(verdictOf({ configuration: "x", asked: 3, passed: 3, errors: 0, failedChecks: [] })).toBe("passed")
    expect(verdictOf({ configuration: "x", asked: 3, passed: 2, errors: 0, failedChecks: ["mentions"] })).toBe("mixed")
    expect(verdictOf({ configuration: "x", asked: 1, passed: 0, errors: 1, failedChecks: [] })).toBe("error")
    expect(verdictOf({ configuration: "x", asked: 1, passed: 0, errors: 0, failedChecks: ["mentions"] })).toBe("failed")
  })
})

describe("conditionRows", () => {
  it("lists each run's model, prompt and settings, marking those that differ", () => {
    const rows = conditionRows(comparisonFixture().runs)
    expect(rows.map(({ name, values, differs }) => [name, values, differs])).toEqual([
      ["Model", ["deepseek/deepseek-v4-flash-0731", "claude-opus-5-5"], true],
      ["Prompt version", ["v3", "v3"], false],
      ["effort", [null, "low"], true],
      ["reasoning.effort", ["none", null], true],
      ["requireFirstLookup", ["true", null], true]
    ])
  })
})

describe("warningsFor", () => {
  it("says which runs are not estimated", () => {
    const comparison = comparisonFixture([run("open_cloud", 1, 2), run("frontier", 2, 2, { energy: null })])
    expect(warningsFor(comparison).map((warning) => warning.text)).toEqual([
      "Energy is not estimated for the frontier model in the cloud."
    ])
  })

  it("warns of prompts that differ and of errors", () => {
    const comparison = comparisonFixture([
      run("open_cloud", 1, 2, { errors: 1, promptVersions: ["v2"] }),
      run("frontier", 2, 2)
    ])
    expect(warningsFor(comparison).map((warning) => warning.text)).toEqual([
      "The answers were written with different prompt versions (v2, v3), so the models were not asked in quite the same way.",
      "1 of the larger open model in the cloud's answers ended in an error and count as not passed."
    ])
  })
})

describe("configurationColor", () => {
  it("keeps each configuration's colour wherever it appears in a list", () => {
    expect(configurationColor("frontier", 0)).toBe(configurationColor("frontier", 1))
    expect(configurationColor("open_cloud", 1)).not.toBe(configurationColor("frontier", 1))
  })
})

describe("percent", () => {
  it("rounds to a whole percentage", () => {
    expect(percent(71 / 77)).toBe("92%")
  })
})

describe("formatWh", () => {
  it("shows two decimals below 10 Wh, one above, and significant figures below 0.01", () => {
    expect([formatWh(0.3), formatWh(44.37), formatWh(0.00412)]).toEqual(["0.30 Wh", "44.4 Wh", "0.00412 Wh"])
  })
})

describe("passRate", () => {
  it("is the share of answers that passed every check, and null with no answers", () => {
    expect(passRate(run("open_cloud", 71, 77))).toBeCloseTo(0.922)
    expect(passRate(run("open_cloud", 0, 0))).toBeNull()
  })
})

import { describe, expect, it } from "@effect/vitest"

import {
  binLabel,
  compactCount,
  configurationColor,
  energyParts,
  formatWh,
  fullCount,
  modelName,
  percent,
  ratio,
  signedCount,
  signedPercent
} from "./comparison.ts"

describe("signedPercent and signedCount", () => {
  it("sign a change with a true minus sign, and leave no change unsigned", () => {
    expect([signedPercent(-0.594), signedPercent(0.12), signedPercent(0.001)]).toEqual(["−59%", "+12%", "0%"])
    expect([signedCount(1), signedCount(-2), signedCount(0)]).toEqual(["+1", "−2", "0"])
  })
})

describe("formatWh and energyParts", () => {
  it("show two decimals below 10 Wh, one above, and significant figures below 0.01", () => {
    expect([formatWh(0.3), formatWh(44.37), formatWh(0.00412)]).toEqual(["0.30 Wh", "44.4 Wh", "0.00412 Wh"])
  })

  it("move to kWh and MWh as the energy grows, unsigned", () => {
    expect([energyParts(360), energyParts(3600), energyParts(-3_600_000)]).toEqual([
      { value: "360.0", unit: "Wh" },
      { value: "3.6", unit: "kWh" },
      { value: "3.6", unit: "MWh" }
    ])
  })
})

describe("counts and ratios", () => {
  it("are written for a reader", () => {
    expect([compactCount(10_000), compactCount(1_000_000), fullCount(189.4), ratio(2.43), percent(71 / 77)]).toEqual([
      "10K",
      "1M",
      "189",
      "2.4×",
      "92%"
    ])
  })
})

describe("binLabel", () => {
  it("uses as many decimals as the bin's width needs", () => {
    expect([binLabel(0.2, 0.4), binLabel(0.25, 0.5), binLabel(5, 10)]).toEqual(["0.2–0.4", "0.25–0.50", "5–10"])
  })
})

describe("configurationColor and modelName", () => {
  it("keep each configuration's colour wherever it appears, and drop the provider from a model ID", () => {
    expect(configurationColor("frontier", 0)).toBe(configurationColor("frontier", 1))
    expect(configurationColor("open_cloud", 1)).not.toBe(configurationColor("frontier", 1))
    expect(modelName("deepseek/deepseek-v4-flash-0731")).toBe("deepseek-v4-flash-0731")
  })
})

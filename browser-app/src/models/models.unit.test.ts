import { describe, expect, it } from "@effect/vitest"

import type { OfferedModels } from "@policyhuis/protocol/QuestionsApi"

import { chosenModel, modelLabel } from "./models.ts"

const offered: OfferedModels = {
  default: "local",
  models: [
    { configuration: "local", label: "Open model on this computer", modelId: "gpt-oss:20b", maxConcurrentQuestions: 1 },
    {
      configuration: "frontier",
      label: "Frontier model in the cloud",
      modelId: "claude-opus-5-5",
      maxConcurrentQuestions: 4
    }
  ]
}

describe("chosenModel", () => {
  it("keeps a stored choice the backend offers", () => {
    expect(chosenModel(offered, "frontier")).toBe("frontier")
  })

  it("falls back to the default with no stored choice, or one no longer offered", () => {
    expect(chosenModel(offered, null)).toBe("local")
    expect(chosenModel(offered, "retired")).toBe("local")
  })
})

describe("modelLabel", () => {
  it("names the configuration's label", () => {
    expect(modelLabel(offered, "frontier")).toBe("Frontier model in the cloud")
  })

  it("names the configuration's key when the list is not loaded or does not offer it", () => {
    expect(modelLabel(null, "local")).toBe("local")
    expect(modelLabel(offered, "open_cloud")).toBe("open_cloud")
  })
})

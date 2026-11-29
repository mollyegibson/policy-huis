import { describe, expect, it } from "@effect/vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { OfferedModels } from "@policyhuis/protocol/QuestionsApi"

import { ModelChoice } from "./ModelChoice.tsx"

const model = (configuration: string, label: string) => ({
  configuration,
  label,
  modelId: `${configuration}-model`,
  maxConcurrentQuestions: 1
})

const render = (offered: OfferedModels) =>
  renderToStaticMarkup(
    <ModelChoice offered={offered} model="open_cloud" unavailable={false} disabled={false} onChoose={() => undefined} />
  )

describe("ModelChoice", () => {
  it("shows a button for each offered model", () => {
    const html = render({
      default: "open_cloud",
      models: [model("open_cloud", "Open Model"), model("frontier", "Frontier Model")]
    })
    expect(html).toContain("Open Model")
    expect(html).toContain("Frontier Model")
  })

  it("shows nothing when only one model is offered", () => {
    expect(render({ default: "open_cloud", models: [model("open_cloud", "Open Model")] })).toBe("")
  })
})

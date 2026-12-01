import { describe, expect, it } from "@effect/vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { AnswerFooter } from "./AnswerFooter.tsx"

const ENERGY = { wh: 0.214, cleerRelease: "TEST-RELEASE", cleerModel: "test-cleer-model", caiecVersion: "TEST-METHOD" }
const MODEL = { configuration: "open_cloud", modelId: "deepseek/deepseek-v4-flash-0731" }

const render = (props: { readonly energy: typeof ENERGY | null; readonly evaluationMeanWh: number | null }) =>
  renderToStaticMarkup(<AnswerFooter model={MODEL} label="Open Model" cities="San Francisco" {...props} defaultOpen />)

describe("AnswerFooter", () => {
  it("shows the estimate and the model, with the mean, the model ID, the dashboard link and the attribution", () => {
    const html = render({ energy: ENERGY, evaluationMeanWh: 0.19 })
    expect(html).toContain("≈ 0.21 Wh · est.")
    expect(html).toContain("Open Model")
    expect(html).toContain("Average eval answer")
    expect(html).toContain("0.19 Wh")
    expect(html).toContain("deepseek-v4-flash-0731")
    expect(html).toContain('href="/dashboard"')
    expect(html).toContain("Estimated with TEST-RELEASE (test-cleer-model) and TEST-METHOD, Sustainable AI Group")
  })

  it("leaves out the mean when the latest evaluation has none for the configuration", () => {
    const html = render({ energy: ENERGY, evaluationMeanWh: null })
    expect(html).toContain("≈ 0.21 Wh · est.")
    expect(html).not.toContain("Average eval answer")
  })

  it("shows only the model when the answer has no estimate", () => {
    const html = render({ energy: null, evaluationMeanWh: 0.19 })
    expect(html).toContain("Open Model")
    expect(html).not.toContain("Wh")
    expect(html).not.toContain("Sustainable AI Group")
  })
})

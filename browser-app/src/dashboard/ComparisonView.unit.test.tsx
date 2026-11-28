import { describe, expect, it } from "@effect/vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { ComparisonView } from "./ComparisonView.tsx"
import { DashboardBody } from "./DashboardBody.tsx"
import { comparisonFixture, run } from "./fixtures.ts"

const noRetry = () => undefined

describe("ComparisonView", () => {
  it("shows each model's passes in words, each check by its label, and the questions that differ first", () => {
    const html = renderToStaticMarkup(<ComparisonView comparison={comparisonFixture()} />)
    expect(html).toContain("1 of 2")
    expect(html).toContain("Passed every check")
    expect(html).toContain("Backs its figures with a source")
    expect(html.indexOf("Can my landlord raise my rent by 10%?")).toBeLessThan(
      html.indexOf("How often can my rent go up?")
    )
    expect(html).toContain("0.30 Wh")
    expect(html).toContain("Energy factors: TEST-01 (")
  })

  it("renders a comparison of a single model", () => {
    const html = renderToStaticMarkup(<ComparisonView comparison={comparisonFixture([run("open_cloud", 2, 2)])} />)
    expect(html).toContain("2 of 2")
  })

  it("says a model is not estimated, and leaves out its energy", () => {
    const html = renderToStaticMarkup(
      <ComparisonView
        comparison={comparisonFixture([run("open_cloud", 1, 2, { energy: null }), run("frontier", 2, 2)])}
      />
    )
    expect(html).toContain("Energy is not estimated for the larger open model in the cloud.")
  })
})

describe("DashboardBody", () => {
  it("says when nothing has been posted, and offers a retry when loading failed", () => {
    expect(renderToStaticMarkup(<DashboardBody state={{ status: "empty" }} retry={noRetry} />)).toContain(
      "No evaluation has been posted yet."
    )
    expect(renderToStaticMarkup(<DashboardBody state={{ status: "failed" }} retry={noRetry} />)).toContain("Try again")
  })
})

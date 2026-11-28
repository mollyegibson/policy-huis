import { describe, expect, it } from "@effect/vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { AnswerColumns } from "./AnswerColumns.tsx"
import { ComparisonView } from "./ComparisonView.tsx"
import { DashboardBody } from "./DashboardBody.tsx"
import { comparisonFixture, questionDetailFixture, run } from "./fixtures.ts"

const noRetry = () => undefined

describe("ComparisonView", () => {
  it("leads with the energy change, accuracy and the monthly saving, then both runs side by side", () => {
    const html = renderToStaticMarkup(<ComparisonView comparison={comparisonFixture()} />)
    expect(html).toContain("−59%")
    expect(html).toContain("range −48% to −65%")
    expect(html).toContain("Statistically tied")
    expect(html).toContain("3.6")
    expect(html).toContain("≈ 189 phone charges · at 10,000 answers/mo")
    expect(html).toContain("Open · deepseek-v4-flash-0731")
    expect(html).toContain("0.66 Wh (0.53–0.79)")
    expect(html).toContain("2.4×")
    expect(html).toContain("1 of 2 differ")
    expect(html).toContain("Energy estimated with TEST-01 and TEST-METHOD")
  })

  it("shows a comparison without the baseline, with no headline", () => {
    const html = renderToStaticMarkup(
      <ComparisonView comparison={comparisonFixture([run("open_cloud", 2, 2)], { versus: null })} />
    )
    expect(html).not.toContain("Energy per correct answer")
    expect(html).toContain("2 / 2")
  })

  it("shows the backend's warnings", () => {
    const html = renderToStaticMarkup(
      <ComparisonView
        comparison={comparisonFixture(undefined, {
          warnings: [{ severity: "info", text: "Energy is not estimated for the frontier model." }]
        })}
      />
    )
    expect(html).toContain("Energy is not estimated for the frontier model.")
  })
})

describe("AnswerColumns", () => {
  it("shows each model's answer with its checks worded for their outcome, and a failed check's reason", () => {
    const html = renderToStaticMarkup(
      <AnswerColumns detail={questionDetailFixture()} runs={comparisonFixture().runs} />
    )
    expect(html).toContain("Only by the allowable increase.")
    expect(html).toContain("Missed a fact it needed")
    expect(html).toContain("Missing: 1.6%")
    expect(html).toContain("Gave the right facts")
    expect(html).toContain("Frontier · claude-opus-5-5")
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

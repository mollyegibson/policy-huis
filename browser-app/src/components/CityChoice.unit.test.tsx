import { describe, expect, it } from "@effect/vitest"
import { renderToStaticMarkup } from "react-dom/server"

import type { OfferedCities, OfferedCity } from "@policyhuis/protocol/QuestionsApi"

import { CityChoice } from "./CityChoice.tsx"

const SF: OfferedCity = {
  key: "sf",
  label: "San Francisco",
  servers: [{ name: "sf-data", label: "SF Data" }],
  missing: []
}
const AMS: OfferedCity = {
  key: "ams",
  label: "Amsterdam",
  servers: [{ name: "ams-data", label: "Amsterdam Data" }],
  missing: ["Amsterdam Documents"]
}

const render = (offered: OfferedCities, cities: ReadonlyArray<string>, unavailable = false) =>
  renderToStaticMarkup(
    <CityChoice
      offered={offered}
      cities={cities}
      unavailable={unavailable}
      disabled={false}
      onToggle={() => undefined}
    />
  )

describe("CityChoice", () => {
  it("shows a button for each offered city, each chosen one pressed", () => {
    const html = render({ default: ["sf"], cities: [SF, AMS] }, ["sf", "ams"])
    expect(html).toContain("San Francisco")
    expect(html).toContain("Amsterdam")
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2)
  })

  it("says what a chosen city's answers cannot use, and nothing for a city not chosen", () => {
    const offered = { default: ["sf"], cities: [SF, AMS] }
    expect(render(offered, ["ams"])).toContain("Amsterdam Documents isn&#x27;t available yet")
    expect(render(offered, ["sf"])).not.toContain("available yet")
  })

  it("shows no buttons when only one city is offered", () => {
    expect(render({ default: ["sf"], cities: [SF] }, ["sf"])).not.toContain("<button")
  })

  it("says questions cannot be asked when the list could not be loaded", () => {
    expect(render({ default: ["sf"], cities: [SF] }, ["sf"], true)).toContain("questions cannot be asked")
  })
})

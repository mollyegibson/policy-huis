import { describe, expect, it } from "@effect/vitest"

import type { OfferedCities } from "@policyhuis/protocol/QuestionsApi"

import { chosenCities, citiesLabel, missingNotes, toggleCity } from "./cities.ts"

const offered: OfferedCities = {
  default: ["sf"],
  cities: [
    {
      key: "sf",
      label: "San Francisco",
      servers: [
        { name: "sf-data", label: "SF Data" },
        { name: "sf-docs", label: "SF Documents" }
      ],
      missing: []
    },
    {
      key: "ams",
      label: "Amsterdam",
      servers: [{ name: "ams-data", label: "Amsterdam Data" }],
      missing: ["Amsterdam Documents"]
    }
  ]
}

describe("chosenCities", () => {
  it("is the default when nothing is stored", () => {
    expect(chosenCities(offered, null)).toEqual(["sf"])
  })

  it("is the stored choice, in the backend's order, without cities no longer offered", () => {
    expect(chosenCities(offered, ["ams", "nyc", "sf"])).toEqual(["sf", "ams"])
  })

  it("falls back to the default when no stored city is offered", () => {
    expect(chosenCities(offered, ["nyc"])).toEqual(["sf"])
    expect(chosenCities(offered, [])).toEqual(["sf"])
  })
})

describe("toggleCity", () => {
  it("turns a city on, keeping the backend's order, and off", () => {
    expect(toggleCity(offered, ["ams"], "sf")).toEqual(["sf", "ams"])
    expect(toggleCity(offered, ["sf", "ams"], "sf")).toEqual(["ams"])
  })

  it("leaves the only chosen city chosen", () => {
    expect(toggleCity(offered, ["sf"], "sf")).toEqual(["sf"])
  })
})

describe("citiesLabel", () => {
  it("names the cities in words, a city not offered by its key", () => {
    expect(citiesLabel(offered, ["sf"])).toBe("San Francisco")
    expect(citiesLabel(offered, ["sf", "ams"])).toBe("San Francisco and Amsterdam")
    expect(citiesLabel(null, ["sf", "ams", "nyc"])).toBe("sf, ams and nyc")
  })
})

describe("missingNotes", () => {
  it("says which servers a chosen city is missing, and nothing for a city not chosen", () => {
    expect(missingNotes(offered, ["sf", "ams"])).toEqual([
      "Amsterdam Documents isn't available yet, so answers about Amsterdam can't use it."
    ])
    expect(missingNotes(offered, ["sf"])).toEqual([])
  })
})

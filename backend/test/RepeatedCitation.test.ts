import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"

import { Citation } from "@policyhuis/protocol/Citation"

import { compareRepeat } from "../src/agent/RepeatedCitation.ts"
import { echoCitation } from "./support/TestMcpServer.ts"

const quoted = (quote: string | null): Citation =>
  Schema.decodeUnknownSync(Citation)({ ...echoCitation("hello"), quote })

describe("compareRepeat", () => {
  it("finds an identical citation the same", () => {
    expect(compareRepeat(quoted("Rent may rise."), quoted("Rent may rise."))).toBe("same")
  })

  it("finds a quote that contains the earlier one fuller, and the reverse shorter", () => {
    const outline = quoted("A landlord may increase the rent:")
    const provision = quoted("A landlord may increase the rent: (1) once a year; (2) by the allowable increase.")
    expect(compareRepeat(outline, provision)).toBe("fuller")
    expect(compareRepeat(provision, outline)).toBe("shorter")
    expect(compareRepeat(quoted(null), outline)).toBe("fuller")
  })

  it("finds a different quote, or any other field changed, conflicting", () => {
    expect(compareRepeat(quoted("Rent may rise."), quoted("Rent may not rise."))).toBe("conflicting")
    expect(compareRepeat(quoted("Rent may rise."), { ...quoted("Rent may rise. Twice."), title: "Other" })).toBe(
      "conflicting"
    )
  })
})

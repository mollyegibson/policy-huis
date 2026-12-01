import { useAtomValue } from "@effect/atom-react"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useState } from "react"

import { chosenCities, toggleCity } from "./cities.ts"
import { citiesAtom } from "./citiesAtom.ts"

const STORAGE_KEY = "policyhuis.cities"

const decodeStored = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)))

/** The stored choice, or null when there is none, it cannot be read, or the browser blocks storage. */
const readStored = (): ReadonlyArray<string> | null => {
  try {
    return Option.getOrNull(decodeStored(window.localStorage.getItem(STORAGE_KEY)))
  } catch {
    return null
  }
}

/**
 * The offered cities and the viewer's choice among them, remembered in this browser. Until the list arrives, or when
 * it cannot be fetched, `cities` is null and no question can be asked, since every question names its cities.
 */
export const useCityChoice = () => {
  const result = useAtomValue(citiesAtom)
  const [stored, setStored] = useState(readStored)
  const offered = Option.getOrNull(AsyncResult.value(result))
  const cities = offered === null ? null : chosenCities(offered, stored)
  const toggle = useCallback(
    (key: string) => {
      if (offered === null || cities === null) return
      const next = toggleCity(offered, cities, key)
      setStored(next)
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Storage is blocked, so the choice lasts until the page reloads.
      }
    },
    [offered, cities]
  )
  return { offered, cities, toggle, unavailable: AsyncResult.isFailure(result) }
}

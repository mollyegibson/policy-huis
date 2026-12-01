import type { OfferedCities } from "@policyhuis/protocol/QuestionsApi"

/** `keys` in the backend's order, without any it does not offer. */
const inOfferedOrder = (offered: OfferedCities, keys: ReadonlyArray<string>): ReadonlyArray<string> =>
  offered.cities.map((city) => city.key).filter((key) => keys.includes(key))

/**
 * The cities to ask about: the viewer's stored choice, without any city no longer offered, or the default when none
 * of it is offered.
 */
export const chosenCities = (offered: OfferedCities, stored: ReadonlyArray<string> | null): ReadonlyArray<string> => {
  const kept = inOfferedOrder(offered, stored ?? [])
  return kept.length > 0 ? kept : inOfferedOrder(offered, offered.default)
}

/** `chosen` with `key` turned on or off; turning off the only chosen city leaves it chosen. */
export const toggleCity = (
  offered: OfferedCities,
  chosen: ReadonlyArray<string>,
  key: string
): ReadonlyArray<string> => {
  if (!chosen.includes(key)) return inOfferedOrder(offered, [...chosen, key])
  const rest = chosen.filter((city) => city !== key)
  return rest.length === 0 ? chosen : rest
}

/** `a`, `a and b`, `a, b and c`. */
const inWords = (words: ReadonlyArray<string>): string =>
  words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`

/** The cities' labels in words, such as "San Francisco and Amsterdam"; a city not offered goes by its key. */
export const citiesLabel = (offered: OfferedCities | null, keys: ReadonlyArray<string>): string =>
  inWords(keys.map((key) => offered?.cities.find((city) => city.key === key)?.label ?? key))

/** For each chosen city some of whose servers the deployment does not run, which ones its answers cannot use. */
export const missingNotes = (offered: OfferedCities, chosen: ReadonlyArray<string>): ReadonlyArray<string> =>
  offered.cities
    .filter((city) => chosen.includes(city.key) && city.missing.length > 0)
    .map((city) => {
      const one = city.missing.length === 1
      return `${inWords(city.missing)} ${one ? "isn't" : "aren't"} available yet, so answers about ${city.label} can't use ${one ? "it" : "them"}.`
    })

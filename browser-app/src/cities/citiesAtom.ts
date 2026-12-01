import { Effect } from "effect"

import { ApiClient } from "../api/ApiClient.ts"
import { apiRuntime } from "../api/runtime.ts"

/** The cities the backend offers, from `GET /api/v1/cities`, fetched once per page load. */
export const citiesAtom = apiRuntime.atom(
  Effect.gen(function* () {
    const client = yield* ApiClient
    return yield* client.cities.list()
  })
)

import { Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

import { PolicyHuisApi } from "@policyhuis/protocol/QuestionsApi"

import { EvaluationsLive } from "./EvaluationsHandler.ts"
import { CitiesLive, ModelsLive, QuestionsLive } from "./QuestionsHandler.ts"

/** The backend's whole API, `PolicyHuisApi`, with a handler for each group. */
export const ApiLive = HttpApiBuilder.layer(PolicyHuisApi).pipe(
  Layer.provide(Layer.mergeAll(QuestionsLive, ModelsLive, CitiesLive, EvaluationsLive))
)

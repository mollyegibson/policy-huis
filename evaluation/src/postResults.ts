import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Effect, Layer } from "effect"

import { BackendClient } from "./BackendProvider.ts"
import { BackendConfig, EvaluationEnv } from "./EvaluationConfig.ts"
import { EvaluationFailed } from "./EvaluationFailed.ts"
import { postFolder } from "./Posting.ts"
import { loadQuestionSets } from "./Questions.ts"

const QUESTIONS = fileURLToPath(new URL("../questions", import.meta.url))
const EVALUATION = fileURLToPath(new URL("..", import.meta.url))
const USAGE = "yarn workspace @policyhuis/evaluation post results/<run folder>"

const ConfigLive = BackendConfig.layer.pipe(Layer.provide(EvaluationEnv.layer), Layer.provide(NodeServices.layer))

/** Posts a finished run's folder to the backend; `post` resolves the folder from the evaluation's directory. */
const main = Effect.gen(function* () {
  const [folder, ...rest] = process.argv.slice(2)
  if (folder === undefined || rest.length > 0) return yield* new EvaluationFailed({ message: `Usage: ${USAGE}` })
  const sets = yield* loadQuestionSets(QUESTIONS)
  yield* postFolder(resolve(EVALUATION, folder), sets, EVALUATION)
})

main.pipe(
  Effect.provide(BackendClient.layer.pipe(Layer.provide(ConfigLive))),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
)

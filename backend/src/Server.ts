import { createServer } from "node:http"

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"

import { Agent } from "./agent/Agent.ts"
import { ApiLive } from "./api/ApiLive.ts"
import { AgentConfig } from "./config/AgentConfig.ts"
import { EnergyConfig } from "./config/EnergyConfig.ts"
import {
  AppDatabaseConfig,
  BackendEnv,
  DeploymentConfig,
  HttpConfig,
  ModelApiKeysConfig
} from "./config/BackendConfig.ts"
import { DashboardConfig, Environment } from "./config/Environment.ts"
import { ServerDirectory } from "./config/ServerDirectory.ts"
import { runMigrations } from "./db/Migrations.ts"
import { EnergyEstimator } from "./energy/EnergyEstimator.ts"
import { FactorStore } from "./energy/FactorStore.ts"
import { ComparisonStore } from "./evaluation/ComparisonStore.ts"
import { SystemPrompt } from "./loop/SystemPrompt.ts"
import { Models } from "./model/ModelLayer.ts"
import { McpConnections } from "./tools/McpConnections.ts"
import { TraceStore } from "./trace/TraceStore.ts"

/** Applies pending `app` migrations before anything writes a trace. */
const MigrationsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    yield* runMigrations((yield* AppDatabaseConfig).url)
  })
)

/** The YAML settings, `agent.yaml` and `servers.yaml` each combined with the environment's file. */
const Settings = Layer.unwrap(
  Effect.gen(function* () {
    const environment = yield* Environment
    return Layer.mergeAll(
      AgentConfig.layer(environment),
      EnergyConfig.layer(),
      ServerDirectory.layer(environment),
      DashboardConfig.layer(environment)
    )
  })
).pipe(Layer.provide(Environment.layer))

const Services = Layer.mergeAll(
  McpConnections.layer,
  TraceStore.layer.pipe(Layer.provide(MigrationsLive)),
  ComparisonStore.layer.pipe(Layer.provide(MigrationsLive), Layer.provide(FactorStore.layer)),
  EnergyEstimator.layer.pipe(Layer.provide(FactorStore.layer)),
  SystemPrompt.layer,
  Models.layer
)

/** Node's HTTP server on the configured port. */
const HttpServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const { port } = yield* HttpConfig
    return NodeHttpServer.layer(createServer, { port })
  })
)

/** Every environment variable the backend reads, from `.env` first, read once at startup. */
const ConfigLive = Layer.mergeAll(
  AppDatabaseConfig.layer,
  DeploymentConfig.layer,
  HttpConfig.layer,
  ModelApiKeysConfig.layer
).pipe(Layer.provide(BackendEnv.layer))

/** The backend's API over HTTP. */
export const ServerLive = HttpRouter.serve(ApiLive).pipe(
  Layer.provide(Agent.layer),
  Layer.provide(Services),
  Layer.provide(Settings),
  Layer.provide(Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer)),
  Layer.provide(HttpServerLive),
  Layer.provide(ConfigLive),
  Layer.provide(NodeServices.layer)
)

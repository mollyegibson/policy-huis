import { fileURLToPath } from "node:url"

import { Context, Effect, Layer, Schema } from "effect"

import { loadYaml } from "@policyhuis/node-config"

import { ModelOffer } from "./AgentConfig.ts"
import { DeploymentConfig } from "./BackendConfig.ts"
import type { DeploymentEnvironment } from "./BackendConfig.ts"
import { ServerName, ServerSettings } from "./ServerDirectory.ts"

/** `backend/config/<environment>.yaml`. */
export const environmentFile = (environment: DeploymentEnvironment): string =>
  fileURLToPath(new URL(`../../config/${environment}.yaml`, import.meta.url))

/**
 * `backend/config/development.yaml` or `production.yaml`: only what differs between environments, the configurations
 * offered and each server's URL and whether it is enabled. Nothing here repeats `agent.yaml` or `servers.yaml`.
 */
export const EnvironmentFile = Schema.Struct({
  model: ModelOffer,
  servers: Schema.Record(ServerName, ServerSettings)
})
export type EnvironmentFile = typeof EnvironmentFile.Type

/** An environment's file, with its name and where it was read from, so an error can name the file to fix. */
export interface LoadedEnvironment {
  readonly name: DeploymentEnvironment
  readonly path: string
  readonly file: EnvironmentFile
}

export const loadEnvironment = Effect.fn("Environment.load")(function* (
  name: DeploymentEnvironment,
  path: string = environmentFile(name)
) {
  const file = yield* loadYaml(EnvironmentFile)(path)
  return { name, path, file } satisfies LoadedEnvironment
})

/** The environment `NODE_ENV` names, read from its file once at startup. */
export class Environment extends Context.Service<Environment, LoadedEnvironment>()("backend/Environment") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { environment } = yield* DeploymentConfig
      return yield* loadEnvironment(environment)
    })
  )
}

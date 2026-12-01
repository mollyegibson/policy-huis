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

/** What the dashboard shows: `comparison` pins it to one stored comparison, by its ID, rather than the latest. */
export const DashboardSettings = Schema.Struct({
  comparison: Schema.String.pipe(Schema.check(Schema.isUUID()))
})

/**
 * `backend/config/development.yaml` or `production.yaml`: only what differs between environments, the configurations
 * offered, each server's URL and whether it is enabled, and the comparison the dashboard is pinned to, if any. Nothing
 * here repeats `agent.yaml` or `servers.yaml`.
 */
export const EnvironmentFile = Schema.Struct({
  model: ModelOffer,
  servers: Schema.Record(ServerName, ServerSettings),
  dashboard: Schema.optionalKey(DashboardSettings)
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

/**
 * The comparison the dashboard is pinned to, or null to show the one that started last, with the environment file
 * that pins it, so a pinned comparison that is not stored can be reported against that file.
 */
export class DashboardConfig extends Context.Service<
  DashboardConfig,
  { readonly pinned: string | null; readonly path: string }
>()("backend/DashboardConfig") {
  static readonly layer = (environment: LoadedEnvironment) =>
    Layer.succeed(this, { pinned: environment.file.dashboard?.comparison ?? null, path: environment.path })
}

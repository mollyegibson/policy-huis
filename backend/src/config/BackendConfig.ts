import { fileURLToPath } from "node:url"

import { Config, Context, Layer, Option, Schema } from "effect"
import type { Redacted } from "effect"

import { dotEnv } from "@policyhuis/node-config"

export const BACKEND_ENV_FILE = fileURLToPath(new URL("../../.env", import.meta.url))

/**
 * `backend/.env`, whose values take priority over the shell's. Every environment variable the backend reads is declared
 * in this module, each group read once at startup into its service below. Settings that are not secrets or
 * per-machine values live in `config/agent.yaml` and `config/servers.yaml`, and those that differ by environment in
 * `config/development.yaml` and `config/production.yaml`.
 */
export const BackendEnv = dotEnv(BACKEND_ENV_FILE)

export const DeploymentEnvironment = Schema.Literals(["development", "production"])
export type DeploymentEnvironment = typeof DeploymentEnvironment.Type

/**
 * Which environment this backend runs in, selecting `config/<environment>.yaml`. Environment: `NODE_ENV`, with no
 * default, so a production container cannot quietly start with development's settings.
 */
export class DeploymentConfig extends Context.Service<
  DeploymentConfig,
  { readonly environment: DeploymentEnvironment }
>()("backend/DeploymentConfig") {
  static readonly layer = Layer.effect(
    this,
    BackendEnv.load(Config.all({ environment: Config.schema(DeploymentEnvironment, "NODE_ENV") }))
  )
}

/** The `app` database, which holds the traces. Environment: `APP_DATABASE_URL`. */
export class AppDatabaseConfig extends Context.Service<
  AppDatabaseConfig,
  {
    /** The owner connection string of the `app` Neon project; the backend applies its migrations at startup. */
    readonly url: Redacted.Redacted
  }
>()("backend/AppDatabaseConfig") {
  static readonly layer = Layer.effect(
    this,
    BackendEnv.load(Config.all({ url: Config.Redacted("DATABASE_URL") }).pipe(Config.nested("APP")))
  )
}

/** The HTTP server that serves the question API. Environment: `BACKEND_PORT`. */
export class HttpConfig extends Context.Service<
  HttpConfig,
  {
    /** The port to serve the question API on, which the browser app's `BACKEND_URL` names. */
    readonly port: number
  }
>()("backend/HttpConfig") {
  static readonly layer = Layer.effect(
    this,
    BackendEnv.load(Config.all({ port: Config.Port("PORT") }).pipe(Config.nested("BACKEND")))
  )
}

/**
 * The API key of each cloud model configuration, by its key in `config/agent.yaml`. Environment: `FRONTIER_API_KEY`,
 * `SAME_MODEL_CLOUD_API_KEY` and `OPEN_CLOUD_API_KEY`, each optional here: only the configurations the environment offers need their keys, and
 * the model layer fails at startup when one is missing. The `local` configuration needs none. `frontier` falls back to
 * `OPEN_CLOUD_API_KEY` so both cloud configurations can share one OpenRouter key when both use OpenRouter.
 */
export class ModelApiKeysConfig extends Context.Service<
  ModelApiKeysConfig,
  {
    readonly frontier: Option.Option<Redacted.Redacted>
    readonly same_model_cloud: Option.Option<Redacted.Redacted>
    readonly open_cloud: Option.Option<Redacted.Redacted>
  }
>()("backend/ModelApiKeysConfig") {
  static readonly layer = Layer.effect(
    this,
    BackendEnv.load(
      Config.all({
        frontier: Config.option(Config.Redacted("FRONTIER_API_KEY")),
        same_model_cloud: Config.option(Config.Redacted("SAME_MODEL_CLOUD_API_KEY")),
        open_cloud: Config.option(Config.Redacted("OPEN_CLOUD_API_KEY"))
      }).pipe(
        Config.map((keys) => ({
          ...keys,
          frontier: Option.orElse(keys.frontier, () => keys.open_cloud)
        }))
      )
    )
  )
}

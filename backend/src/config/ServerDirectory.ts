import { fileURLToPath } from "node:url"

import { Context, Effect, Layer, Schema } from "effect"

import { ConfigFileError, decodeConfig, loadYaml } from "@policyhuis/node-config"

import type { LoadedEnvironment } from "./Environment.ts"
import { HttpUrl } from "./HttpUrl.ts"

export const SERVER_DIRECTORY_FILE = fileURLToPath(new URL("../../config/servers.yaml", import.meta.url))

export const ServerName = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[a-z][a-z0-9-]*$/, {
      message: "A server name is lowercase letters, digits and hyphens, starting with a letter"
    })
  )
)

/**
 * Prepended to each of the server's tool names, so the model can tell same-purpose tools apart across servers.
 * Words of lowercase letters and digits, each followed by one underscore, such as `sf_` or `sf_docs_`.
 */
const ToolPrefix = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[a-z][a-z0-9]*_(?:[a-z0-9]+_)*$/, {
      message:
        "A tool prefix is words of lowercase letters and digits, starting with a letter, each followed by one underscore, such as sf_docs_"
    })
  )
)

/** A server as `servers.yaml` lists it, the same in every environment. */
const ServerListing = Schema.Struct({
  name: ServerName,
  /** Shown in the browser app beside each of the server's tool calls, such as `SF Data`. */
  label: Schema.NonEmptyString,
  prefix: ToolPrefix
})

/** Where an environment reaches a server, and whether it does: an entry under `servers` in `config/<environment>.yaml`. */
export const ServerSettings = Schema.Struct({
  url: HttpUrl,
  /** `false` keeps the server in the directory without connecting to it; omitted, it is enabled. */
  enabled: Schema.optionalKey(Schema.Boolean)
})

export const ServerEntry = Schema.Struct({ ...ServerListing.fields, ...ServerSettings.fields })
export type ServerEntry = typeof ServerEntry.Type

const duplicates = (values: ReadonlyArray<string>) => values.filter((value, index) => values.indexOf(value) !== index)

/** Names and prefixes are unique across every server, disabled ones included, so enabling one never makes a file invalid. */
const uniqueNamesAndPrefixes = Schema.makeFilter(
  (servers: ReadonlyArray<{ readonly name: string; readonly prefix: string }>) => {
    const issues: Array<Schema.FilterIssue> = []
    for (const name of new Set(duplicates(servers.map((s) => s.name)))) {
      issues.push(`Two servers are named "${name}"`)
    }
    for (const prefix of new Set(duplicates(servers.map((s) => s.prefix)))) {
      issues.push(`Two servers use the tool prefix "${prefix}"`)
    }
    return issues
  }
)

/** `backend/config/servers.yaml`: the MCP servers the backend answers from, with their labels and tool prefixes. */
export const ServerListFile = Schema.Struct({
  servers: Schema.Array(ServerListing).pipe(Schema.check(uniqueNamesAndPrefixes))
})

/** The MCP servers this deployment answers from: `servers.yaml` with each server's settings in its environment. */
export const ServerDirectoryFile = Schema.Struct({
  servers: Schema.Array(ServerEntry).pipe(Schema.check(uniqueNamesAndPrefixes))
})
export type ServerDirectoryFile = typeof ServerDirectoryFile.Type

/**
 * `servers.yaml` with `environment`'s settings for each server. The environment file names every server `servers.yaml`
 * lists, and no other, so a server added to one cannot be forgotten in the other.
 */
export const loadServerDirectory = Effect.fn("ServerDirectory.load")(function* (
  environment: LoadedEnvironment,
  path: string = SERVER_DIRECTORY_FILE
) {
  const listing = yield* loadYaml(ServerListFile)(path)
  const settings = environment.file.servers
  const listed = new Set(listing.servers.map((server) => server.name))
  const issues = [
    ...listing.servers
      .filter((server) => settings[server.name] === undefined)
      .map((server) => `No entry under servers for "${server.name}", which servers.yaml lists`),
    ...Object.keys(settings)
      .filter((name) => !listed.has(name))
      .map((name) => `"${name}" is not listed in servers.yaml`)
  ]
  if (issues.length > 0) {
    return yield* new ConfigFileError({ path: environment.path, message: issues.join("; ") })
  }
  return yield* decodeConfig(ServerDirectoryFile)(environment.path, {
    servers: listing.servers.map((server) => ({ ...server, ...settings[server.name] }))
  })
})

/** The directory without the servers it disables, which the backend neither connects to nor reports as unavailable. */
export const enabledServers = (directory: ServerDirectoryFile): ServerDirectoryFile => ({
  servers: directory.servers.filter((server) => server.enabled !== false)
})

/** The servers the environment enables. */
export class ServerDirectory extends Context.Service<ServerDirectory, ServerDirectoryFile>()(
  "backend/ServerDirectory"
) {
  static readonly layer = (environment: LoadedEnvironment, path: string = SERVER_DIRECTORY_FILE) =>
    Layer.effect(this, Effect.map(loadServerDirectory(environment, path), enabledServers))
}

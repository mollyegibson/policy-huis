import { fileURLToPath } from "node:url"

import { Context, Effect, Layer, Schema } from "effect"

import { loadYaml } from "@policyhuis/node-config"

import { HttpUrl } from "./HttpUrl.ts"

export const SERVER_DIRECTORY_FILE = fileURLToPath(new URL("../../config/servers.yaml", import.meta.url))

const ServerName = Schema.String.pipe(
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

export const ServerEntry = Schema.Struct({
  name: ServerName,
  /** Shown in the browser app beside each of the server's tool calls, such as `SF Data`. */
  label: Schema.NonEmptyString,
  url: HttpUrl,
  prefix: ToolPrefix,
  /** `false` keeps the server in the directory without connecting to it; omitted, it is enabled. */
  enabled: Schema.optionalKey(Schema.Boolean)
})
export type ServerEntry = typeof ServerEntry.Type

const duplicates = (values: ReadonlyArray<string>) => values.filter((value, index) => values.indexOf(value) !== index)

/**
 * `backend/config/servers.yaml`: the MCP servers this deployment answers from. Names and prefixes are unique across
 * every entry, disabled ones included, so enabling a server never makes the file invalid.
 */
export const ServerDirectoryFile = Schema.Struct({
  servers: Schema.Array(ServerEntry).pipe(
    Schema.check(
      Schema.makeFilter((servers) => {
        const issues: Array<Schema.FilterIssue> = []
        for (const name of new Set(duplicates(servers.map((s) => s.name)))) {
          issues.push(`Two servers are named "${name}"`)
        }
        for (const prefix of new Set(duplicates(servers.map((s) => s.prefix)))) {
          issues.push(`Two servers use the tool prefix "${prefix}"`)
        }
        return issues
      })
    )
  )
})
export type ServerDirectoryFile = typeof ServerDirectoryFile.Type

export const loadServerDirectory = loadYaml(ServerDirectoryFile)

/** The directory without the servers it disables, which the backend neither connects to nor reports as unavailable. */
export const enabledServers = (directory: ServerDirectoryFile): ServerDirectoryFile => ({
  servers: directory.servers.filter((server) => server.enabled !== false)
})

/** The enabled servers of `servers.yaml`. */
export class ServerDirectory extends Context.Service<ServerDirectory, ServerDirectoryFile>()(
  "backend/ServerDirectory"
) {
  static readonly layer = (path: string = SERVER_DIRECTORY_FILE) =>
    Layer.effect(this, Effect.map(loadServerDirectory(path), enabledServers))
}

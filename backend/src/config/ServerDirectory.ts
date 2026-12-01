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

/** A city's short name, which its servers, schemas and question IDs share, such as `sf` or `ams`. */
export const CityKey = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[a-z][a-z0-9]*$/, {
      message: "A city key is lowercase letters and digits, starting with a letter, such as sf"
    })
  )
)

/** A city a question can be asked about, as `servers.yaml` lists it. */
const City = Schema.Struct({
  key: CityKey,
  /** Shown in the browser app's city choice, such as `San Francisco`. */
  label: Schema.NonEmptyString
})

/** A server as `servers.yaml` lists it, the same in every environment. */
const ServerListing = Schema.Struct({
  name: ServerName,
  /** Shown in the browser app beside each of the server's tool calls, such as `SF Data`. */
  label: Schema.NonEmptyString,
  prefix: ToolPrefix,
  /** The city whose questions the server's tools are offered for. */
  city: CityKey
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

const uniqueCities = Schema.makeFilter((cities: ReadonlyArray<{ readonly key: string; readonly label: string }>) => {
  const issues: Array<Schema.FilterIssue> = []
  for (const key of new Set(duplicates(cities.map((c) => c.key)))) issues.push(`Two cities have the key "${key}"`)
  for (const label of new Set(duplicates(cities.map((c) => c.label)))) issues.push(`Two cities are labelled "${label}"`)
  return issues
})

/** Every server's city and every default city is a listed city. */
const knownCities = Schema.makeFilter(
  (file: {
    readonly cities: ReadonlyArray<{ readonly key: string }>
    readonly defaultCities: ReadonlyArray<string>
    readonly servers: ReadonlyArray<{ readonly name: string; readonly city: string }>
  }) => {
    const keys = new Set(file.cities.map((c) => c.key))
    return [
      ...file.servers
        .filter((server) => !keys.has(server.city))
        .map((server) => `Server "${server.name}" names the city "${server.city}", which cities does not list`),
      ...file.defaultCities
        .filter((city) => !keys.has(city))
        .map((city) => `The default city "${city}" is not listed under cities`)
    ]
  }
)

const DefaultCities = Schema.Array(CityKey).pipe(
  Schema.check(Schema.isMinLength(1, { message: "Name at least one default city" }))
)

/**
 * `backend/config/servers.yaml`: the cities questions can be asked about, the cities the browser app starts with, and
 * the MCP servers the backend answers from, with their labels, tool prefixes and cities.
 */
export const ServerListFile = Schema.Struct({
  cities: Schema.Array(City).pipe(Schema.check(uniqueCities)),
  defaultCities: DefaultCities,
  servers: Schema.Array(ServerListing).pipe(Schema.check(uniqueNamesAndPrefixes))
}).pipe(Schema.check(knownCities))

/** The MCP servers this deployment answers from: `servers.yaml` with each server's settings in its environment. */
export const ServerDirectoryFile = Schema.Struct({
  cities: Schema.Array(City).pipe(Schema.check(uniqueCities)),
  defaultCities: DefaultCities,
  servers: Schema.Array(ServerEntry).pipe(Schema.check(uniqueNamesAndPrefixes))
}).pipe(Schema.check(knownCities))
export type ServerDirectoryFile = typeof ServerDirectoryFile.Type

/** A city with at least one enabled server, its enabled servers, and the labels of those its environment disables. */
export interface OfferedCity {
  readonly key: string
  readonly label: string
  readonly servers: ReadonlyArray<{ readonly name: string; readonly label: string }>
  readonly missing: ReadonlyArray<string>
}

/** The servers an environment enables, the cities they make offered, in `servers.yaml`'s order, and the default. */
export interface Directory {
  readonly servers: ReadonlyArray<ServerEntry>
  readonly cities: ReadonlyArray<OfferedCity>
  readonly defaultCities: ReadonlyArray<string>
}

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
  const file = yield* decodeConfig(ServerDirectoryFile)(environment.path, {
    ...listing,
    servers: listing.servers.map((server) => ({ ...server, ...settings[server.name] }))
  })
  const offered = new Set(offeredCities(file).map((city) => city.key))
  const unserved = file.defaultCities.filter((city) => !offered.has(city))
  if (unserved.length > 0) {
    return yield* new ConfigFileError({
      path: environment.path,
      message: unserved.map((city) => `The default city "${city}" has no enabled server`).join("; ")
    })
  }
  return file
})

/** The cities with at least one enabled server, in the file's order. */
const offeredCities = (file: ServerDirectoryFile): ReadonlyArray<OfferedCity> =>
  file.cities.flatMap((city) => {
    const own = file.servers.filter((server) => server.city === city.key)
    const enabled = own.filter((server) => server.enabled !== false)
    if (enabled.length === 0) return []
    return [
      {
        key: city.key,
        label: city.label,
        servers: enabled.map(({ name, label }) => ({ name, label })),
        missing: own.filter((server) => server.enabled === false).map((server) => server.label)
      }
    ]
  })

/**
 * The directory without the servers it disables, which the backend neither connects to nor reports as unavailable,
 * and the cities those servers make offered.
 */
export const directoryOf = (file: ServerDirectoryFile): Directory => ({
  servers: file.servers.filter((server) => server.enabled !== false),
  cities: offeredCities(file),
  defaultCities: file.defaultCities
})

/** The servers the environment enables, and the cities a question can be asked about. */
export class ServerDirectory extends Context.Service<ServerDirectory, Directory>()("backend/ServerDirectory") {
  static readonly layer = (environment: LoadedEnvironment, path: string = SERVER_DIRECTORY_FILE) =>
    Layer.effect(this, Effect.map(loadServerDirectory(environment, path), directoryOf))
}

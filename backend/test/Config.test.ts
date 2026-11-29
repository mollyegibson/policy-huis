import { describe, expect, it } from "@effect/vitest"
import { Duration, Effect, Layer } from "effect"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { parse } from "yaml"

import { AgentConfig, AgentConfigFile, loadAgentConfig } from "../src/config/AgentConfig.ts"
import { ENERGY_CONFIG_FILE, loadEnergyConfig } from "../src/config/EnergyConfig.ts"
import type { LoadedEnvironment } from "../src/config/Environment.ts"
import { loadEnvironment } from "../src/config/Environment.ts"
import { ConfigFileError, decodeConfig } from "@policyhuis/node-config"
import { enabledServers, loadServerDirectory, ServerDirectoryFile } from "../src/config/ServerDirectory.ts"
import { SystemPrompt } from "../src/loop/SystemPrompt.ts"

/** Synthetic values for decoding tests only; they are not the backend's configuration. */
const AGENT_YAML = `
model:
  default: local
  offered: [local, frontier]
  configurations:
    local:
      provider: openai-compat
      label: Test local model
      baseUrl: https://models.example.test/v1
      modelId: test-model
      contextTokens: 1000
      answerTokens: 100
      bytesPerToken: 3.5
      maxConcurrentQuestions: 2
      outputTokensParameter: max_completion_tokens
      requestOptions:
        reasoning_effort: none
    frontier:
      provider: anthropic
      label: Test frontier model
      modelId: test-claude
      effort: low
      contextTokens: 1000
      answerTokens: 100
      bytesPerToken: 3
      maxConcurrentQuestions: 4
loop:
  maxSteps: 4
  stepTimeout: 30 seconds
  requestTimeout: 2 minutes
  modelRetries: 2
  modelRetryBaseDelay: 500 millis
  toolConcurrency: 2
tools:
  callTimeout: 10 seconds
  reconnectBaseDelay: 1 second
  reconnectMaxDelay: 1 minute
api:
  keepaliveInterval: 15 seconds
trace:
  writeTimeout: 5 seconds
  writeRetries: 3
  writeRetryBaseDelay: 2 seconds
prompt:
  file: prompts/system.v1.md
  version: v1
`

const agent = (yaml: string) => decodeConfig(AgentConfigFile)("agent.yaml", parse(yaml))

const servers = (yaml: string) => decodeConfig(ServerDirectoryFile)("servers.yaml", parse(yaml))

const failureMessage = <A>(effect: Effect.Effect<A, ConfigFileError>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.message)
  )

describe("agent.yaml", () => {
  it.effect("decodes durations written as text", () =>
    Effect.gen(function* () {
      const config = yield* agent(AGENT_YAML)
      expect(Duration.toMillis(config.loop.stepTimeout)).toBe(30_000)
      expect(Duration.toMillis(config.loop.modelRetryBaseDelay)).toBe(500)
      const { local, frontier } = config.model.configurations
      expect(local?.provider === "openai-compat" ? [local.modelId, local.requestOptions] : null).toEqual([
        "test-model",
        { reasoning_effort: "none" }
      ])
      expect(frontier?.provider === "anthropic" ? [frontier.modelId, frontier.effort] : null).toEqual([
        "test-claude",
        "low"
      ])
    })
  )

  it.effect("decodes request options nested as objects, as OpenRouter's reasoning setting is", () =>
    Effect.gen(function* () {
      const config = yield* agent(
        AGENT_YAML.replace("        reasoning_effort: none", "        reasoning:\n          effort: low")
      )
      const { local } = config.model.configurations
      expect(local?.provider === "openai-compat" ? local.requestOptions : null).toEqual({
        reasoning: { effort: "low" }
      })
    })
  )

  it.effect("rejects an offered configuration with no entry, and a default that is not offered", () =>
    Effect.gen(function* () {
      expect(
        yield* failureMessage(
          agent(AGENT_YAML.replace("offered: [local, frontier]", "offered: [local, same_model_cloud]"))
        )
      ).toContain(`No entry under configurations for "same_model_cloud"`)
      expect(
        yield* failureMessage(agent(AGENT_YAML.replace("offered: [local, frontier]", "offered: [frontier]")))
      ).toContain(`The default "local" is not offered`)
    })
  )

  it.effect("rejects an Anthropic configuration without an effort, or with one Claude does not take here", () =>
    Effect.gen(function* () {
      expect(yield* failureMessage(agent(AGENT_YAML.replace("      effort: low\n", "")))).toContain("effort")
      expect(yield* failureMessage(agent(AGENT_YAML.replace("effort: low", "effort: extreme")))).toContain("effort")
    })
  )

  it.effect("rejects answer tokens that leave no room for the prompt", () =>
    Effect.gen(function* () {
      const message = yield* failureMessage(agent(AGENT_YAML.replace("answerTokens: 100", "answerTokens: 1000")))
      expect(message).toContain("answerTokens must be less than contextTokens")
    })
  )

  it.effect("rejects a request timeout shorter than a step", () =>
    Effect.gen(function* () {
      const message = yield* failureMessage(
        agent(AGENT_YAML.replace("requestTimeout: 2 minutes", "requestTimeout: 10 seconds"))
      )
      expect(message).toContain("requestTimeout must be at least stepTimeout")
    })
  )

  it.effect("rejects a zero duration and a missing field", () =>
    Effect.gen(function* () {
      expect(
        yield* failureMessage(agent(AGENT_YAML.replace("callTimeout: 10 seconds", "callTimeout: 0 seconds")))
      ).toContain("Expected a duration above zero")
      expect(yield* failureMessage(agent(AGENT_YAML.replace("  maxSteps: 4\n", "")))).toContain("maxSteps")
    })
  )
})

describe("checked-in energy.yaml", () => {
  it.effect("decodes, naming a source for each cloud configuration", () =>
    Effect.gen(function* () {
      const config = yield* loadEnergyConfig(ENERGY_CONFIG_FILE)
      expect(Object.keys(config.configurations).sort()).toEqual(["frontier", "open_cloud"])
      expect(config.phoneCharge.wh).toBeGreaterThan(0)
    }).pipe(Effect.provide(NodeServices.layer))
  )
})

/** A synthetic environment, as if read from `test.yaml`, for checking how the checked-in files combine with one. */
const testEnvironment = (file: LoadedEnvironment["file"]): LoadedEnvironment => ({
  name: "development",
  path: "test.yaml",
  file
})

const CHECKED_IN_SERVERS = {
  "sf-data": { url: "http://localhost:1/mcp" },
  "sf-docs": { url: "http://localhost:2/mcp" },
  "ams-data": { url: "http://localhost:3/mcp" },
  "ams-docs": { url: "http://localhost:4/mcp" }
}

describe("checked-in environments", () => {
  for (const name of ["development", "production"] as const) {
    it.effect(`${name}.yaml combines with agent.yaml and servers.yaml`, () =>
      Effect.gen(function* () {
        const environment = yield* loadEnvironment(name)
        const config = yield* loadAgentConfig(environment)
        for (const key of config.model.offered) expect(config.model.configurations[key]).toBeDefined()
        const directory = yield* loadServerDirectory(environment)
        expect(directory.servers.map((s) => s.name)).toContain("sf-data")
      }).pipe(Effect.provide(NodeServices.layer))
    )
  }

  it.effect("production offers only the open model in the cloud, so the deployment never needs an Anthropic key", () =>
    Effect.gen(function* () {
      const environment = yield* loadEnvironment("production")
      expect(environment.file.model.offered).toEqual(["open_cloud"])
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect("names the environment file when it offers a configuration agent.yaml has no entry for", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        loadAgentConfig(
          testEnvironment({ model: { default: "same_model_cloud", offered: ["same_model_cloud"] }, servers: {} })
        )
      )
      expect([error.path, error.message]).toEqual(["test.yaml", expect.stringContaining('"same_model_cloud"')])
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect("names the environment file when it leaves out a server servers.yaml lists, or names another", () =>
    Effect.gen(function* () {
      const withoutOne = Object.fromEntries(Object.entries(CHECKED_IN_SERVERS).filter(([name]) => name !== "ams-docs"))
      const missing = yield* Effect.flip(
        loadServerDirectory(
          testEnvironment({ model: { default: "open_cloud", offered: ["open_cloud"] }, servers: withoutOne })
        )
      )
      expect([missing.path, missing.message]).toEqual(["test.yaml", expect.stringContaining('"ams-docs"')])
      const extra = yield* Effect.flip(
        loadServerDirectory(
          testEnvironment({
            model: { default: "open_cloud", offered: ["open_cloud"] },
            servers: { ...CHECKED_IN_SERVERS, "nl-data": { url: "http://localhost:5/mcp" } }
          })
        )
      )
      expect(extra.message).toContain('"nl-data" is not listed in servers.yaml')
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect("names a system prompt file that exists", () =>
    Effect.gen(function* () {
      const prompt = yield* SystemPrompt
      expect(prompt.text.length).toBeGreaterThan(0)
    }).pipe(
      Effect.provide(
        SystemPrompt.layer.pipe(
          Layer.provide(Layer.unwrap(Effect.map(loadEnvironment("development"), (env) => AgentConfig.layer(env))))
        )
      ),
      Effect.provide(NodeServices.layer)
    )
  )
})

describe("servers.yaml", () => {
  const entry = (name: string, prefix: string) => `
  - name: ${name}
    label: ${name}
    url: http://localhost:8081/mcp
    prefix: ${prefix}`

  it.effect("rejects two servers with one name or one prefix", () =>
    Effect.gen(function* () {
      const message = yield* failureMessage(
        servers(`servers:${entry("a-data", "a_")}${entry("a-data", "b_")}${entry("c-data", "b_")}`)
      )
      expect(message).toContain(`Two servers are named "a-data"`)
      expect(message).toContain(`Two servers use the tool prefix "b_"`)
    })
  )

  it.effect("rejects a prefix without its trailing underscore, or with an empty word", () =>
    Effect.gen(function* () {
      for (const prefix of ["a", "a__", "_a_", "a_B_"]) {
        const message = yield* failureMessage(servers(`servers:${entry("a-data", prefix)}`))
        expect(message).toContain("each followed by one underscore")
      }
    })
  )

  it.effect("accepts a prefix of several words, such as sf_docs_", () =>
    Effect.gen(function* () {
      const directory = yield* servers(`servers:${entry("a-data", "sf_")}${entry("b-data", "sf_docs_")}`)
      expect(directory.servers.map((s) => s.prefix)).toEqual(["sf_", "sf_docs_"])
    })
  )

  it.effect("connects to a server unless it is disabled, and checks a disabled one's name and prefix too", () =>
    Effect.gen(function* () {
      const directory = yield* servers(
        `servers:${entry("a-data", "a_")}${entry("b-data", "b_")}\n    enabled: false${entry("c-data", "c_")}\n    enabled: true`
      )
      expect(enabledServers(directory).servers.map((s) => s.name)).toEqual(["a-data", "c-data"])
      const message = yield* failureMessage(
        servers(`servers:${entry("a-data", "a_")}${entry("a-data", "b_")}\n    enabled: false`)
      )
      expect(message).toContain(`Two servers are named "a-data"`)
    })
  )
})

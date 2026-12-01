import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"

import { Citation } from "./Citation.ts"
import { EvaluationsApi } from "./EvaluationsApi.ts"

/**
 * One question. `cities` names the cities it is about, as `GET /api/v1/cities` lists them, at least one: only their
 * servers' tools are offered for it. `model` names the model configuration to answer it, as `GET /api/v1/models`
 * lists them; without it, the backend's default answers. `evaluationRunId` marks the question as part of an
 * evaluation run, and is written to its trace.
 */
export class QuestionRequest extends Schema.Class<QuestionRequest>("QuestionRequest")({
  question: Schema.String.pipe(
    Schema.check(
      Schema.isMinLength(1, { message: "A question must not be empty" }),
      Schema.isMaxLength(2000, { message: "A question must be at most 2,000 characters" })
    )
  ),
  cities: Schema.Array(Schema.NonEmptyString).pipe(
    Schema.check(Schema.isMinLength(1, { message: "Name at least one city" }))
  ),
  model: Schema.optionalKey(Schema.NonEmptyString),
  evaluationRunId: Schema.optionalKey(Schema.String.pipe(Schema.check(Schema.isUUID())))
}) {}

/** The UUID the backend gives each lookup. */
export const LookupId = Schema.String.pipe(Schema.check(Schema.isUUID()))

export class TextChunk extends Schema.TaggedClass<TextChunk>()("TextChunk", {
  text: Schema.String
}) {}

/** The server a lookup goes to: its name in the backend's server directory, and the label shown for it. */
export const LookupSource = Schema.Struct({
  name: Schema.String,
  label: Schema.String
})
export type LookupSource = typeof LookupSource.Type

/**
 * The agent consulting a server: one tool call the model made. `tool` is the name the model called, with its server's
 * prefix, and `title` the tool's title as its server publishes it. `source` is null when no connected server offers
 * that name, and the lookup fails.
 */
export class LookupStarted extends Schema.TaggedClass<LookupStarted>()("LookupStarted", {
  lookupId: LookupId,
  source: Schema.NullOr(LookupSource),
  tool: Schema.String,
  title: Schema.String,
  arguments: Schema.Unknown
}) {}

/**
 * How a lookup ended. `unavailable` means its server, or the server's own database, could not be reached; `failed`
 * means the call itself was wrong, such as an unknown value.
 */
export const LookupOutcome = Schema.Literals(["succeeded", "failed", "unavailable"])
export type LookupOutcome = typeof LookupOutcome.Type

/**
 * A lookup's end. On success, `result` is the tool's `structuredContent`, unchanged, for display only: the browser
 * never reads citations from it, only from `Sources`. Otherwise `result` is null and `error` is the failure's type,
 * such as `UnknownValue` or `TransportError`; its details stay in the trace.
 */
export class LookupEnded extends Schema.TaggedClass<LookupEnded>()("LookupEnded", {
  lookupId: LookupId,
  outcome: LookupOutcome,
  result: Schema.Unknown,
  error: Schema.NullOr(Schema.String)
}) {}

/**
 * The citations the backend read from a lookup's result. A `citationId` is sent again in a question only with a
 * fuller quote, such as a provision's full text after the first sentence an outline quoted; it replaces the earlier one.
 */
export class Sources extends Schema.TaggedClass<Sources>()("Sources", {
  lookupId: LookupId,
  citations: Schema.Array(Citation)
}) {}

/** Sent when nothing else has been for `api.keepaliveInterval`, so the connection stays open; the browser app ignores it. */
export class Keepalive extends Schema.TaggedClass<Keepalive>()("Keepalive", {}) {}

/**
 * The tokens the model read and wrote over every step of a question. `inputTokens` includes the cache reads and
 * writes, and `outputTokens` the reasoning. `cacheReadTokens`, `cacheWriteTokens` and `reasoningTokens` are null when
 * the provider did not report them for every step; Claude reports no separate reasoning count.
 */
export const Usage = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
  cacheReadTokens: Schema.NullOr(Schema.Int),
  cacheWriteTokens: Schema.NullOr(Schema.Int),
  reasoningTokens: Schema.NullOr(Schema.Int)
})
export type Usage = typeof Usage.Type

/**
 * An answer's estimated facility energy in watt-hours, from its token counts and the per-token factors of the CLEER
 * model the backend estimates its model as (`cleerModel`, from the Sustainable AI Group's release `cleerRelease`),
 * turned into facility energy with SAIG's method `caiecVersion`, at the factors' mean.
 */
export const EnergyEstimate = Schema.Struct({
  wh: Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
  cleerRelease: Schema.String,
  cleerModel: Schema.String,
  caiecVersion: Schema.String
})
export type EnergyEstimate = typeof EnergyEstimate.Type

/**
 * The last event of every stream that is not interrupted. `message` explains, for the user, why an answer is
 * incomplete, and is null when answered; `cities` are the cities the question named, whose servers alone it was
 * answered from; `unavailableServers` names the data servers that could not be reached; `model` is the model configuration that answered and its model ID; `usage` is the tokens the model read and wrote;
 * `energy` is their estimated energy, null for a configuration the backend does not estimate or when its factors are
 * not loaded.
 */
export class Complete extends Schema.TaggedClass<Complete>()("Complete", {
  requestId: Schema.String.pipe(Schema.check(Schema.isUUID())),
  outcome: Schema.Literals(["answered", "step_limit", "context_limit", "truncated", "failed"]),
  message: Schema.NullOr(Schema.String),
  cities: Schema.Array(Schema.String),
  unavailableServers: Schema.Array(Schema.String),
  model: Schema.Struct({ configuration: Schema.String, modelId: Schema.String }),
  usage: Usage,
  energy: Schema.NullOr(EnergyEstimate)
}) {}

export const AgentStreamEvent = Schema.Union([TextChunk, LookupStarted, LookupEnded, Sources, Keepalive, Complete])
export type AgentStreamEvent = typeof AgentStreamEvent.Type

/** Returned as `503` before the stream starts, when the backend is already answering as many questions as it can. */
export class AgentUnavailable extends Schema.TaggedError<AgentUnavailable>()(
  "AgentUnavailable",
  {
    reason: Schema.Literals(["busy"]),
    message: Schema.String
  },
  { httpApiStatus: 503 }
) {}

/** Returned as `400` before the stream starts, when a question names a model configuration the backend does not offer. */
export class UnknownModel extends Schema.TaggedError<UnknownModel>()(
  "UnknownModel",
  {
    model: Schema.String,
    offered: Schema.Array(Schema.String),
    message: Schema.String
  },
  { httpApiStatus: 400 }
) {}

/** Returned as `400` before the stream starts, when a question names a city the backend does not offer. */
export class UnknownCity extends Schema.TaggedError<UnknownCity>()(
  "UnknownCity",
  {
    cities: Schema.Array(Schema.String),
    offered: Schema.Array(Schema.String),
    message: Schema.String
  },
  { httpApiStatus: 400 }
) {}

/** `POST /api/v1/questions`: one question in, a stream of server-sent events out, always ending with `Complete`. */
export const QuestionsApi = HttpApiGroup.make("questions").add(
  HttpApiEndpoint.post("ask", "/questions", {
    payload: QuestionRequest,
    success: HttpApiSchema.StreamSse({ data: AgentStreamEvent }),
    error: [AgentUnavailable, UnknownModel, UnknownCity]
  })
)

/**
 * One model configuration a question may name: its key, the label to show for it, its model ID, and how many questions
 * it answers at once; a question beyond that gets `503 busy`.
 */
export const OfferedModel = Schema.Struct({
  configuration: Schema.String,
  label: Schema.String,
  modelId: Schema.String,
  maxConcurrentQuestions: Schema.Int
})
export type OfferedModel = typeof OfferedModel.Type

/** The model configurations a question may name, in the backend's order, and the one that answers when it names none. */
export const OfferedModels = Schema.Struct({
  default: Schema.String,
  models: Schema.Array(OfferedModel)
})
export type OfferedModels = typeof OfferedModels.Type

/** `GET /api/v1/models`: the model configurations a question may name. */
export const ModelsApi = HttpApiGroup.make("models").add(
  HttpApiEndpoint.get("list", "/models", { success: OfferedModels })
)

/**
 * One city a question may name: its key, the label to show for it, its servers the backend answers from, and the
 * labels of its servers this deployment does not run, whose data its answers cannot use.
 */
export const OfferedCity = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  servers: Schema.Array(Schema.Struct({ name: Schema.String, label: Schema.String })),
  missing: Schema.Array(Schema.String)
})
export type OfferedCity = typeof OfferedCity.Type

/** The cities a question may name, in the backend's order, and those the browser app starts with chosen. */
export const OfferedCities = Schema.Struct({
  default: Schema.Array(Schema.String),
  cities: Schema.Array(OfferedCity)
})
export type OfferedCities = typeof OfferedCities.Type

/** `GET /api/v1/cities`: the cities a question may name. */
export const CitiesApi = HttpApiGroup.make("cities").add(
  HttpApiEndpoint.get("list", "/cities", { success: OfferedCities })
)

/** The backend's API; every path is under `/api/v1`, so a later breaking change can live beside it as `/api/v2`. */
export const PolicyHuisApi = HttpApi.make("policyhuis")
  .add(QuestionsApi)
  .add(ModelsApi)
  .add(CitiesApi)
  .add(EvaluationsApi)
  .prefix("/api/v1")

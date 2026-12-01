# City Selection Plan

Drafted and **built December 1, 2026.** The person asking chooses one or more cities (San Francisco, Amsterdam, and any city added later) in the browser app, and the agent is offered only those cities' MCP servers' tools for the question. Before this, every enabled server's tools were offered for every question (`backend/src/tools/TurnToolkit.ts`), so a question about Amsterdam could be answered, wrongly, from `sf-docs`, and the model spent tokens reading the tool descriptions of a city the question was not about.

"City" is the project's word for this grouping (see the [Ubiquitous Language](../ubiquitous-language.md) and the evaluation's question files, which each name a `city` and a `prefix`), so the plan uses it rather than "location".

## Decisions to confirm

1. **Cities are chosen by multiple selection,** each city on or off, rather than from a list with a combined option, so a cross-city question (a planned question type answered from both cities' servers, see [Question types](evaluation.md#question-types)) is asked by choosing both, and a city added later needs no new combination. At least one city stays chosen. A question names a list of cities, not one.
2. **Every question names its cities; a question that names none is refused.** `QuestionRequest.cities` is required, a breaking change to the question API accepted while the project is a prototype. A default would answer a question about one city with another city's servers without any error; a required field instead makes every client that builds questions from `protocol/` (the browser app and the evaluation, both in this repository) fail to typecheck until it names cities, so each is changed in the same pull request.
3. **The browser app starts with San Francisco chosen,** the city with both servers deployed, from `defaultCities` in config, which `GET /api/v1/cities` returns. The default is the browser app's starting choice only; the API never applies it.
4. **A city is offered when at least one of its servers is enabled** in the environment. Amsterdam is offered in production now, with `ams-data` enabled and `ams-docs` not; the toggle says which of its servers are missing (see [Browser app](#browser-app)).
5. **The tool filter is the enforcement.** The system prompt also says which cities were chosen, so that a question about another place is declined with a pointer to the toggle rather than answered from the wrong city's servers.

## Configuration

Which city a server belongs to never varies by environment, so it goes in `backend/config/servers.yaml`, beside each server's name, label and prefix:

```yaml
cities:
  - key: sf
    label: San Francisco
  - key: ams
    label: Amsterdam

defaultCities: [sf]

servers:
  - name: sf-data
    label: SF Data
    prefix: sf_data_
    city: sf
  - name: sf-docs
    label: SF Documents
    prefix: sf_docs_
    city: sf
  - name: ams-data
    label: Amsterdam Data
    prefix: ams_data_
    city: ams
  - name: ams-docs
    label: Amsterdam Documents
    prefix: ams_docs_
    city: ams
```

A city's `key` is the short name its servers, schemas and question IDs already share (`sf`, `ams`). The environment files (`development.yaml`, `production.yaml`) do not change: a server's `enabled` there still decides whether it runs, and whether a city is offered follows from it.

`ServerDirectory.ts` decodes the new fields and checks, failing at startup with an error naming `servers.yaml`:

- every server's `city` is a listed city key;
- city keys and labels are unique;
- `defaultCities` is non-empty, and each of its cities is listed and has at least one server enabled in the environment (an error naming the environment file otherwise, as for servers today).

A city with no enabled server is not offered. `ServerDirectory` gains `cities` (each offered city, in the file's order, with its enabled servers' names and labels and the names of its disabled ones) and `defaultCities`.

## API

**`GET /api/v1/cities`**, new, in `protocol/src/QuestionsApi.ts` beside `GET /api/v1/models`:

```ts
export const OfferedCity = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  servers: Schema.Array(Schema.Struct({ name: Schema.String, label: Schema.String })),
  missing: Schema.Array(Schema.String) // labels of its servers not enabled in this environment
})
export const OfferedCities = Schema.Struct({
  default: Schema.Array(Schema.String),
  cities: Schema.Array(OfferedCity)
})
```

It needs no Access change: it is under the Allow application with the rest of `/api/v1` (see [Access](deployment.md#access)).

**`QuestionRequest`** gains a required `cities`:

```ts
cities: Schema.Array(Schema.NonEmptyString).pipe(
  Schema.check(Schema.isMinLength(1, { message: "Name at least one city" }))
)
```

A question without `cities`, or with an empty list, fails the request schema and is refused with `400`, as a question with no text is.

A question naming a city that is not offered is refused with `400` and a new `UnknownCity` error naming it, before the agent runs, as `UnknownModel` refuses a configuration that is not offered. Duplicates are ignored.

## Backend

1. **The handler** (`backend/src/api/`) resolves `cities` against `ServerDirectory.cities`, refusing unknown ones, and passes the resolved list, never empty, to `Agent.ask`.
2. **`Agent.answer`** filters `connections.current` to the servers of the chosen cities before calling `turnTools`. `McpConnections` is unchanged: it still connects to every enabled server at startup and reconnects as now; the filter is per question. The unreachable-servers notice then names only the chosen cities' servers, so a question about San Francisco is not told Amsterdam's servers are down.
3. **The system prompt** gets one generated line after the prompt file's text, as the unreachable-servers notice is added today: `This question is about San Francisco. Your tools cover only this city. If the question is about another place, say that you cannot answer it here, and that the person can choose that city above the question box.` (for two cities, `San Francisco and Amsterdam` and `these cities`). The prompt file itself (`system.v3.md`) does not change, so its version stays the same; the trace records the cities, from which the line follows.
4. **The trace** records the cities: a nullable `cities text[]` column on `app.requests`, null for a question that named none, added to `backend/src/db/schema.ts` and generated with `yarn workspace @policyhuis/backend db:generate`. It only adds a nullable column, so it is safe on the shared `app` database (see [Migrations against the shared `app` database](deployment.md#migrations-against-the-shared-app-database)).

Prompt caching keeps working: each city choice offers a fixed set of tools, so each has its own stable prefix.

## Browser app

- **`CityChoice`**, beside `ModelChoice` above the question box: a multiple selection with one option per offered city, in `servers.yaml`'s order (MUI `ToggleButtonGroup` without `exclusive`, each button showing a check when chosen), loaded from `GET /api/v1/cities` through an atom like `modelsAtom`. Turning off the last chosen city is ignored, so at least one stays chosen. It starts at `default`, and the last choice is kept in `localStorage` (wrapped so the app works without it, and dropping any city no longer offered) so a returning user keeps their cities.
- **Hidden when one city is offered**, as `ModelChoice` is hidden for one model.
- **A city with missing servers** shows them under the toggle while it is chosen: "Amsterdam's documents aren't available yet; answers can use only its data." Production shows this for Amsterdam until `ams-docs` is enabled.
- **The question** is sent with `cities` set to every chosen key, in `servers.yaml`'s order.
- **The answer's footer** names the city or cities it was answered for, beside the model chip, so a shared screenshot shows the scope.
- The question box's label follows the choice ("Ask about housing in Amsterdam…", "Ask about housing in San Francisco and Amsterdam…").

## Evaluation

The question files already name their city and prefix. `BackendProvider.ts` sends `cities: [prefix]` with each question, the cross-city file (when it exists) sending both, so each question is answered with exactly the servers it is meant for. This ships with the backend change, in the same pull request: the required field stops the evaluation from typechecking until it does (decision 2). This changes what a run measures (an SF question no longer sees Amsterdam's tools), so the first comparison after the change is not comparable with earlier ones; the dashboard can be pinned to an earlier run in the meantime (see [Configuration](deployment.md#configuration)).

## Tests

- `ServerDirectory`: the checked-in `servers.yaml` decodes with both environments; an unknown `city`, a duplicate key and a `defaultCities` entry with no enabled server each fail, naming the right file.
- `TurnToolkit`/`Agent`: a question naming `sf` is offered only `sf_data_` and `sf_docs_` tools; one naming both is offered all four; the unreachable notice lists only the chosen cities' servers; the city line is in the system prompt.
- `QuestionsApi`: a question with no `cities`, or an empty list, is refused with `400`; an unknown city is refused with `400 UnknownCity`; in each case the agent is not run; `GET /api/v1/cities` lists only cities with an enabled server, with their missing servers.
- Browser: `CityChoice` is hidden for one city, lets two be chosen together and sends both keys, keeps the last chosen city when it is turned off, and shows a chosen city's missing servers.
- Trace: the chosen cities are written to `app.requests.cities`.

## Steps

1. Configuration and `ServerDirectory` checks, with tests.
2. `GET /api/v1/cities`, `QuestionRequest.cities` and `UnknownCity` in `protocol/`; the handler and the agent's filter and prompt line; the `requests.cities` migration; the evaluation sending each question's city, in the same pull request (decision 2).
3. `CityChoice` and the footer's cities in the browser app.
4. A run on both question sets, compared with the last run before the change.
5. Update the [Agent Loop Plan](agent-loop.md), [Browser App Plan](browser-app.md), [Evaluation Plan](evaluation.md) and the [Ubiquitous Language](../ubiquitous-language.md) (a **City choice** row).

## As built

Where the build differs from or adds to the sections above:

- **`Complete` names the cities** the question was answered for (`cities`), so the browser app's footer shows them without keeping its own copy of what was asked.
- **The question box's label** follows the choice ("Ask about housing in San Francisco and Amsterdam"), rather than its placeholder.
- **Until the cities are loaded, Ask is disabled,** since every question names its cities; if `GET /api/v1/cities` fails, `CityChoice` says questions cannot be asked and to reload.
- **The evaluation** passes each question's cities to its provider in the test case's `vars.cities`, comma-separated, because promptfoo expands a list in `vars` into one test per item (`testCaseFor` in `evaluation/src/suite.ts`, `citiesOf` in `BackendProvider.ts`).
- **The trace column** is `app.requests.cities`, migration `0005`, null for questions asked before it.
- Code: `backend/src/config/ServerDirectory.ts` (cities, their checks, `directoryOf`), `backend/src/agent/Agent.ts` (`CityNotOffered`, the filter and the prompt line), `backend/src/api/QuestionsHandler.ts` (`UnknownCity`, `CitiesLive`), `protocol/src/QuestionsApi.ts`, `browser-app/src/cities/` and `browser-app/src/components/CityChoice.tsx`.

## Open questions

1. **Inferring the city** from the question instead of, or as well as, asking: a cheap classification call before the loop would spare the user the toggle, but adds a model call to every question and can guess wrong. Not in this plan.
2. **Cross-city questions in the browser app:** whether choosing more than one city should be allowed before any cross-city question is in the evaluation set and measured.

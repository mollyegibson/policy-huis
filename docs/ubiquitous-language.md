# Ubiquitous Language

The agreed vocabulary for PolicyHuis. If a term is here, code and docs spell it this way. If the code needs a term that isn't here, add a row in the same PR.

The terms come from the [MVP Technical Plan](./plans/mvp-technical-plan.md) and the [Evaluation and Model Comparison Plan](./plans/evaluation.md). Housing-law terms specific to one city (for example *huurtoeslag* or *just cause*) are added as the sources are loaded, with the source that defines them.

## Questions and answers

| Term | Meaning |
|---|---|
| **Question** | One request from a user, answered on its own. Requests are stateless: there is no conversation memory. |
| **Answer** | The agent's reply to a question, in English and plain language, streamed to the caller with its citations. |
| **Claim** | One statement in an answer. Every claim has at least one citation. |
| **Citation** | The object behind a claim: its citation and source IDs, the source's title, publisher, URL and version, and optionally a locator and a quote. Servers produce citations by the citation convention (see [Domain-Driven Design](./domain-driven-design.md#conventions-between-servers-and-the-backend)), each with its own schema; the backend reads them and sends them to the browser app in `Sources`, whose schema is in `protocol/`. |
| **Source ID** | A citation's stable name for one version of its source: `<namespace>.<key>@<version>`, where the namespace is the server's short name (`sf_docs.rent_ordinance@2026-06-29`). Citations of the same dataset or document version share it. |
| **Citation ID** | A citation's stable name for the part of the source a claim rests on: the source ID, `#`, and a part the server chooses, such as a provision or a query key. The browser links each marker to it. |
| **Citation key** | The short name (`C1`, `C2`, …) the backend gives a citation ID for one question, so the model marks claims with a key it can copy; the backend expands each key back to its citation ID before the answer leaves it. |
| **Locator** | A citation's description, in words, of which part of the source it used: a provision ("Sec. 37.9(a)(8)") or the data selected ("Planning pipeline projects, with status BP Filed"). Built from the source's fields and the tool's parameters only. |
| **Decline** | An answer that does not give what was asked, says why, and points to the right body (the San Francisco Rent Board or the Huurcommissie) or to the missing data. Used for legal advice, causal conclusions and questions the data can't answer. |
| **City choice** | The cities a question is about, one or more, chosen in the browser app and named in every question as `cities`; only their servers' tools are offered for it. A city is offered when one of its servers is enabled. See the [City Selection Plan](./plans/city-selection.md). |
| **Question type** | One of Rule (docs server only), Ground (data server only), Rule + data (both), Climate, Report (an analysis report on the docs server), Cross-city (both cities' servers) and Decline. See the [evaluation plan](./plans/evaluation.md#question-types). |
| **Rule-plus-data pair** | A provision and a dataset that answer questions about it together, e.g. Chapter 37 of the SF Administrative Code with the Eviction Notices dataset. Each city's first pair is loaded in full before other sources. |

## Agent and servers

| Term | Meaning |
|---|---|
| **Agent** | The one reasoning loop that answers a question: it calls the model, calls tools and assembles the answer. There is one agent, not one per city. |
| **Backend** | The TypeScript service that is both the question API and the agent loop (`backend/`). |
| **MCP server** | An independent server exposing tools over the Model Context Protocol. A server's specialization is its data and tools, not its model. |
| **Docs server** | The MCP server for a city's laws, ordinances, reports and reference documents, one per city (`sf-docs`). Its city's documents ingestion builds its corpus. |
| **Data server** | The MCP server for one city's housing, demographic and climate data (`sf-data` for San Francisco). |
| **Short name** | The name a server and the ingestion project that builds its schema share in every identifier: `sf_data`, `sf_docs`. It is the server's tool prefix and citation namespace, and names its schemas, reader role, environment variables and packages. |
| **Ingestion project** | A Python project that loads sources into one node's schemas, run as a scheduled job with write access (`san-francisco/ingest/data/`, `san-francisco/ingest/documents/`). Never deployed with the server that reads its schema. |
| **Tool** | One operation an MCP server exposes, with an input and output schema. |
| **Tool prefix** | The server's prefix on every tool name (e.g. `sf_data_`, `sf_docs_`), so the model can tell same-purpose tools apart across cities. |
| **Tool error** | A typed failure returned as a tool's result (e.g. no data for that period), not a transport failure. Every server that reads a database can return **`DatabaseUnavailable`** (it could not connect or log in; the backend treats the server as unavailable) and **`DataUnavailable`** (it reached the database, but the data the tool reads is not loaded or could not be read). |
| **Lookup** | The agent consulting a server: one tool call, as the browser app shows it, with its source's label, the tool's title and its outcome (`succeeded`, `failed` or `unavailable`). Streamed as `LookupStarted` and `LookupEnded`. Not to be confused with a step, which is a model turn. |
| **Call ID** | The UUID the backend gives each tool call, sent to the browser as the lookup ID and used as the call's key in the trace. The model's provider has its own ID for the call (the provider call ID), which the trace keeps but which need not be unique. |
| **Directory file** | The file in the repo listing each server's name, label, URL and tool prefix (`backend/config/servers.yaml`, decoded as `ServerDirectory`). The agent connects to every server it lists. |
| **Unavailable server** | A server in the directory file that the agent could not reach for a question: never connected, so its tools were left out, or a call to it failed in transport or with `DatabaseUnavailable`. The answer names it, and may be missing its data. |
| **Step** | One model turn with tools and the resolution of the tool calls it makes; one `LanguageModel.streamText` call. A question takes at most `maxSteps` steps. |
| **Final turn** | The model turn without tools that answers from what was gathered when a limit is reached (the step limit or the context budget). |
| **Narration** | Text a model writes in a turn that also calls a tool ("Let me look that up"). It stays in the prompt but is never sent to the browser. |
| **Context budget** | The tokens a prompt may use: the model's context length less the tokens reserved for its answer. The loop never sends a prompt estimated to exceed it. |
| **Outcome** | How a question ended: `answered`, `step_limit`, `context_limit`, `truncated` or `failed`, and in the trace also `cancelled` when the browser disconnected first. Every outcome but `answered` carries a message for the user. |
| **Model configuration** | Which model provides `LanguageModel` for a question: Open model in the cloud (`open_cloud`, the default: an open-weight model, DeepSeek-V4-Flash-0731, at a cloud provider), Frontier (a closed cloud model, Claude, as the accuracy ceiling), Local (an open-weight model in Ollama on the machine running the backend, kept as the reference for running on-premises) or Same model in the cloud (the local model at a cloud provider; not configured). A question names one of the configurations the backend offers, or gets the default. |
| **Agent host** | The machine running the backend. |
| **Trace** | The record of one request in the `app` schema: model configuration, tool calls, token counts and latency. |

## Legal text and retrieval

| Term | Meaning |
|---|---|
| **Corpus** | The set of documents one docs server searches: one per city. Corpus membership, with each document's description, is declared in the city's documents ingestion config (`san-francisco/ingest/documents/config/corpus.yaml`); the docs server lists the corpus in its tool descriptions. |
| **Document** | One law, ordinance or policy document in a corpus, e.g. the Huisvestingsverordening Amsterdam 2024. |
| **Version** | One edition of a document, with its effective date. A citation names the version a rule applies to. |
| **Effective date** | The date a version takes legal effect. Not the publication or fetch date. |
| **Provision** | An addressable unit of a document as the document itself numbers it: an article, section or paragraph (e.g. Section 37.9, artikel 7:248). |
| **Passage** | The unit of retrieval: a span of a document split along its own structure, with its version and effective date. Stored with its text, embedding and, for Dutch sources, its translation. |
| **Lead-in** | A provision's own text when it only introduces its children, e.g. 37.9(a): "A landlord shall not endeavor to recover possession of a rental unit unless:". A passage carries its ancestors' lead-ins as its context. |
| **Outline** | A list of a document's sections or of one provision's children, each with its number, a one-line summary (a section's heading, or a provision's first sentence) and its number of children. Returned by `list_provisions`, and by `get_provision` with the provision's own text. For navigation, never quoted. |
| **Original text** | A passage's text in its source language (`text_nl` for Amsterdam). Citations quote it. |
| **Machine translation** | The stored English translation of a Dutch passage (`text_en`), with the translation model's identifier. Always labeled as machine translation when shown. |
| **Hybrid search** | Vector search and keyword search run over the same passages, with their rankings combined by RRF. Spike S4 found it added nothing over vector search on Chapter 37, so `sf-docs` uses vector search. |
| **RRF** | Reciprocal rank fusion: each passage scores the sum of `1 / (k + rank)` over the searches that found it, with `k = 60`. Ties are broken by vector distance. |
| **Identifier search** | An optional keyword search over the Dutch original with the `simple` configuration, for exact identifiers. Kept only if spike S3 shows it adds value. |
| **Embedding model** | The one model both the passage pipeline and the docs server use to embed text. Its identifier is stored with every embedding. |

## Data platform

| Term | Meaning |
|---|---|
| **Source** | A published dataset or document we load, with its access method and license recorded in the city's source proposal. |
| **Source proposal** | The per-city record of each chosen source, why it was chosen, its access method, license or reuse terms, and its actual format. |
| **Load** | One fetch of one source file into a `raw_*` schema, recorded as a manifest row in the same transaction as its data rows. |
| **Manifest** | The table of loads: what was fetched, when, from where, with which filters, and the archived file's hash. |
| **Archive** | The object storage holding every downloaded source file, unchanged. The archived file's SHA-256 identifies the exact bytes. |
| **Source version** | Which edition of a source a load came from, as the source exposes it (a release label, last-edited date or fetch time). |
| **Snapshot** | One quarter of San Francisco's development pipeline as Planning published it (e.g. "2026 Q2"). Every snapshot loaded is kept; a tool answers from the latest, read once per call, and counts days in a status to the snapshot's source version. |
| **Query key** | The first 16 hex characters of the SHA-256 of a tool name and its parameters as canonical JSON; the part of a dataset citation's ID that names the query, so the same query always has the same citation ID. |
| **Filter** | Rows dropped as a load is parsed, such as a nationwide dataset filtered to one city. Set in the city's `config/sources.yaml` and recorded in the manifest. |
| **raw_sf_data, raw_sf_docs / sf_data / sf_docs / app** | The database schemas: sources as fetched, per node; the dbt models the data server reads; the passages the docs server reads; agent traces and evaluation results. The Dutch nodes follow the same pattern. |

## Evaluation and energy

| Term | Meaning |
|---|---|
| **Question set** | The reviewed file of evaluation questions, with expected answers and citations checked by the research team's policy expert. |
| **Evaluation run** | One pass of the question set against one model configuration. Its run ID is written to the trace of each of its questions. |
| **Measured energy** | Energy for a local request, sampled with `powermetrics` net of an idle baseline taken the same way. Deferred: the local configuration is not measured for now. |
| **Estimated energy** | Energy for a cloud request, estimated from its token counts with CLEER's per-token factors (see the [Energy Estimates Plan](./plans/energy.md)). Always shown with its range and never presented as measured. |
| **One-time cost** | Energy spent at load time (translation, embedding), reported separately from per-query energy. |
| **Spike** | A short experiment that answers one question before build-out, recorded in `docs/plans/spikes/` with its decision. |

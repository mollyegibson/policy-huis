import { basename, join } from "node:path"

import { Clock, Console, DateTime, Effect, FileSystem, Option, Result, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { BackendClient } from "./BackendProvider.ts"
import type { ComparisonFile } from "./Comparison.ts"
import {
  COMPARISON_FILE,
  ComparisonFile as ComparisonFileSchema,
  folderStart,
  recoverAsked,
  toPostedComparison
} from "./Comparison.ts"
import { EvaluationFailed } from "./EvaluationFailed.ts"
import type { LoadedSet } from "./Questions.ts"
import { ResultsFile } from "./results.ts"
import { checkDefinitions } from "./suite.ts"

const output = (command: string, args: ReadonlyArray<string>, cwd: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const chunks = yield* Stream.runCollect(spawner.streamString(ChildProcess.make(command, [...args], { cwd })))
    return chunks.join("").trim()
  })

/** The git commit of the repository holding `directory`, marked `-dirty` when its working tree has changes. */
export const gitCommit = Effect.fn("Posting.gitCommit")(
  function* (directory: string) {
    const commit = yield* output("git", ["rev-parse", "HEAD"], directory)
    const status = yield* output("git", ["status", "--porcelain"], directory)
    return status === "" ? commit : `${commit}-dirty`
  },
  Effect.mapError((error) => new EvaluationFailed({ message: `git could not name the commit: ${String(error)}` }))
)

/** Writes `comparison.json` into a run's folder. */
export const writeComparisonFile = Effect.fn("Posting.writeComparisonFile")(function* (
  folder: string,
  file: ComparisonFile
) {
  const fs = yield* FileSystem.FileSystem
  const encoded = yield* Schema.encodeEffect(ComparisonFileSchema)(file)
  yield* fs.writeFileString(join(folder, COMPARISON_FILE), `${JSON.stringify(encoded, null, 2)}\n`)
})

const readResults = Effect.fn("Posting.readResults")(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = join(folder, "results.json")
  const text = yield* fs.readFileString(path)
  const results = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ResultsFile))(text).pipe(
    Effect.mapError((error) => new EvaluationFailed({ message: `${path}: ${error.message}` }))
  )
  return results.results.results
})

/**
 * The run's `comparison.json`, or, for a run from before the evaluation wrote one, a file recovered from its results
 * and the question files as they are now (see `recoverAsked`), with a new comparison ID and today's commit; the
 * recovered file is written into the folder, so a later post of the folder is the same comparison.
 */
const comparisonFileFor = Effect.fn("Posting.comparisonFileFor")(function* (
  folder: string,
  sets: ReadonlyArray<LoadedSet>,
  repositoryDirectory: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = join(folder, COMPARISON_FILE)
  if (yield* fs.exists(path)) {
    const text = yield* fs.readFileString(path)
    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ComparisonFileSchema))(text).pipe(
      Effect.mapError((error) => new EvaluationFailed({ message: `${path}: ${error.message}` }))
    )
  }
  const rows = yield* readResults(folder)
  const recovered = recoverAsked(sets, rows)
  if (Result.isFailure(recovered)) {
    return yield* new EvaluationFailed({ message: `${folder} cannot be posted: ${recovered.failure.join("; ")}` })
  }
  const started = Option.fromNullishOr(folderStart(basename(folder))).pipe(Option.flatMap(DateTime.make))
  if (Option.isNone(started)) {
    return yield* new EvaluationFailed({ message: `${folder}'s name does not say when the run started` })
  }
  const commit = yield* gitCommit(repositoryDirectory)
  const now = DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis))
  const file: ComparisonFile = {
    comparisonId: crypto.randomUUID(),
    startedAt: started.value,
    commit,
    repeat: recovered.success.repeat,
    sets: recovered.success.sets,
    configurations: recovered.success.configurations,
    note: `Recovered from results.json on ${now}: the questions as the question files declared them then, and the commit then, not the run's.`
  }
  yield* writeComparisonFile(folder, file)
  yield* Console.log(`${path} written from the run's results: ${file.note ?? ""}`)
  return file
})

/**
 * Posts a finished run's comparison, from its folder's `results.json` and `comparison.json`, to the backend, and lists
 * the answers whose requests the backend has no record of. The backend stores a comparison once, so posting a folder
 * again changes nothing.
 */
export const postFolder = Effect.fn("Posting.postFolder")(function* (
  folder: string,
  sets: ReadonlyArray<LoadedSet>,
  repositoryDirectory: string
) {
  const file = yield* comparisonFileFor(folder, sets, repositoryDirectory)
  const rows = yield* readResults(folder)
  const posted = toPostedComparison(file, checkDefinitions(), rows)
  if (Result.isFailure(posted)) {
    return yield* new EvaluationFailed({
      message: `${folder}: results from providers ${COMPARISON_FILE} does not name: ${posted.failure.join(", ")}`
    })
  }
  const client = yield* BackendClient
  const received = yield* client.evaluations.post({ payload: posted.success }).pipe(
    Effect.catchTag("InvalidComparison", ({ problems }) =>
      Effect.fail(new EvaluationFailed({ message: `The backend refused the comparison: ${problems.join("; ")}` }))
    ),
    Effect.mapError((error) =>
      error instanceof EvaluationFailed
        ? error
        : new EvaluationFailed({ message: `The comparison could not be posted: ${String(error)}` })
    )
  )
  const answers = posted.success.answers
  const passed = answers.filter((answer) => answer.outcome === "passed").length
  yield* Console.log(
    `Posted comparison ${received.comparisonId}: ${String(answers.length)} answers, ${String(passed)} passed`
  )
  for (const requestId of received.unrecordedRequests) {
    const answer = answers.find((each) => each.requestId === requestId)
    yield* Console.log(
      `The backend has no record of request ${requestId}${answer === undefined ? "" : ` (${answer.configuration}, ${answer.questionId})`}, so its answer has no energy estimate`
    )
  }
  return received.comparisonId
})

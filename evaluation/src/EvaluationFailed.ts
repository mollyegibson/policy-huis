import { Schema } from "effect"

/** The command line was wrong, or promptfoo, a results file or a post failed; `message` says which. */
export class EvaluationFailed extends Schema.TaggedError<EvaluationFailed>()("EvaluationFailed", {
  message: Schema.String
}) {}

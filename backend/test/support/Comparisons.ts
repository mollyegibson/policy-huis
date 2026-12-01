import { Schema } from "effect"

import type { PostedAnswer } from "@policyhuis/protocol/EvaluationsApi"
import { PostedComparison } from "@policyhuis/protocol/EvaluationsApi"

export const COMPARISON_ID = "5b0e6a1c-3f1d-4c3e-9a77-2d8f0c1b6e01"
export const OPEN_RUN = "7c2d9e4f-1a2b-4c3d-8e9f-0a1b2c3d4e5f"
export const FRONTIER_RUN = "8d3e0f5a-2b3c-4d4e-9f0a-1b2c3d4e5f60"
export const OPEN_REQUEST = "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b"
export const FRONTIER_REQUEST = "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"

/** A synthetic answer to `sf-test-01` by `configuration`, which passed both checks unless overridden. */
export const answer = (configuration: string, overrides: Partial<PostedAnswer> = {}): PostedAnswer => ({
  configuration,
  questionId: "sf-test-01",
  requestId: null,
  outcome: "passed",
  error: null,
  checks: [
    { check: "completed", pass: true, reason: null },
    { check: "citesFigures", pass: true, reason: null }
  ],
  ...overrides
})

/** A synthetic comparison of one question set, two questions and two checks, with `answers`. */
export const comparison = (
  answers: ReadonlyArray<PostedAnswer>,
  overrides: { repeat?: number; comparisonId?: string; startedAt?: string } = {}
) =>
  Schema.decodeUnknownSync(PostedComparison)({
    comparisonId: overrides.comparisonId ?? COMPARISON_ID,
    startedAt: overrides.startedAt ?? "2026-11-27T16:48:08.000Z",
    commit: "abc123",
    repeat: overrides.repeat ?? 1,
    sets: [
      {
        prefix: "sf",
        city: "San Francisco",
        sha256: "a".repeat(64),
        questions: [
          { id: "sf-test-01", type: "rule", question: "Can my rent go up?" },
          { id: "sf-test-02", type: "decline", question: "Who will win the election?" }
        ]
      }
    ],
    checks: [
      { name: "completed", label: "Answered", failedLabel: "Was cut off", description: "The answer completed." },
      {
        name: "citesFigures",
        label: "Cites its figures",
        failedLabel: "Stated a figure without a source",
        description: "Every figure has a citation."
      }
    ],
    answers
  })

import { Schema } from "effect"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"
import { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

/** Synthetic energy aggregates around a median of `medianWh`; made up, never from CLEER's factors. */
export const energyFixture = (medianWh: number) => ({
  medianWh,
  quartile1Wh: medianWh * 0.8,
  quartile3Wh: medianWh * 1.3,
  medianLowWh: medianWh * 0.9,
  medianHighWh: medianWh * 1.1,
  totalWh: medianWh * 2.2,
  perPassingAnswerWh: medianWh * 2.2,
  answersEstimated: 2,
  answersWithoutCacheSplit: 0,
  cachedInputShare: 0.5,
  histogram: [
    { fromWh: 0, toWh: 0.5, answers: 1 },
    { fromWh: 0.5, toWh: 1, answers: 1 }
  ],
  cleerRelease: "TEST-01",
  cleerModel: "model-a",
  caiecVersion: "TEST-METHOD",
  cacheReadRatio: 0.1
})

/** A synthetic run of `configuration` with `passed` of `answers` passing; every other count is a plain default. */
export const run = (configuration: string, passed: number, answers: number, overrides: Partial<ComparedRun> = {}) => ({
  evaluationRunId:
    configuration === "open_cloud" ? "7c2d9e4f-1a2b-4c3d-8e9f-0a1b2c3d4e5f" : "8d3e0f5a-2b3c-4d4e-9f0a-1b2c3d4e5f60",
  configuration,
  label: configuration === "open_cloud" ? "Larger open model in the cloud" : "Frontier model in the cloud",
  modelId: configuration === "open_cloud" ? "deepseek/deepseek-v4-flash-0731" : "claude-opus-5-5",
  promptVersions: ["v3"],
  modelSettings: [
    configuration === "open_cloud" ? { reasoning: { effort: "none" }, requireFirstLookup: true } : { effort: "low" }
  ],
  answers,
  passed,
  errors: 0,
  checks: [
    { check: "completed", passed: answers, applied: answers },
    { check: "citesFigures", passed, applied: answers }
  ],
  energy: energyFixture(configuration === "open_cloud" ? 0.3 : 0.5),
  ...overrides
})

/** A synthetic comparison of two questions asked of both cloud configurations, which differ on the first. */
export const comparisonFixture = (
  runs: ReadonlyArray<ComparedRun> = [run("open_cloud", 1, 2), run("frontier", 2, 2)]
) =>
  Schema.decodeUnknownSync(LatestComparison)({
    comparisonId: "21c31bef-7b56-4931-8f4d-686a574430da",
    startedAt: "2026-11-27T16:48:08.000Z",
    commit: "abc123",
    repeat: 1,
    sets: [{ prefix: "sf", city: "San Francisco", questionCount: 2 }],
    checks: [
      { name: "completed", label: "Finished its answer", description: "The answer ended normally." },
      { name: "citesFigures", label: "Backs its figures with a source", description: "Every figure is cited." }
    ],
    runs,
    questions: [
      {
        questionId: "sf-rent-02",
        set: "sf",
        type: "rule",
        question: "How often can my rent go up?",
        results: runs.map((each) => ({
          configuration: each.configuration,
          asked: 1,
          passed: 1,
          errors: 0,
          failedChecks: []
        }))
      },
      {
        questionId: "sf-rent-01",
        set: "sf",
        type: "rule + data",
        question: "Can my landlord raise my rent by 10%?",
        results: runs.map((each) =>
          each.configuration === "open_cloud"
            ? { configuration: each.configuration, asked: 1, passed: 0, errors: 0, failedChecks: ["citesFigures"] }
            : { configuration: each.configuration, asked: 1, passed: 1, errors: 0, failedChecks: [] }
        )
      }
    ]
  })

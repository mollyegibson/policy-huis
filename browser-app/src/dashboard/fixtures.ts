import { Schema } from "effect"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"
import { LatestComparison, QuestionDetail } from "@policyhuis/protocol/EvaluationsApi"

/** Synthetic energy figures around a mean of `perAnswerWh` per answer; made up, never from CLEER's factors. */
export const energyFixture = (perAnswerWh: number, range = 0) => ({
  total: { wh: perAnswerWh * 2, lowWh: perAnswerWh * 2 * (1 - range), highWh: perAnswerWh * 2 * (1 + range) },
  perAnswer: { wh: perAnswerWh, lowWh: perAnswerWh * (1 - range), highWh: perAnswerWh * (1 + range) },
  perCorrectAnswer: {
    wh: perAnswerWh * 2,
    lowWh: perAnswerWh * 2 * (1 - range),
    highWh: perAnswerWh * 2 * (1 + range)
  },
  answersEstimated: 2,
  answersWithoutCacheSplit: 0,
  tokensPerAnswer: 1000,
  cachedInputShare: 0.65,
  histogram: [
    { fromWh: 0, toWh: 0.2, answers: 1 },
    { fromWh: 0.2, toWh: 0.4, answers: 1 }
  ],
  cleerRelease: "TEST-01",
  cleerModel: "model-a",
  caiecVersion: "TEST-METHOD",
  cacheReadRatio: 0.1
})

/** A synthetic run of `configuration` with `passed` of `answers` passing. */
export const run = (configuration: string, passed: number, answers: number, overrides: Partial<ComparedRun> = {}) => ({
  configuration,
  label: configuration === "open_cloud" ? "Open Model" : "Frontier Model",
  modelId: configuration === "open_cloud" ? "deepseek/deepseek-v4-flash-0731" : "claude-opus-5-5",
  answers,
  passed,
  errors: 0,
  passRate: answers === 0 ? null : passed / answers,
  energy: configuration === "open_cloud" ? energyFixture(0.14) : energyFixture(0.33, 0.2),
  ...overrides
})

/** A synthetic comparison of two questions asked of both cloud configurations, which differ on the first. */
export const comparisonFixture = (
  runs: ReadonlyArray<ComparedRun> = [run("open_cloud", 1, 2), run("frontier", 2, 2)],
  overrides: Partial<Record<keyof LatestComparison, unknown>> = {}
) =>
  Schema.decodeUnknownSync(LatestComparison)({
    comparisonId: "21c31bef-7b56-4931-8f4d-686a574430da",
    startedAt: "2026-11-27T16:48:08.000Z",
    commit: "abc123",
    repeat: 1,
    questionCount: 2,
    checks: [
      {
        name: "expectedFacts",
        label: "Gave the right facts",
        failedLabel: "Missed a fact it needed",
        description: "Each fact appears."
      }
    ],
    runs,
    versus: {
      candidate: "open_cloud",
      baseline: "frontier",
      perCorrectAnswer: { change: -0.59, low: -0.65, high: -0.48 },
      total: { change: -0.59, low: -0.65, high: -0.48 },
      accuracy: "tied",
      errorDifference: 1,
      baselineTokensRatio: 2.4,
      monthlySavings: [
        { answers: 1000, wh: 360, phoneCharges: 19 },
        { answers: 10000, wh: 3600, phoneCharges: 189 }
      ]
    },
    conditions: [{ name: "Model", values: runs.map((each) => each.modelId), differs: true }],
    warnings: [],
    questions: [
      {
        questionId: "sf-rent-01",
        set: "sf",
        type: "rule + data",
        question: "Can my landlord raise my rent by 10%?",
        results: [
          {
            configuration: "open_cloud",
            verdict: "failed",
            asked: 1,
            passed: 0,
            errors: 0,
            wh: 0.12,
            failures: ["Missed a fact it needed"]
          },
          { configuration: "frontier", verdict: "passed", asked: 1, passed: 1, errors: 0, wh: 0.31, failures: [] }
        ],
        differs: true,
        failedIn: ["open_cloud"],
        errored: false
      },
      {
        questionId: "sf-rent-02",
        set: "sf",
        type: "rule",
        question: "How often can my rent go up?",
        results: [
          { configuration: "open_cloud", verdict: "passed", asked: 1, passed: 1, errors: 0, wh: 0.16, failures: [] },
          { configuration: "frontier", verdict: "passed", asked: 1, passed: 1, errors: 0, wh: 0.35, failures: [] }
        ],
        differs: false,
        failedIn: [],
        errored: false
      }
    ],
    questionTallies: {
      all: 2,
      differ: 1,
      errored: 0,
      failedIn: [
        { configuration: "open_cloud", questions: 1 },
        { configuration: "frontier", questions: 0 }
      ]
    },
    phoneCharge: { wh: 19, source: "Test source", url: "https://example.org" },
    ...overrides
  })

/** A synthetic question's answers: the open model's failed, the frontier model's passed. */
export const questionDetailFixture = () =>
  Schema.decodeUnknownSync(QuestionDetail)({
    questionId: "sf-rent-01",
    question: "Can my landlord raise my rent by 10%?",
    answers: [
      {
        configuration: "open_cloud",
        attempt: 1,
        outcome: "failed",
        wh: 0.12,
        text: "Only by the allowable increase.",
        citations: [],
        error: null,
        checks: [
          {
            check: "expectedFacts",
            pass: false,
            label: "Missed a fact it needed",
            description: "Each fact appears.",
            reason: "Missing: 1.6%"
          }
        ]
      },
      {
        configuration: "frontier",
        attempt: 1,
        outcome: "passed",
        wh: 0.31,
        text: "No: the allowable increase is 1.6%.",
        citations: [],
        error: null,
        checks: [
          {
            check: "expectedFacts",
            pass: true,
            label: "Gave the right facts",
            description: "Each fact appears.",
            reason: null
          }
        ]
      }
    ]
  })

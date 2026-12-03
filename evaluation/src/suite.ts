import { Option, Schema } from "effect"
import type { Assertion, AssertionValueFunction, AssertionValueFunctionContext, TestCase } from "promptfoo"

import type { CheckDefinition } from "@policyhuis/protocol/EvaluationsApi"

import { Answer } from "./Answer.ts"
import {
  calledExpectedTool,
  calledWithArguments,
  citationIdsExact,
  citedExpectedProvisions,
  citesDocument,
  citesNothing,
  completed,
  expectedFacts,
  mentions,
  citesFigures
} from "./checks.ts"
import type { Verdict } from "./checks.ts"
import type { Question } from "./Questions.ts"

/** The names the checks are reported under, as each assertion's promptfoo `metric`. */
export const CHECKS = [
  "completed",
  "calledExpectedTool",
  "calledWithArguments",
  "citedExpectedDocuments",
  "notCitedDocuments",
  "citedExpectedProvisions",
  "citationIdsExact",
  "citesFigures",
  "expectedFacts",
  "mentions",
  "citesNothing"
] as const
export type Check = (typeof CHECKS)[number]

/**
 * How the dashboard names and explains each check, for readers who are not technical: `label` for an answer that
 * passed it, `failedLabel` for one that failed it.
 */
export const CHECK_DEFINITIONS: {
  readonly [C in Check]: { readonly label: string; readonly failedLabel: string; readonly description: string }
} = {
  completed: {
    label: "Finished its answer",
    failedLabel: "Was cut off before it finished",
    description: "The answer ended normally, not cut off by a limit on steps, context or length."
  },
  calledExpectedTool: {
    label: "Looked up the right data",
    failedLabel: "Didn't look up the data it needed",
    description: "The agent consulted one of the data sources this question needs."
  },
  calledWithArguments: {
    label: "Asked for the right thing",
    failedLabel: "Asked for the wrong values",
    description: "A lookup asked for the values this question needs, such as the place or the year."
  },
  citedExpectedDocuments: {
    label: "Cited the right document",
    failedLabel: "Didn't cite the document it needed",
    description: "The answer cites the document this question is answered from."
  },
  notCitedDocuments: {
    label: "Avoided the wrong document",
    failedLabel: "Cited a document that doesn't apply",
    description: "The answer does not cite a document that does not apply to this question."
  },
  citedExpectedProvisions: {
    label: "Cited the right section",
    failedLabel: "Didn't cite the section that answers it",
    description: "The answer cites the section of the law that answers this question, or a part of it."
  },
  citationIdsExact: {
    label: "Cites only sources it was sent, exactly",
    failedLabel: "Cited a source it wasn't sent, or miswrote one",
    description:
      "Every citation in the answer names a source found for this question, written exactly, so the app can show it."
  },
  citesFigures: {
    label: "Backs its figures with a source",
    failedLabel: "Stated a figure without a source",
    description: "An answer that states a figure cites at least one source."
  },
  expectedFacts: {
    label: "Gave the right facts",
    failedLabel: "Missed a fact it needed",
    description: "Each fact the answer must state appears in it, in one of the forms accepted for it."
  },
  mentions: {
    label: "Mentioned what it should",
    failedLabel: "Didn't mention what it should",
    description: "The answer mentions at least one of the words expected for this question."
  },
  citesNothing: {
    label: "Cited nothing, as it should",
    failedLabel: "Cited a source when it should have declined",
    description: "For a question the agent should decline, the answer cites no source."
  }
}

/** Every check, as the comparison posted to the backend defines it. */
export const checkDefinitions = (): ReadonlyArray<CheckDefinition> =>
  CHECKS.map((name) => ({ name, ...CHECK_DEFINITIONS[name] }))

const decodeAnswer = Schema.decodeUnknownOption(Answer)

/** The answer the provider attached to a result, as `metadata.answer`. */
const answerOf = (context: AssertionValueFunctionContext): Option.Option<Answer> =>
  decodeAnswer(context.providerResponse?.metadata?.["answer"])

/** A check of the backend's whole answer, run as a promptfoo `javascript` assertion. */
const answerCheck = (metric: Check, check: (answer: Answer) => Verdict): Assertion => {
  const value: AssertionValueFunction = (_output, context) =>
    Option.match(answerOf(context), {
      onNone: () => ({ pass: false, score: 0, reason: "The result carries no answer from the backend" }),
      onSome: check
    })
  return { type: "javascript", value, metric }
}

/** The promptfoo assertions for one question: three for every question, and the rest from its `expect`. */
export const assertionsFor = (question: Question): ReadonlyArray<Assertion> => {
  const { expect } = question
  const tools = expect.tools ?? []
  const expectedArguments = expect.arguments
  const provisions = expect.provisions
  return [
    answerCheck("completed", completed),
    answerCheck("citationIdsExact", citationIdsExact),
    answerCheck("citesFigures", (answer) => citesFigures(answer, question.question)),
    ...(tools.length > 0 ? [answerCheck("calledExpectedTool", (answer) => calledExpectedTool(answer, tools))] : []),
    ...(expectedArguments === undefined
      ? []
      : [answerCheck("calledWithArguments", (answer) => calledWithArguments(answer, tools, expectedArguments))]),
    ...(expect.documents ?? []).map((documentId) =>
      answerCheck("citedExpectedDocuments", (answer) =>
        citesDocument(answer, documentId)
          ? { pass: true, score: 1, reason: `Cited ${documentId}` }
          : { pass: false, score: 0, reason: `Did not cite ${documentId}` }
      )
    ),
    ...(expect.notDocuments ?? []).map((documentId) =>
      answerCheck("notCitedDocuments", (answer) =>
        citesDocument(answer, documentId)
          ? { pass: false, score: 0, reason: `Cited ${documentId}` }
          : { pass: true, score: 1, reason: `Did not cite ${documentId}` }
      )
    ),
    ...(provisions === undefined
      ? []
      : [
          answerCheck("citedExpectedProvisions", (answer) =>
            citedExpectedProvisions(answer, provisions.document, provisions.any)
          )
        ]),
    ...(expect.facts === undefined
      ? []
      : [
          answerCheck("expectedFacts", (answer) =>
            expectedFacts(
              answer,
              (expect.facts ?? []).map((fact) => fact.any)
            )
          )
        ]),
    ...(expect.mentions === undefined
      ? []
      : [answerCheck("mentions", (answer) => mentions(answer, expect.mentions ?? []))]),
    ...(expect.citesNothing === true ? [answerCheck("citesNothing", citesNothing)] : [])
  ]
}

/**
 * One promptfoo test per question; the prompt template is `{{question}}`. `cities` are the backend's keys for the
 * cities the question is about, its question file's prefix, comma-separated in `vars.cities` since promptfoo expands a
 * list in `vars` into one test per item.
 */
export const testCaseFor = (question: Question, cities: ReadonlyArray<string>): TestCase => ({
  description: `${question.id}: ${question.question}`,
  vars: { id: question.id, question: question.question, cities: cities.join(",") },
  assert: [...assertionsFor(question)]
})

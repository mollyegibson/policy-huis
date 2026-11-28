import { Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material"

import type {
  CheckDefinition,
  ComparedQuestion,
  ComparedRun,
  QuestionRunResult
} from "@policyhuis/protocol/EvaluationsApi"

import { checkLabel, orderQuestions, verdictOf } from "./comparison.ts"

/** One model's result on a question, as a symbol and words, never colour alone. */
const Verdict = ({
  result,
  checks
}: {
  readonly result: QuestionRunResult | undefined
  readonly checks: ReadonlyArray<CheckDefinition>
}) => {
  if (result === undefined) return <Typography variant="body2">Not asked</Typography>
  const verdict = verdictOf(result)
  const failed = result.failedChecks.map((name) => checkLabel(checks, name)).join(", ")
  switch (verdict) {
    case "passed":
      return (
        <Typography variant="body2" color="success.main">
          ✓ Passed
        </Typography>
      )
    case "error":
      return (
        <Typography variant="body2" color="warning.main">
          ! No answer (error)
        </Typography>
      )
    case "failed":
    case "mixed":
      return (
        <>
          <Typography variant="body2" color="error.main">
            ✗ {verdict === "failed" ? "Failed" : `${String(result.passed)} of ${String(result.asked)} passed`}
          </Typography>
          {failed !== "" && (
            <Typography variant="caption" color="text.secondary">
              {failed}
            </Typography>
          )}
        </>
      )
  }
}

/** Every question, with each model's result; the questions where the models' results differ come first. */
export const QuestionsTable = ({
  questions,
  runs,
  checks
}: {
  readonly questions: ReadonlyArray<ComparedQuestion>
  readonly runs: ReadonlyArray<ComparedRun>
  readonly checks: ReadonlyArray<CheckDefinition>
}) => {
  const ordered = orderQuestions(questions)
  return (
    <>
      <Typography variant="h6" component="h3">
        Question by question
      </Typography>
      <Table size="small" aria-label="Question by question">
        <TableHead>
          <TableRow>
            <TableCell>Question</TableCell>
            {runs.map((run) => (
              <TableCell key={run.configuration}>{run.label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {ordered.map((question) => (
            <TableRow key={question.questionId}>
              <TableCell sx={{ maxWidth: 420 }}>
                <Typography variant="body2">{question.question}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {question.questionId}
                </Typography>
              </TableCell>
              {runs.map((run) => (
                <TableCell key={run.configuration}>
                  <Verdict
                    result={question.results.find((result) => result.configuration === run.configuration)}
                    checks={checks}
                  />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}

import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown"
import KeyboardArrowUp from "@mui/icons-material/KeyboardArrowUp"
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography
} from "@mui/material"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Fragment, useState } from "react"

import type { ComparedQuestion, ComparedRun, LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { AnswerColumns } from "./AnswerColumns.tsx"
import { CARD_SX } from "./HeadlineCards.tsx"
import { shortName } from "./comparison.ts"
import { questionAtom } from "./questionAtom.ts"
import { Verdict } from "./Verdict.tsx"

/** Which questions the table lists: those whose results differ, those one run failed, those with errors, or all. */
type Filter = "differ" | "errored" | "all" | { readonly failedIn: string }

const filterKey = (filter: Filter) => (typeof filter === "string" ? filter : `failed:${filter.failedIn}`)

const matches = (question: ComparedQuestion, filter: Filter): boolean => {
  if (filter === "all") return true
  if (filter === "differ") return question.differs
  if (filter === "errored") return question.errored
  return question.failedIn.includes(filter.failedIn)
}

/** A question's answers, fetched when its row is first opened. */
const QuestionAnswers = ({
  comparisonId,
  questionId,
  runs
}: {
  readonly comparisonId: string
  readonly questionId: string
  readonly runs: ReadonlyArray<ComparedRun>
}) => {
  const result = useAtomValue(questionAtom(comparisonId)(questionId))
  if (AsyncResult.isSuccess(result)) return <AnswerColumns detail={result.value} runs={runs} />
  if (AsyncResult.isFailure(result)) return <Alert severity="error">This question's answers could not be loaded.</Alert>
  return <CircularProgress size={24} aria-label="Loading the answers" />
}

/** Every question the comparison asked, filtered, each row opening onto both models' full answers. */
export const QuestionByQuestion = ({ comparison }: { readonly comparison: LatestComparison }) => {
  const { runs, questions, questionTallies: tallies } = comparison
  const [shown, show] = useState(false)
  const [filter, choose] = useState<Filter>(tallies.differ > 0 ? "differ" : "all")
  const [opened, open] = useState<ReadonlySet<string>>(new Set())
  const toggle = (questionId: string) => {
    open((current) => {
      const next = new Set(current)
      if (next.has(questionId)) next.delete(questionId)
      else next.add(questionId)
      return next
    })
  }
  const filters: ReadonlyArray<{ readonly filter: Filter; readonly label: string; readonly count: number }> = [
    { filter: "differ", label: "Differ", count: tallies.differ },
    ...tallies.failedIn.map(({ configuration, questions: count }) => {
      const run = runs.find((each) => each.configuration === configuration)
      return {
        filter: { failedIn: configuration },
        label: `${run === undefined ? configuration : shortName(run)} failed`,
        count
      }
    }),
    { filter: "errored", label: "Errors", count: tallies.errored },
    { filter: "all", label: "All", count: tallies.all }
  ]
  const listed = questions.filter((question) => matches(question, filter))
  return (
    <Paper variant="outlined" sx={{ ...CARD_SX, px: 0 }}>
      <Stack direction="row" spacing={2} sx={{ px: 3, justifyContent: "space-between", alignItems: "center" }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: "baseline" }}>
          <Typography variant="overline" color="text.secondary">
            Question by question
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {tallies.differ} of {tallies.all} differ
          </Typography>
        </Stack>
        <Button
          variant="outlined"
          size="small"
          endIcon={shown ? <KeyboardArrowUp /> : <KeyboardArrowDown />}
          onClick={() => {
            show(!shown)
          }}
        >
          {shown ? "Hide" : "Show"}
        </Button>
      </Stack>
      <Collapse in={shown} unmountOnExit>
        <Stack direction="row" sx={{ px: 3, pt: 2, pb: 1, flexWrap: "wrap", gap: 1 }}>
          {filters.map((each) => {
            const selected = filterKey(each.filter) === filterKey(filter)
            return (
              <Chip
                key={filterKey(each.filter)}
                label={`${each.label} ${String(each.count)}`}
                color={selected ? "primary" : "default"}
                variant={selected ? "filled" : "outlined"}
                onClick={() => {
                  choose(each.filter)
                }}
              />
            )
          })}
        </Stack>
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small" aria-label="Question by question">
            <TableHead>
              <TableRow>
                <TableCell sx={{ pl: 3 }}>Question</TableCell>
                {runs.map((run) => (
                  <TableCell key={run.configuration}>{shortName(run)}</TableCell>
                ))}
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {listed.map((question) => {
                const isOpen = opened.has(question.questionId)
                return (
                  <Fragment key={question.questionId}>
                    <TableRow
                      hover
                      onClick={() => {
                        toggle(question.questionId)
                      }}
                      sx={{ cursor: "pointer", "& > td": { borderBottom: isOpen ? "none" : undefined } }}
                    >
                      <TableCell sx={{ pl: 3 }}>
                        <Typography variant="body2">{question.question}</Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: "monospace" }}>
                          {question.questionId}
                        </Typography>
                      </TableCell>
                      {runs.map((run) => {
                        const result = question.results.find((each) => each.configuration === run.configuration)
                        return (
                          <TableCell key={run.configuration} sx={{ minWidth: 170 }}>
                            {result === undefined ? (
                              "—"
                            ) : (
                              <>
                                <Verdict
                                  verdict={result.verdict}
                                  wh={result.wh}
                                  attempts={{ passed: result.passed, asked: result.asked }}
                                />
                                {result.failures.map((failure) => (
                                  <Typography
                                    key={failure}
                                    variant="caption"
                                    color="text.secondary"
                                    component="div"
                                    sx={{ pl: 3.5 }}
                                  >
                                    {failure}
                                  </Typography>
                                ))}
                              </>
                            )}
                          </TableCell>
                        )
                      })}
                      <TableCell sx={{ pr: 3 }}>
                        <IconButton size="small" aria-label={isOpen ? "Close the answers" : "Open the answers"}>
                          {isOpen ? <KeyboardArrowUp /> : <KeyboardArrowDown />}
                        </IconButton>
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow>
                        <TableCell colSpan={runs.length + 2} sx={{ px: 3, pb: 2, bgcolor: "action.hover" }}>
                          <QuestionAnswers
                            comparisonId={comparison.comparisonId}
                            questionId={question.questionId}
                            runs={runs}
                          />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </Box>
      </Collapse>
    </Paper>
  )
}

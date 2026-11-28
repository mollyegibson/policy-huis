import CancelOutlined from "@mui/icons-material/CancelOutlined"
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutlineOutlined"
import { Box, Divider, Paper, Stack, Typography } from "@mui/material"

import type { Citation } from "@policyhuis/protocol/Citation"
import type { AnswerDetail, ComparedRun, QuestionDetail } from "@policyhuis/protocol/EvaluationsApi"

import { Answer } from "../components/Answer.tsx"
import { Sources } from "../components/Sources.tsx"
import { configurationColor, modelName, shortName } from "./comparison.ts"
import { Verdict } from "./Verdict.tsx"

const citationMap = (citations: ReadonlyArray<Citation>): ReadonlyMap<string, Citation> =>
  new Map(citations.map((citation) => [citation.citationId, citation]))

const AnswerCard = ({
  answer,
  run,
  index
}: {
  readonly answer: AnswerDetail
  readonly run?: ComparedRun
  readonly index: number
}) => {
  const citations = citationMap(answer.citations)
  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, borderRadius: 2, borderTop: 3, borderTopColor: configurationColor(answer.configuration, index) }}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">
            {run === undefined ? answer.configuration : `${shortName(run)} · ${modelName(run.modelId)}`}
            {answer.attempt > 1 && ` · attempt ${String(answer.attempt)}`}
          </Typography>
          <Verdict verdict={answer.outcome} wh={answer.wh} />
        </Stack>
        {answer.error !== null && (
          <Typography variant="body2" color="warning.dark">
            {answer.error}
          </Typography>
        )}
        {answer.text !== null && answer.text !== "" && (
          <Box sx={{ fontSize: "0.9rem" }}>
            <Answer answer={answer.text} citations={citations} />
            <Sources answer={answer.text} citations={citations} />
          </Box>
        )}
        {answer.text === null && answer.error === null && (
          <Typography variant="body2" color="text.secondary">
            The backend has no record of this answer's text.
          </Typography>
        )}
        {answer.checks.length > 0 && (
          <>
            <Divider />
            <Typography variant="overline" color="text.secondary">
              Checks
            </Typography>
            <Stack spacing={0.75}>
              {answer.checks.map((check) => (
                <Stack key={check.check} direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                  {check.pass ? (
                    <CheckCircleOutline fontSize="small" sx={{ color: "success.dark" }} />
                  ) : (
                    <CancelOutlined fontSize="small" sx={{ color: "error.main" }} />
                  )}
                  <Box>
                    <Typography variant="body2" title={check.description}>
                      {check.label}
                    </Typography>
                    {!check.pass && check.reason !== null && (
                      <Typography variant="caption" color="text.secondary">
                        {check.reason}
                      </Typography>
                    )}
                  </Box>
                </Stack>
              ))}
            </Stack>
          </>
        )}
      </Stack>
    </Paper>
  )
}

/** A question's answers side by side, one column per answer, each with its text, sources and checks. */
export const AnswerColumns = ({
  detail,
  runs
}: {
  readonly detail: QuestionDetail
  readonly runs: ReadonlyArray<ComparedRun>
}) => (
  <Box
    sx={{
      display: "grid",
      gap: 2,
      gridTemplateColumns: { xs: "1fr", md: `repeat(${String(Math.max(1, Math.min(detail.answers.length, 2)))}, 1fr)` }
    }}
  >
    {detail.answers.map((answer) => {
      const index = runs.findIndex((run) => run.configuration === answer.configuration)
      return (
        <AnswerCard
          key={`${answer.configuration}-${String(answer.attempt)}`}
          answer={answer}
          index={index}
          {...(index === -1 ? {} : { run: runs[index] })}
        />
      )
    })}
  </Box>
)

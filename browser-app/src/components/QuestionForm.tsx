import { Button, Stack, TextField } from "@mui/material"
import type { ReactNode, SubmitEvent } from "react"

import { MAX_QUESTION_LENGTH, useQuestionDraft } from "../questions/useQuestionDraft.ts"

interface QuestionFormProps {
  readonly streaming: boolean
  /** Whether a question can be asked now; false until the cities to ask about are known. */
  readonly canAsk: boolean
  /** The question box's label, such as "Ask about housing in San Francisco". */
  readonly label: string
  readonly onAsk: (question: string) => void
  readonly onStop: () => void
  /** Shown beside the Ask button: the city and model choices. */
  readonly beside?: ReactNode
}

/** The question box, with Ask, which becomes Stop while an answer streams. */
export const QuestionForm = ({ streaming, canAsk, label, onAsk, onStop, beside }: QuestionFormProps) => {
  const { draft, question, valid, change } = useQuestionDraft()

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (streaming) onStop()
    else if (valid && canAsk) onAsk(question)
  }

  return (
    <Stack component="form" spacing={1} onSubmit={submit}>
      <TextField
        label={label}
        multiline
        minRows={2}
        value={draft}
        onChange={(event) => {
          change(event.target.value)
        }}
        error={question.length > MAX_QUESTION_LENGTH}
        helperText={`${String(question.length)} / ${String(MAX_QUESTION_LENGTH)}`}
      />
      <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>{beside}</div>
        <Button
          type="submit"
          variant="contained"
          color={streaming ? "inherit" : "primary"}
          disabled={!streaming && !(valid && canAsk)}
        >
          {streaming ? "Stop" : "Ask"}
        </Button>
      </Stack>
    </Stack>
  )
}

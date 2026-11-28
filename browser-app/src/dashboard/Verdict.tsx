import CancelOutlined from "@mui/icons-material/CancelOutlined"
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutlineOutlined"
import WarningAmberOutlined from "@mui/icons-material/WarningAmberOutlined"
import { Stack, Typography } from "@mui/material"

import type { QuestionVerdict } from "@policyhuis/protocol/EvaluationsApi"

import { formatWh } from "./comparison.ts"

const STYLE: Readonly<
  Record<QuestionVerdict, { readonly icon: typeof CheckCircleOutline; readonly color: string; readonly text: string }>
> = {
  passed: { icon: CheckCircleOutline, color: "success.dark", text: "Passed" },
  failed: { icon: CancelOutlined, color: "error.main", text: "Failed" },
  error: { icon: WarningAmberOutlined, color: "warning.dark", text: "No answer (error)" },
  mixed: { icon: WarningAmberOutlined, color: "warning.dark", text: "Mixed" }
}

interface VerdictProps {
  readonly verdict: QuestionVerdict
  readonly wh: number | null
  /** For a mixed verdict, how many attempts passed of how many asked. */
  readonly attempts?: { readonly passed: number; readonly asked: number }
}

/** How an answer or a question's attempts ended, with an icon, and the energy beside it. */
export const Verdict = ({ verdict, wh, attempts }: VerdictProps) => {
  const { icon: Icon, color, text } = STYLE[verdict]
  const label =
    verdict === "mixed" && attempts !== undefined
      ? `Passed ${String(attempts.passed)} of ${String(attempts.asked)}`
      : text
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
      <Icon fontSize="small" sx={{ color }} />
      <Typography variant="body2" sx={{ fontWeight: 600, color: verdict === "passed" ? "text.primary" : color }}>
        {label}
      </Typography>
      {wh !== null && (
        <Typography variant="caption" color="text.secondary">
          · {formatWh(wh)}
        </Typography>
      )}
    </Stack>
  )
}

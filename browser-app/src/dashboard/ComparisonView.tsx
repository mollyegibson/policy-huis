import { Alert, Stack } from "@mui/material"

import type { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { EnergyAttribution } from "./EnergyAttribution.tsx"
import { EnergyHistogram } from "./EnergyHistogram.tsx"
import { HeadlineCards } from "./HeadlineCards.tsx"
import { QuestionByQuestion } from "./QuestionByQuestion.tsx"
import { SideBySide } from "./SideBySide.tsx"

/** The latest comparison: its warnings, the headline, both runs side by side, the energy's spread, each question. */
export const ComparisonView = ({ comparison }: { readonly comparison: LatestComparison }) => (
  <Stack spacing={2}>
    {comparison.warnings.map((warning) => (
      <Alert key={warning.text} severity={warning.severity}>
        {warning.text}
      </Alert>
    ))}
    <HeadlineCards comparison={comparison} />
    <SideBySide comparison={comparison} />
    <EnergyHistogram runs={comparison.runs} />
    <QuestionByQuestion comparison={comparison} />
    <EnergyAttribution runs={comparison.runs} />
  </Stack>
)

import { Alert, Divider, Stack } from "@mui/material"

import type { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { AccuracyChart } from "./AccuracyChart.tsx"
import { ChecksChart } from "./ChecksChart.tsx"
import { warningsFor } from "./comparison.ts"
import { Conditions } from "./Conditions.tsx"
import { EnergyChart } from "./EnergyChart.tsx"
import { EnergyHistogram } from "./EnergyHistogram.tsx"
import { EnergyAttribution } from "./EnergyAttribution.tsx"
import { HeadlineCards } from "./HeadlineCards.tsx"
import { QuestionsTable } from "./QuestionsTable.tsx"

/**
 * The latest comparison: its warnings, each model's energy and accuracy, the energy in detail, then accuracy, each check,
 * each question, the conditions, and the energy figures' attribution.
 */
export const ComparisonView = ({ comparison }: { readonly comparison: LatestComparison }) => (
  <Stack spacing={4}>
    {warningsFor(comparison).map((warning) => (
      <Alert key={warning.text} severity={warning.severity}>
        {warning.text}
      </Alert>
    ))}
    <HeadlineCards runs={comparison.runs} />
    <Stack spacing={1}>
      <EnergyChart runs={comparison.runs} />
    </Stack>
    <Stack spacing={1}>
      <EnergyHistogram runs={comparison.runs} />
    </Stack>
    <Stack spacing={1}>
      <AccuracyChart runs={comparison.runs} />
    </Stack>
    <Stack spacing={1}>
      <ChecksChart checks={comparison.checks} runs={comparison.runs} />
    </Stack>
    <Stack spacing={1}>
      <QuestionsTable questions={comparison.questions} runs={comparison.runs} checks={comparison.checks} />
    </Stack>
    <Stack spacing={1}>
      <Conditions runs={comparison.runs} />
    </Stack>
    <Divider />
    <EnergyAttribution runs={comparison.runs} />
  </Stack>
)

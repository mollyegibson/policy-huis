import { Box, Chip, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material"
import { useState } from "react"

import type { ComparedRun, LatestComparison, MonthlySaving, Versus } from "@policyhuis/protocol/EvaluationsApi"

import {
  compactCount,
  configurationColor,
  energyParts,
  fullCount,
  percent,
  shortName,
  signedPercent
} from "./comparison.ts"

export const CARD_SX = { borderRadius: 4, p: 3 } as const

/** The range of a change, the end nearer no change first, such as "−48% to −65%". */
const rangeText = ({ change, low, high }: NonNullable<Versus["perCorrectAnswer"]>) => {
  const [from, to] = change < 0 ? [high, low] : [low, high]
  return `${signedPercent(from)} to ${signedPercent(to)}`
}

const EnergyCard = ({ versus, candidate, baseline }: Pair) => {
  const change = versus.perCorrectAnswer
  if (change === null) return null
  return (
    <Paper elevation={0} sx={{ ...CARD_SX, bgcolor: configurationColor(candidate.configuration, 0), color: "#fff" }}>
      <Typography variant="overline">Energy per correct answer</Typography>
      <Typography variant="h2" component="p" sx={{ fontWeight: 700 }}>
        {signedPercent(change.change)}
      </Typography>
      <Typography variant="body2">
        {shortName(candidate)} vs {shortName(baseline).toLowerCase()}
        {change.low !== change.high && ` · range ${rangeText(change)}`}
      </Typography>
    </Paper>
  )
}

const ACCURACY_CHIP: Readonly<Record<NonNullable<Versus["accuracy"]>, (pair: Pair) => string>> = {
  tied: () => "Statistically tied",
  "candidate-ahead": ({ candidate }) => `${shortName(candidate)} ahead`,
  "baseline-ahead": ({ baseline }) => `${shortName(baseline)} ahead`
}

const AccuracyCard = (pair: Pair) => {
  const { versus, candidate, baseline } = pair
  if (candidate.passRate === null || baseline.passRate === null) return null
  return (
    <Paper variant="outlined" sx={CARD_SX}>
      <Typography variant="overline" color="text.secondary">
        Passed every check
      </Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
        <Typography
          variant="h3"
          component="p"
          sx={{ fontWeight: 700, color: configurationColor(candidate.configuration, 0) }}
        >
          {percent(candidate.passRate)}
        </Typography>
        <Typography variant="h6" component="p" color="text.secondary">
          vs {percent(baseline.passRate)}
        </Typography>
      </Stack>
      {versus.accuracy !== null && <Chip size="small" label={ACCURACY_CHIP[versus.accuracy](pair)} />}
    </Paper>
  )
}

const SavingsCard = ({ savings }: { readonly savings: ReadonlyArray<MonthlySaving> }) => {
  const [chosen, choose] = useState(() => savings.find((saving) => saving.answers === 10_000)?.answers)
  const saving = savings.find((each) => each.answers === chosen) ?? savings[0]
  if (saving === undefined) return null
  const { value, unit } = energyParts(saving.wh)
  return (
    <Paper variant="outlined" sx={CARD_SX}>
      <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="overline" color="text.secondary">
          {saving.wh < 0 ? "Extra per month" : "Saved per month"}
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={saving.answers}
          onChange={(_, answers: number | null) => {
            if (answers !== null) choose(answers)
          }}
          aria-label="Answers per month"
        >
          {savings.map((each) => (
            <ToggleButton key={each.answers} value={each.answers}>
              {compactCount(each.answers)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
        <Typography variant="h3" component="p" sx={{ fontWeight: 700 }}>
          {value}
        </Typography>
        <Typography variant="h6" component="p" color="text.secondary">
          {unit}
        </Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        ≈ {fullCount(Math.abs(saving.phoneCharges))} phone charges · at {fullCount(saving.answers)} answers/mo
      </Typography>
    </Paper>
  )
}

interface Pair {
  readonly versus: Versus
  readonly candidate: ComparedRun
  readonly baseline: ComparedRun
}

/** The candidate's energy per correct answer, both runs' accuracy, and what the candidate saves in a month. */
export const HeadlineCards = ({ comparison }: { readonly comparison: LatestComparison }) => {
  const versus = comparison.versus
  const candidate = comparison.runs.find((run) => run.configuration === versus?.candidate)
  const baseline = comparison.runs.find((run) => run.configuration === versus?.baseline)
  if (versus === null || candidate === undefined || baseline === undefined) return null
  const pair = { versus, candidate, baseline }
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr 1.2fr" } }}>
      <EnergyCard {...pair} />
      <AccuracyCard {...pair} />
      {versus.monthlySavings.length > 0 && <SavingsCard savings={versus.monthlySavings} />}
    </Box>
  )
}

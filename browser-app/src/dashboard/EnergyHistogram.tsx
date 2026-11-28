import { Paper, Typography } from "@mui/material"
import { BarChart } from "@mui/x-charts/BarChart"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { CARD_SX } from "./HeadlineCards.tsx"
import { binLabel, configurationColor, shortName } from "./comparison.ts"

/** How many of each model's answers used how much energy, in bins every model shares. */
export const EnergyHistogram = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const estimated = runs.flatMap((run, index) =>
    run.energy === null ? [] : [{ run, energy: run.energy, color: configurationColor(run.configuration, index) }]
  )
  const [first] = estimated
  if (first === undefined) return null
  return (
    <Paper variant="outlined" sx={CARD_SX}>
      <Typography variant="overline" color="text.secondary">
        Energy per answer · distribution
      </Typography>
      <BarChart
        height={280}
        borderRadius={4}
        xAxis={[
          {
            scaleType: "band",
            data: first.energy.histogram.map((bin) => binLabel(bin.fromWh, bin.toWh)),
            label: "Wh per answer",
            tickLabelStyle: { fontSize: 11 }
          }
        ]}
        yAxis={[{ position: "none" }]}
        slotProps={{ legend: { position: { vertical: "top", horizontal: "end" } } }}
        series={estimated.map(({ run, energy, color }) => ({
          label: shortName(run),
          color,
          data: energy.histogram.map((bin) => bin.answers),
          valueFormatter: (value: number | null) => `${String(value ?? 0)} answers`
        }))}
      />
    </Paper>
  )
}

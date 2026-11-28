import { Typography } from "@mui/material"
import { BarChart } from "@mui/x-charts/BarChart"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { configurationColor, formatWh } from "./comparison.ts"

const range = (from: number, to: number) => `${formatWh(from).replace(" Wh", "")}–${formatWh(to)}`

/**
 * How many of each model's answers used how much energy, in bins every model shares, so the long answers that pull
 * a total above the median show.
 */
export const EnergyHistogram = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const estimated = runs.flatMap((run, index) =>
    run.energy === null ? [] : [{ run, energy: run.energy, color: configurationColor(run.configuration, index) }]
  )
  const [first] = estimated
  if (first === undefined) return null
  const bins = first.energy.histogram.map((bin) => range(bin.fromWh, bin.toWh))
  return (
    <>
      <Typography variant="h6" component="h3">
        How the energy is spread across answers
      </Typography>
      <BarChart
        height={320}
        borderRadius={4}
        xAxis={[{ scaleType: "band", data: bins, label: "Energy per answer", tickLabelStyle: { fontSize: 11 } }]}
        yAxis={[{ label: "Answers", tickMinStep: 1 }]}
        series={estimated.map(({ run, energy, color }) => ({
          label: run.label,
          color,
          data: energy.histogram.map((bin) => bin.answers),
          valueFormatter: (value: number | null) => `${String(value ?? 0)} answers`
        }))}
      />
    </>
  )
}

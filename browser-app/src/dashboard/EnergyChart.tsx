import { Typography } from "@mui/material"
import { BarChart } from "@mui/x-charts/BarChart"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { configurationColor, formatWh } from "./comparison.ts"

/** Each estimated model's energy for the median answer and per correct answer, as horizontal bars. */
export const EnergyChart = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const estimated = runs.flatMap((run, index) =>
    run.energy === null ? [] : [{ run, energy: run.energy, color: configurationColor(run.configuration, index) }]
  )
  if (estimated.length === 0) return null
  const measures = ["Median answer", "Per correct answer"]
  return (
    <>
      <Typography variant="h6" component="h3">
        Energy per answer
      </Typography>
      <BarChart
        layout="horizontal"
        height={80 + 44 * measures.length * estimated.length}
        borderRadius={4}
        margin={{ left: 8, right: 48 }}
        yAxis={[{ scaleType: "band", data: measures, width: 160 }]}
        xAxis={[{ min: 0, valueFormatter: (value: number) => formatWh(value) }]}
        series={estimated.map(({ run, energy, color }) => ({
          label: run.label,
          color,
          data: [energy.medianWh, energy.perPassingAnswerWh],
          barLabel: (item: { value: number | null }) => (item.value === null ? null : formatWh(item.value)),
          valueFormatter: (value: number | null) => (value === null ? "None passed" : formatWh(value))
        }))}
      />
    </>
  )
}

import { Typography } from "@mui/material"
import { BarChart } from "@mui/x-charts/BarChart"

import type { CheckDefinition, ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { configurationColor, percent } from "./comparison.ts"

/**
 * Each check's pass rate, one bar per model, for the checks that applied to some answer; hovering a bar shows the passes
 * out of the answers it applied to.
 */
export const ChecksChart = ({
  checks,
  runs
}: {
  readonly checks: ReadonlyArray<CheckDefinition>
  readonly runs: ReadonlyArray<ComparedRun>
}) => {
  const applied = checks.filter((check) => runs.some((run) => run.checks.some((tally) => tally.check === check.name)))
  const tallyOf = (run: ComparedRun, check: string) => run.checks.find((tally) => tally.check === check)
  return (
    <>
      <Typography variant="h6" component="h3">
        Each check
      </Typography>
      <BarChart
        layout="horizontal"
        height={80 + applied.length * (20 + 18 * runs.length)}
        borderRadius={4}
        margin={{ left: 8, right: 24 }}
        yAxis={[{ scaleType: "band", data: applied.map((check) => check.label), width: 260 }]}
        xAxis={[{ min: 0, max: 100, valueFormatter: (value: number) => `${String(value)}%` }]}
        series={runs.map((run, index) => ({
          label: run.label,
          color: configurationColor(run.configuration, index),
          data: applied.map((check) => {
            const tally = tallyOf(run, check.name)
            return tally === undefined || tally.applied === 0
              ? null
              : Math.round((tally.passed / tally.applied) * 1000) / 10
          }),
          valueFormatter: (value: number | null, { dataIndex }: { dataIndex: number }) => {
            const check = applied[dataIndex]
            const tally = check === undefined ? undefined : tallyOf(run, check.name)
            return value === null || tally === undefined
              ? "Did not apply"
              : `${String(tally.passed)} of ${String(tally.applied)} (${percent(tally.passed / tally.applied)})`
          }
        }))}
      />
    </>
  )
}

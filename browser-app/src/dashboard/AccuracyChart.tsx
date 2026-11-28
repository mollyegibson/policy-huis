import { Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material"
import { BarChart } from "@mui/x-charts/BarChart"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { configurationColor, passRate, percent } from "./comparison.ts"

/**
 * The share of each model's answers that passed every check, as horizontal bars on a 0–100% scale, with the counts
 * beneath it.
 */
export const AccuracyChart = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const rates = runs.map(passRate)
  return (
    <>
      <Typography variant="h6" component="h3">
        Answers that passed every check
      </Typography>
      <BarChart
        layout="horizontal"
        height={80 + 56 * runs.length}
        borderRadius={4}
        hideLegend
        margin={{ left: 8, right: 24 }}
        yAxis={[
          {
            scaleType: "band",
            data: runs.map((run) => run.label),
            width: 200,
            colorMap: {
              type: "ordinal",
              values: runs.map((run) => run.label),
              colors: runs.map((run, index) => configurationColor(run.configuration, index))
            }
          }
        ]}
        xAxis={[{ min: 0, max: 100, valueFormatter: (value: number) => `${String(value)}%` }]}
        series={[
          {
            data: rates.map((rate) => (rate === null ? null : Math.round(rate * 1000) / 10)),
            barLabel: (item) => (item.value === null ? null : `${String(Math.round(item.value))}%`),
            valueFormatter: (value, { dataIndex }) => {
              const run = runs[dataIndex]
              return value === null || run === undefined
                ? "No answers"
                : `${String(run.passed)} of ${String(run.answers)} passed every check`
            }
          }
        ]}
      />
      <Table size="small" aria-label="Answers that passed every check">
        <TableHead>
          <TableRow>
            <TableCell>Model</TableCell>
            <TableCell align="right">Passed every check</TableCell>
            <TableCell align="right">Share</TableCell>
            <TableCell align="right">Errors</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {runs.map((run, index) => {
            const rate = rates[index]
            return (
              <TableRow key={run.configuration}>
                <TableCell>{run.label}</TableCell>
                <TableCell align="right">
                  {run.passed} of {run.answers}
                </TableCell>
                <TableCell align="right">{rate === null || rate === undefined ? "—" : percent(rate)}</TableCell>
                <TableCell align="right">{run.errors}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </>
  )
}

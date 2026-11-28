import { Box, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material"
import type { ReactNode } from "react"

import type { ComparedRun, EnergyRange, LatestComparison, Versus } from "@policyhuis/protocol/EvaluationsApi"

import { CARD_SX } from "./HeadlineCards.tsx"
import {
  configurationColor,
  formatWh,
  modelName,
  percent,
  ratio,
  shortName,
  signedCount,
  signedPercent
} from "./comparison.ts"

const NONE = "—"

/** A bar the length of `range` out of `max`, with its range shaded when it has one. */
const RangeBar = ({
  range,
  max,
  color
}: {
  readonly range: EnergyRange
  readonly max: number
  readonly color: string
}) => (
  <Box sx={{ position: "relative", height: 6, mt: 0.75, borderRadius: 3, bgcolor: "action.hover" }}>
    {range.lowWh !== range.highWh && (
      <Box
        sx={{
          position: "absolute",
          height: "100%",
          borderRadius: 3,
          left: `${String((range.lowWh / max) * 100)}%`,
          width: `${String(((range.highWh - range.lowWh) / max) * 100)}%`,
          bgcolor: color,
          opacity: 0.3
        }}
      />
    )}
    <Box
      sx={{
        position: "absolute",
        height: "100%",
        borderRadius: 3,
        width: `${String((range.wh / max) * 100)}%`,
        bgcolor: color
      }}
    />
  </Box>
)

const withRange = (range: EnergyRange) =>
  range.lowWh === range.highWh
    ? formatWh(range.wh)
    : `${formatWh(range.wh)} (${formatWh(range.lowWh).replace(" Wh", "")}–${formatWh(range.highWh).replace(" Wh", "")})`

/** A change in energy, in the reading colour for less energy. */
const EnergyDelta = ({ change }: { readonly change: Versus["total"] }) =>
  change === null ? (
    NONE
  ) : (
    <Typography variant="body2" sx={{ fontWeight: 600, color: change.change < 0 ? "success.dark" : "text.primary" }}>
      {signedPercent(change.change)}
    </Typography>
  )

interface Row {
  readonly metric: string
  readonly value: (run: ComparedRun, index: number) => ReactNode
  readonly delta: ReactNode
}

/** Each run's figures in a column, with how the candidate differs from its baseline. */
export const SideBySide = ({ comparison }: { readonly comparison: LatestComparison }) => {
  const { runs, versus } = comparison
  const maxPerCorrect = Math.max(0, ...runs.map((run) => run.energy?.perCorrectAnswer?.highWh ?? 0))
  const tokensRelative = (run: ComparedRun) => {
    if (versus === null || run.energy === null) return NONE
    if (run.configuration === versus.candidate) return ratio(1)
    if (run.configuration === versus.baseline && versus.baselineTokensRatio !== null)
      return ratio(versus.baselineTokensRatio)
    return NONE
  }
  const nameOf = (configuration: string) => {
    const run = runs.find((each) => each.configuration === configuration)
    return run === undefined ? configuration : shortName(run)
  }
  const accuracy =
    versus?.accuracy == null
      ? NONE
      : versus.accuracy === "tied"
        ? "Tied"
        : `${nameOf(versus.accuracy === "candidate-ahead" ? versus.candidate : versus.baseline)} ahead`
  const rows: ReadonlyArray<Row> = [
    {
      metric: "Energy / correct answer",
      value: (run, index) => {
        const range = run.energy?.perCorrectAnswer ?? null
        return range === null ? (
          NONE
        ) : (
          <>
            {withRange(range)}
            {maxPerCorrect > 0 && (
              <RangeBar range={range} max={maxPerCorrect} color={configurationColor(run.configuration, index)} />
            )}
          </>
        )
      },
      delta: <EnergyDelta change={versus?.perCorrectAnswer ?? null} />
    },
    {
      metric: "Eval total",
      value: (run) => (run.energy === null ? NONE : formatWh(run.energy.total.wh)),
      delta: <EnergyDelta change={versus?.total ?? null} />
    },
    {
      metric: "Passed every check",
      value: (run) => `${String(run.passed)} / ${String(run.answers)}`,
      delta: accuracy
    },
    {
      metric: "Errors",
      value: (run) => String(run.errors),
      delta: versus === null ? NONE : signedCount(versus.errorDifference)
    },
    { metric: "Tokens / answer (relative)", value: tokensRelative, delta: NONE },
    {
      metric: "Input from cache",
      value: (run) => (run.energy === null ? NONE : percent(run.energy.cachedInputShare)),
      delta: NONE
    }
  ]
  return (
    <Paper variant="outlined" sx={{ ...CARD_SX, px: 0, pb: 1 }}>
      <Typography variant="overline" color="text.secondary" sx={{ px: 3 }}>
        Side by side
      </Typography>
      <Box sx={{ overflowX: "auto" }}>
        <Table size="small" aria-label="Side by side">
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: 3 }}>Metric</TableCell>
              {runs.map((run, index) => (
                <TableCell key={run.configuration}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <Box
                      sx={{
                        width: 10,
                        height: 10,
                        borderRadius: 0.5,
                        bgcolor: configurationColor(run.configuration, index)
                      }}
                    />
                    <span>
                      {shortName(run)} · {modelName(run.modelId)}
                    </span>
                  </Stack>
                </TableCell>
              ))}
              {versus !== null && <TableCell sx={{ pr: 3 }}>Δ</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.metric}>
                <TableCell sx={{ pl: 3 }}>{row.metric}</TableCell>
                {runs.map((run, index) => (
                  <TableCell key={run.configuration} sx={{ minWidth: 160 }}>
                    {row.value(run, index)}
                  </TableCell>
                ))}
                {versus !== null && <TableCell sx={{ pr: 3 }}>{row.delta}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Paper>
  )
}

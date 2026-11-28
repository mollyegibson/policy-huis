import { Box, Card, CardContent, Divider, Stack, Typography } from "@mui/material"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { configurationColor, formatWh, passRate, percent } from "./comparison.ts"

/** A figure with its label beneath. */
const Stat = ({ value, label }: { readonly value: string; readonly label: string }) => (
  <Box>
    <Typography variant="h6" component="p">
      {value}
    </Typography>
    <Typography variant="caption" color="text.secondary">
      {label}
    </Typography>
  </Box>
)

/** One model's card: its energy per answer first, then its accuracy. */
const ModelCard = ({ run, index }: { readonly run: ComparedRun; readonly index: number }) => {
  const rate = passRate(run)
  const { energy } = run
  return (
    <Card
      variant="outlined"
      sx={{ flex: 1, borderTop: 6, borderTopColor: configurationColor(run.configuration, index) }}
    >
      <CardContent>
        <Stack spacing={2}>
          <Box>
            <Typography variant="h6" component="h3">
              {run.label}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {run.modelId}
            </Typography>
          </Box>
          <Box>
            <Typography variant="h3" component="p" color={energy === null ? "text.secondary" : undefined}>
              {energy === null ? "—" : formatWh(energy.medianWh)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Energy per answer (median)
            </Typography>
          </Box>
          {energy !== null && (
            <Stack direction="row" spacing={4}>
              <Stat value={formatWh(energy.totalWh)} label="All answers" />
              <Stat value={percent(energy.cachedInputShare)} label="Input from cache" />
            </Stack>
          )}
          <Divider />
          <Stack direction="row" spacing={4}>
            <Stat value={`${String(run.passed)} of ${String(run.answers)}`} label="Passed every check" />
            {rate !== null && <Stat value={percent(rate)} label="Accuracy" />}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  )
}

/** The models side by side, energy first. */
export const HeadlineCards = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => (
  <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
    {runs.map((run, index) => (
      <ModelCard key={run.configuration} run={run} index={index} />
    ))}
  </Stack>
)

import InfoOutlined from "@mui/icons-material/InfoOutlined"
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography
} from "@mui/material"
import { useState } from "react"

import type { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { formatWh, percent, shortName } from "./comparison.ts"

/** How the figures are made, the checks behind "passed every check", the conditions, and the sources. */
const MethodContent = ({ comparison }: { readonly comparison: LatestComparison }) => {
  const estimated = comparison.runs.flatMap((run) => (run.energy === null ? [] : [{ run, energy: run.energy }]))
  const [first] = estimated
  return (
    <Stack spacing={3}>
      {first !== undefined && (
        <Stack spacing={1}>
          <Typography variant="subtitle1">Energy</Typography>
          <Typography variant="body2">
            Estimated from each answer's input, cached input and output tokens, not metered: per-token factors from
            CLEER ({estimated.map(({ run, energy }) => `${shortName(run)}: ${energy.cleerModel}`).join("; ")};{" "}
            {first.energy.cleerRelease}), turned into facility energy with {first.energy.caiecVersion}. A token read
            from a cache counts as {percent(first.energy.cacheReadRatio)} of an input token. Ranges are the factors'
            mean ± one standard deviation; a model whose factors were measured has none.
          </Typography>
          <Typography variant="body2">
            Energy per correct answer is all of a model's answers' energy, failed ones included, over the answers that
            passed every check. The monthly saving is the difference in mean energy per answer, times the answers in a
            month; a phone charge is {formatWh(comparison.phoneCharge.wh)} (
            <Link href={comparison.phoneCharge.url}>{comparison.phoneCharge.source}</Link>).
          </Typography>
        </Stack>
      )}
      <Stack spacing={1}>
        <Typography variant="subtitle1">Passed every check</Typography>
        <Typography variant="body2">
          "Statistically tied" means the 95% interval for the difference between the pass rates (Newcombe's method)
          includes no difference.
        </Typography>
        <Table size="small" aria-label="The checks">
          <TableBody>
            {comparison.checks.map((check) => (
              <TableRow key={check.name}>
                <TableCell>{check.label}</TableCell>
                <TableCell>{check.description}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Stack>
      <Stack spacing={1}>
        <Typography variant="subtitle1">Conditions</Typography>
        <Table size="small" aria-label="Conditions">
          <TableHead>
            <TableRow>
              <TableCell>Setting</TableCell>
              {comparison.runs.map((run) => (
                <TableCell key={run.configuration}>{shortName(run)}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {comparison.conditions.map((row) => (
              <TableRow key={row.name}>
                <TableCell sx={{ fontWeight: row.differs ? 600 : undefined }}>{row.name}</TableCell>
                {row.values.map((value, index) => (
                  <TableCell key={comparison.runs[index]?.configuration ?? index}>{value ?? "—"}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Stack>
      <Typography variant="caption" color="text.secondary">
        Comparison {comparison.comparisonId}, evaluation code at {comparison.commit}.
      </Typography>
    </Stack>
  )
}

/** The Method button, opening the method in a dialog. */
export const MethodDialog = ({ comparison }: { readonly comparison: LatestComparison }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="text"
        color="inherit"
        startIcon={<InfoOutlined />}
        sx={{ borderRadius: 5, textTransform: "none", fontWeight: 500 }}
        onClick={() => {
          setOpen(true)
        }}
      >
        Method
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false)
        }}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Method</DialogTitle>
        <DialogContent>
          <MethodContent comparison={comparison} />
        </DialogContent>
      </Dialog>
    </>
  )
}

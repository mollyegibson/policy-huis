import { Link, Typography } from "@mui/material"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

/** The attribution SAIG's terms require beside every energy result: the CLEER release and the CAIEC version. */
export const EnergyAttribution = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const estimated = runs.flatMap((run) => (run.energy === null ? [] : [run.energy]))
  const [first] = estimated
  if (first === undefined) return null
  const releases = [...new Set(estimated.map((energy) => energy.cleerRelease))].join(", ")
  return (
    <Typography variant="caption" color="text.secondary">
      Energy estimated with {releases} and {first.caiecVersion}, Sustainable AI Group (
      <Link href="https://www.sustainableaigroup.com">sustainableaigroup.com</Link>).
    </Typography>
  )
}

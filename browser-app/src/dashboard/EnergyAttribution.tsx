import { Link, Typography } from "@mui/material"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

/** The attribution SAIG's terms require beside every energy result: the CLEER release and the CAIEC version. */
export const EnergyAttribution = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => {
  const estimated = runs.flatMap((run) => (run.energy === null ? [] : [{ run, energy: run.energy }]))
  const [first] = estimated
  if (first === undefined) return null
  const releases = [...new Set(estimated.map(({ energy }) => energy.cleerRelease))].join(", ")
  const models = estimated.map(({ run, energy }) => `${run.modelId}: ${energy.cleerModel}`).join("; ")
  return (
    <Typography variant="caption" color="text.secondary">
      Energy factors: {releases} ({models}), Sustainable AI Group. Facility method: {first.energy.caiecVersion},
      Sustainable AI Group. <Link href="https://www.sustainableaigroup.com">sustainableaigroup.com</Link>
    </Typography>
  )
}

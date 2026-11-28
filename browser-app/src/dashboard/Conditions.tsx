import { Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material"

import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

import { conditionRows } from "./comparison.ts"

/** The conditions each model answered under, as its requests recorded them; a row whose values differ is marked. */
export const Conditions = ({ runs }: { readonly runs: ReadonlyArray<ComparedRun> }) => (
  <>
    <Typography variant="h6" component="h3">
      What the comparison compares
    </Typography>
    <Table size="small" aria-label="What the comparison compares">
      <TableHead>
        <TableRow>
          <TableCell>Setting</TableCell>
          {runs.map((run) => (
            <TableCell key={run.configuration}>{run.label}</TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        {conditionRows(runs).map((row) => (
          <TableRow key={row.name}>
            <TableCell sx={{ fontWeight: row.differs ? 600 : undefined }}>
              {row.name}
              {row.differs && (
                <Typography component="span" variant="caption" color="text.secondary">
                  {" "}
                  (differs)
                </Typography>
              )}
            </TableCell>
            {row.values.map((value, index) => (
              <TableCell key={runs[index]?.configuration ?? index}>{value ?? "—"}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </>
)

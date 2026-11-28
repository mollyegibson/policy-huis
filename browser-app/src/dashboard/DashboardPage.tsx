import { Box, Container, Stack } from "@mui/material"
import { DateTime } from "effect"

import type { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { PageHeader } from "../components/PageHeader.tsx"
import { DashboardBody } from "./DashboardBody.tsx"
import { MethodDialog } from "./MethodDialog.tsx"
import { useComparison } from "./useComparison.ts"

const runDate = (comparison: LatestComparison) =>
  DateTime.toDateUtc(comparison.startedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  })

/** `/dashboard`: how the models compare on the latest evaluation, for anyone, without signing in. */
export const DashboardPage = () => {
  const { state, retry } = useComparison()
  const comparison = state.status === "ready" ? state.comparison : null
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#f3f3f1" }}>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <PageHeader
            title="Model Energy Usage"
            subtitle={
              comparison === null
                ? undefined
                : `Run ${runDate(comparison)} · ${String(comparison.questionCount)} questions · Estimated, not metered`
            }
            actions={comparison !== null && <MethodDialog comparison={comparison} />}
            primary={{ label: "Ask a question", href: "/" }}
          />
          <DashboardBody state={state} retry={retry} />
        </Stack>
      </Container>
    </Box>
  )
}

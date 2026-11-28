import { Button, Container, Stack, Typography } from "@mui/material"

import { DashboardBody } from "./DashboardBody.tsx"
import { useComparison } from "./useComparison.ts"

/** `/dashboard`: how the models compare on the latest evaluation, for anyone, without signing in. */
export const DashboardPage = () => {
  const { state, retry } = useComparison()
  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="h4" component="h1">
            How the models compare
          </Typography>
          <Button variant="outlined" href="/">
            Ask a question
          </Button>
        </Stack>
        <DashboardBody state={state} retry={retry} />
      </Stack>
    </Container>
  )
}

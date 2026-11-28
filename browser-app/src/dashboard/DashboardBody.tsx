import { Alert, Button, CircularProgress } from "@mui/material"

import { ComparisonView } from "./ComparisonView.tsx"
import type { ComparisonState } from "./useComparison.ts"

/** The page body for each state of the data. */
export const DashboardBody = ({ state, retry }: { readonly state: ComparisonState; readonly retry: () => void }) => {
  switch (state.status) {
    case "loading":
      return <CircularProgress aria-label="Loading the latest comparison" />
    case "failed":
      return (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={retry}>
              Try again
            </Button>
          }
        >
          The latest comparison could not be loaded. The server may be offline; try again shortly.
        </Alert>
      )
    case "empty":
      return <Alert severity="info">No evaluation has been posted yet.</Alert>
    case "ready":
      return <ComparisonView comparison={state.comparison} />
  }
}

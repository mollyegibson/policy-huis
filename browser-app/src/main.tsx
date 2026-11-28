import { RegistryProvider } from "@effect/atom-react"
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./App.tsx"
import { DashboardPage } from "./dashboard/DashboardPage.tsx"

/** The app has two pages; `/dashboard` is the public comparison, everything else the question page. */
const isDashboard = window.location.pathname === "/dashboard" || window.location.pathname.startsWith("/dashboard/")

const root = document.getElementById("root")
if (root === null) throw new Error("index.html has no #root element")

createRoot(root).render(
  <StrictMode>
    <ThemeProvider theme={createTheme()}>
      <CssBaseline />
      <RegistryProvider>{isDashboard ? <DashboardPage /> : <App />}</RegistryProvider>
    </ThemeProvider>
  </StrictMode>
)

import "@fontsource/archivo-black/400.css"
import ArrowForward from "@mui/icons-material/ArrowForward"
import EnergySavingsLeafOutlined from "@mui/icons-material/EnergySavingsLeafOutlined"
import { Button, Divider, Link, Stack, Typography } from "@mui/material"
import { darken } from "@mui/material/styles"
import type { ReactNode } from "react"

import { BRAND_GREEN, TITLE_FONT } from "../brand.ts"

interface PageHeaderProps {
  readonly title: string
  /** A line under the title. */
  readonly subtitle?: ReactNode
  /** Controls before the primary button, such as the dashboard's Method button. */
  readonly actions?: ReactNode
  /** The green button to the other page. */
  readonly primary: { readonly label: string; readonly href: string }
}

/** A page's header: the PolicyHuis name, its title in the display face, and a green button to the other page. */
export const PageHeader = ({ title, subtitle, actions, primary }: PageHeaderProps) => (
  <Stack spacing={2}>
    <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 2 }}>
      <Stack spacing={0.5}>
        <Link
          href="/"
          underline="none"
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, color: BRAND_GREEN }}
        >
          <EnergySavingsLeafOutlined sx={{ fontSize: 16 }} aria-hidden />
          <Typography variant="body2" component="span" sx={{ fontWeight: 600 }}>
            PolicyHuis
          </Typography>
        </Link>
        <Typography
          variant="h4"
          component="h1"
          sx={{ fontFamily: TITLE_FONT, fontWeight: 400, letterSpacing: "-0.01em", lineHeight: 1.1 }}
        >
          {title}
        </Typography>
        {subtitle !== undefined && (
          <Typography variant="body2" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        {actions}
        <Button
          variant="contained"
          href={primary.href}
          endIcon={<ArrowForward />}
          disableElevation
          sx={{
            borderRadius: 5,
            px: 2.5,
            textTransform: "none",
            fontWeight: 600,
            bgcolor: BRAND_GREEN,
            "&:hover": { bgcolor: darken(BRAND_GREEN, 0.2) }
          }}
        >
          {primary.label}
        </Button>
      </Stack>
    </Stack>
    <Divider />
  </Stack>
)

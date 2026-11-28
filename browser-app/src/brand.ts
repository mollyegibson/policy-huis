import { alpha } from "@mui/material/styles"

/** PolicyHuis's green: its name, its primary buttons and the energy estimate's pill. */
export const BRAND_GREEN = "#136b5d"

/** The display face for page titles; Archivo Black is loaded by the page that uses it. */
export const TITLE_FONT = "'Archivo Black', 'Arial Black', sans-serif"

/** A numbered citation badge: the answer's chips and the source list's numbers. */
export const CITATION_BADGE_SX = {
  bgcolor: alpha(BRAND_GREEN, 0.12),
  color: BRAND_GREEN,
  fontWeight: 600
} as const

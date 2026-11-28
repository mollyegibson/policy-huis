import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown"
import KeyboardArrowUp from "@mui/icons-material/KeyboardArrowUp"
import { Box, Button, Collapse, Link, Paper, Stack, Typography } from "@mui/material"
import { useState } from "react"

import type { Citation } from "@policyhuis/protocol/Citation"

import { BRAND_GREEN, CITATION_BADGE_SX } from "../brand.ts"
import { groupSources, sourceNumbers, translationNote } from "../questions/citations.ts"

interface SourcesProps {
  readonly answer: string
  readonly citations: ReadonlyMap<string, Citation>
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** A version that is an ISO date, as "Jun 5, 2026"; any other version as it is. */
const versionText = (version: string) =>
  ISO_DATE.test(version)
    ? new Date(`${version}T00:00:00Z`).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC"
      })
    : `version ${version}`

/** One cited part of a source: its locator when the source has several, its quote, and any translation note. */
const CitedPart = ({ citation, showLocator }: { readonly citation: Citation; readonly showLocator: boolean }) => {
  const note = translationNote(citation)
  return (
    <Stack spacing={0.5}>
      {showLocator && citation.locator !== null && (
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {citation.locator}
        </Typography>
      )}
      {citation.quote !== null && (
        <Typography variant="body2" sx={{ borderLeft: 3, borderColor: "divider", pl: 2, py: 0.25 }}>
          {citation.quote}
        </Typography>
      )}
      {note !== null && (
        <Typography variant="caption" color="text.secondary">
          {note}
        </Typography>
      )}
    </Stack>
  )
}

/** A cited source as a card: its number, title and details, with the parts the answer used behind an Excerpt toggle. */
const SourceCard = ({ number, cited }: { readonly number: number; readonly cited: ReadonlyArray<Citation> }) => {
  const [open, setOpen] = useState(false)
  const [first] = cited
  if (first === undefined) return null
  const single = cited.length === 1
  const details = [
    first.publisher,
    first.jurisdiction ?? null,
    versionText(first.version),
    single ? first.locator : null,
    "the live link may show newer data"
  ].filter((part) => part !== null)
  const hasExcerpt = cited.some(
    (citation) =>
      citation.quote !== null || translationNote(citation) !== null || (!single && citation.locator !== null)
  )
  return (
    <Paper
      variant="outlined"
      id={`cite-${String(number)}`}
      sx={{ px: 2, py: 1.5, borderRadius: 3, bgcolor: open ? "#f8f8f6" : "background.paper" }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
        <Box
          sx={{
            ...CITATION_BADGE_SX,
            flexShrink: 0,
            width: 22,
            height: 22,
            mt: 0.25,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            fontSize: "0.75rem"
          }}
        >
          {number}
        </Box>
        <Stack spacing={0.25} sx={{ flexGrow: 1, minWidth: 0 }}>
          <Link
            href={first.sourceUrl}
            target="_blank"
            rel="noreferrer"
            sx={{ color: BRAND_GREEN, fontWeight: 500, textDecorationColor: "currentColor" }}
          >
            {first.title}
          </Link>
          <Typography variant="body2" color="text.secondary">
            {details.join(" · ")}
          </Typography>
        </Stack>
        {hasExcerpt && (
          <Button
            size="small"
            color="inherit"
            aria-expanded={open}
            endIcon={open ? <KeyboardArrowUp /> : <KeyboardArrowDown />}
            onClick={() => {
              setOpen((wasOpen) => !wasOpen)
            }}
            sx={{ flexShrink: 0, textTransform: "none", fontWeight: 500 }}
          >
            {open ? "Hide" : "Excerpt"}
          </Button>
        )}
      </Stack>
      {hasExcerpt && (
        <Collapse in={open}>
          <Stack spacing={1.5} sx={{ pt: 1.5, pl: 4.75 }}>
            {cited.map((citation) => (
              <CitedPart key={citation.citationId} citation={citation} showLocator={!single} />
            ))}
          </Stack>
        </Collapse>
      )}
    </Paper>
  )
}

/** The sources cited in the answer, numbered to match its chips. */
export const Sources = ({ answer, citations }: SourcesProps) => {
  const groups = groupSources(citations, sourceNumbers(answer, citations))
  if (groups.length === 0) return null
  return (
    <Stack spacing={1}>
      <Typography variant="overline" component="h2" color="text.secondary" sx={{ fontWeight: 600 }}>
        Sources
      </Typography>
      {groups.map(({ number, sourceId, citations: cited }) => (
        <SourceCard key={sourceId} number={number} cited={cited} />
      ))}
    </Stack>
  )
}

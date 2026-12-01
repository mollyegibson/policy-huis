import Check from "@mui/icons-material/Check"
import { Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material"

import type { OfferedCities } from "@policyhuis/protocol/QuestionsApi"

import { missingNotes } from "../cities/cities.ts"

interface CityChoiceProps {
  readonly offered: OfferedCities | null
  readonly cities: ReadonlyArray<string> | null
  readonly unavailable: boolean
  readonly disabled: boolean
  readonly onToggle: (key: string) => void
}

/**
 * The cities the next question is about, any number of them, one button for each the backend offers; nothing to choose
 * when it offers one. Below it, what each chosen city's answers cannot use.
 */
export const CityChoice = ({ offered, cities, unavailable, disabled, onToggle }: CityChoiceProps) => {
  if (unavailable) {
    return (
      <Typography variant="body2" color="error">
        The list of cities could not be loaded, so questions cannot be asked. Reload the page to try again.
      </Typography>
    )
  }
  if (offered === null || cities === null) return null
  const notes = missingNotes(offered, cities)
  return (
    <Stack spacing={0.5}>
      {offered.cities.length > 1 && (
        <ToggleButtonGroup size="small" value={[...cities]} disabled={disabled} aria-label="Cities">
          {offered.cities.map((city) => {
            const chosen = cities.includes(city.key)
            return (
              <ToggleButton
                key={city.key}
                value={city.key}
                selected={chosen}
                onClick={() => {
                  onToggle(city.key)
                }}
                sx={{ gap: 0.5 }}
              >
                {chosen && <Check fontSize="small" aria-hidden />}
                {city.label}
              </ToggleButton>
            )
          })}
        </ToggleButtonGroup>
      )}
      {notes.map((note) => (
        <Typography key={note} variant="body2" color="text.secondary">
          {note}
        </Typography>
      ))}
    </Stack>
  )
}

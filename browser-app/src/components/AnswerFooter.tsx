import ElectricBoltOutlined from "@mui/icons-material/ElectricBoltOutlined"
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown"
import KeyboardArrowUp from "@mui/icons-material/KeyboardArrowUp"
import PlaceOutlined from "@mui/icons-material/PlaceOutlined"
import { Box, ButtonBase, Collapse, Divider, Link, Paper, Stack, Typography } from "@mui/material"
import { alpha } from "@mui/material/styles"
import { useState } from "react"

import type { EnergyEstimate } from "@policyhuis/protocol/QuestionsApi"

import { BRAND_GREEN } from "../brand.ts"
import { configurationColor, formatWh, modelName } from "../dashboard/comparison.ts"

const PILL_SX = { display: "inline-flex", alignItems: "center", gap: 0.75, px: 2, py: 1, borderRadius: 5 } as const

interface AnswerFooterProps {
  readonly model: { readonly configuration: string; readonly modelId: string }
  /** The name the model goes by, such as "Open Model". */
  readonly label: string
  /** The cities the answer is about, in words, such as "San Francisco and Amsterdam". */
  readonly cities: string
  /** Null when the answer has no estimate, as for a configuration without CLEER factors. */
  readonly energy: EnergyEstimate | null
  /** The latest evaluation's mean answer from the same configuration; null when it has none. */
  readonly evaluationMeanWh: number | null
  /** Whether the energy details start open. */
  readonly defaultOpen?: boolean
}

const DetailRow = ({
  name,
  value,
  strong
}: {
  readonly name: string
  readonly value: string
  readonly strong?: boolean
}) => (
  <Stack direction="row" sx={{ justifyContent: "space-between", gap: 3 }}>
    <Typography variant="body2" color="text.secondary">
      {name}
    </Typography>
    <Typography variant="body2" sx={{ fontWeight: strong === true ? 600 : 400 }}>
      {value}
    </Typography>
  </Stack>
)

/** The answer's energy beside the model that wrote it, with how it compares and SAIG's attribution in an expandable card. */
const EnergyDetails = ({
  energy,
  evaluationMeanWh,
  modelId
}: {
  readonly energy: EnergyEstimate
  readonly evaluationMeanWh: number | null
  readonly modelId: string
}) => (
  <Paper variant="outlined" sx={{ mt: 1, p: 2, borderRadius: 3, maxWidth: 460 }}>
    <Stack spacing={1}>
      <DetailRow name="This answer" value={`≈ ${formatWh(energy.wh)}`} strong />
      {evaluationMeanWh !== null && <DetailRow name="Average eval answer" value={formatWh(evaluationMeanWh)} strong />}
      <DetailRow name="Model" value={modelName(modelId)} />
      <Divider />
      <Typography variant="body2" color="text.secondary">
        Estimated with {energy.cleerRelease} ({energy.cleerModel}) and {energy.caiecVersion}, Sustainable AI Group
      </Typography>
      <Link href="/dashboard" underline="hover" sx={{ color: BRAND_GREEN, fontWeight: 500 }}>
        How the models compare →
      </Link>
    </Stack>
  </Paper>
)

/** Under an answer: its estimated energy, which opens its details, the cities it is about and the model that wrote it. */
export const AnswerFooter = ({
  model,
  label,
  cities,
  energy,
  evaluationMeanWh,
  defaultOpen = false
}: AnswerFooterProps) => {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Stack spacing={2}>
      <Divider />
      <Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          {energy !== null && (
            <ButtonBase
              aria-expanded={open}
              aria-controls="answer-energy-details"
              onClick={() => {
                setOpen((wasOpen) => !wasOpen)
              }}
              sx={{ ...PILL_SX, bgcolor: alpha(BRAND_GREEN, 0.1), "&:hover": { bgcolor: alpha(BRAND_GREEN, 0.16) } }}
            >
              <ElectricBoltOutlined fontSize="small" sx={{ color: BRAND_GREEN }} aria-hidden />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                ≈ {formatWh(energy.wh)} · est.
              </Typography>
              {open ? <KeyboardArrowUp fontSize="small" /> : <KeyboardArrowDown fontSize="small" />}
            </ButtonBase>
          )}
          <Box sx={{ ...PILL_SX, bgcolor: "action.hover" }}>
            <PlaceOutlined fontSize="small" sx={{ color: "text.secondary" }} aria-hidden />
            <Typography variant="body2">{cities}</Typography>
          </Box>
          <Box sx={{ ...PILL_SX, bgcolor: "action.hover" }} title={model.modelId}>
            <Box
              sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: configurationColor(model.configuration, 0) }}
              aria-hidden
            />
            <Typography variant="body2">{label}</Typography>
          </Box>
        </Stack>
        {energy !== null && (
          <Collapse in={open} id="answer-energy-details">
            <EnergyDetails energy={energy} evaluationMeanWh={evaluationMeanWh} modelId={model.modelId} />
          </Collapse>
        )}
      </Box>
    </Stack>
  )
}

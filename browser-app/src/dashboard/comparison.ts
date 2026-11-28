import type { ComparedRun } from "@policyhuis/protocol/EvaluationsApi"

/** A share as a whole percentage, such as "96%". */
export const percent = (share: number): string => `${String(Math.round(share * 100))}%`

/** A change as a signed whole percentage, such as "−59%" or "+12%", with a true minus sign. */
export const signedPercent = (change: number): string => {
  const rounded = Math.round(change * 100)
  if (rounded === 0) return "0%"
  return `${rounded < 0 ? "−" : "+"}${String(Math.abs(rounded))}%`
}

/** A signed count, such as "+1", "−2" or "0", with a true minus sign. */
export const signedCount = (count: number): string =>
  count === 0 ? "0" : `${count < 0 ? "−" : "+"}${String(Math.abs(count))}`

/** A ratio to one decimal, such as "2.4×". */
export const ratio = (value: number): string => `${value.toFixed(1)}×`

/** Watt-hours for a reader: two decimals below 10, one above, three significant figures below 0.01. */
export const formatWh = (wh: number): string => {
  if (wh === 0) return "0 Wh"
  if (Math.abs(wh) < 0.01) return `${wh.toPrecision(3)} Wh`
  return `${wh.toFixed(Math.abs(wh) < 10 ? 2 : 1)} Wh`
}

/** Energy at any scale, as a number and its unit: watt-hours below 1 kWh, then kWh, then MWh. */
export const energyParts = (wh: number): { readonly value: string; readonly unit: string } => {
  const size = Math.abs(wh)
  if (size >= 1_000_000) return { value: (size / 1_000_000).toFixed(1), unit: "MWh" }
  if (size >= 1_000) return { value: (size / 1_000).toFixed(1), unit: "kWh" }
  return { value: formatWh(size).replace(" Wh", ""), unit: "Wh" }
}

/** A count for a toggle, such as "1K", "10K" or "1M". */
export const compactCount = (count: number): string =>
  new Intl.NumberFormat("en", { notation: "compact" }).format(count)

/** A count with thousands separators, such as "10,000". */
export const fullCount = (count: number): string => new Intl.NumberFormat("en").format(Math.round(count))

/** A histogram bin's label, such as "0.2–0.4", with as many decimals as its width needs. */
export const binLabel = (fromWh: number, toWh: number): string => {
  const width = Number((toWh - fromWh).toPrecision(3))
  const decimals = String(width).split(".")[1]?.length ?? 0
  return `${fromWh.toFixed(decimals)}–${toWh.toFixed(decimals)}`
}

/**
 * The colour each configuration keeps everywhere it appears: the open model the dashboard leads with in a deep green,
 * the frontier model it is compared with in a neutral grey; assigned to the configuration, never its place in a list.
 */
const CONFIGURATION_COLORS: Readonly<Record<string, string>> = {
  open_cloud: "#136b5d",
  frontier: "#8a8f8c",
  local: "#2a78d6"
}
const FALLBACK_COLORS = ["#eda100", "#e87ba4", "#6250d6", "#e34948"]

export const configurationColor = (configuration: string, index: number): string =>
  CONFIGURATION_COLORS[configuration] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length] ?? "#52514e"

/** The short name each configuration goes by on the dashboard; one without a short name goes by its label. */
const SHORT_NAMES: Readonly<Record<string, string>> = { open_cloud: "Open", frontier: "Frontier", local: "Local" }

export const shortName = (run: Pick<ComparedRun, "configuration" | "label">): string =>
  SHORT_NAMES[run.configuration] ?? run.label

/** A model ID without its provider's prefix, such as `deepseek-v4-flash-0731`. */
export const modelName = (modelId: string): string => modelId.split("/").at(-1) ?? modelId

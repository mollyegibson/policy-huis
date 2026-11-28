import { fileURLToPath } from "node:url"

import { Context, Layer, Schema } from "effect"

import { loadYaml } from "@policyhuis/node-config"

export const ENERGY_CONFIG_FILE = fileURLToPath(new URL("../../config/energy.yaml", import.meta.url))

const Multiplier = Schema.Finite.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1, { message: "Expected 1 or more" })))
const Ratio = Schema.Finite.pipe(
  Schema.check(
    Schema.isGreaterThanOrEqualTo(0, { message: "Expected 0 or more" }),
    Schema.isLessThanOrEqualTo(1, { message: "Expected 1 or less" })
  )
)

/** The CLEER release and model whose factors estimate one configuration's answers. */
export const EnergySource = Schema.Struct({
  release: Schema.NonEmptyString,
  cleerModel: Schema.NonEmptyString
})
export type EnergySource = typeof EnergySource.Type

/**
 * `backend/config/energy.yaml`: the cache-read ratio, CAIEC's facility multipliers, and each configuration's CLEER
 * release and model. A configuration it does not list is not estimated. The factors themselves are never here.
 */
export const EnergyConfigFile = Schema.Struct({
  cacheReadRatio: Ratio,
  facility: Schema.Struct({
    method: Schema.NonEmptyString,
    hostUplift: Multiplier,
    idleCapacity: Multiplier,
    powerUsageEffectiveness: Multiplier
  }),
  configurations: Schema.Record(Schema.String, EnergySource)
})
export type EnergyConfigFile = typeof EnergyConfigFile.Type

export const loadEnergyConfig = loadYaml(EnergyConfigFile)

export class EnergyConfig extends Context.Service<EnergyConfig, EnergyConfigFile>()("backend/EnergyConfig") {
  static readonly layer = (path: string = ENERGY_CONFIG_FILE) => Layer.effect(this, loadEnergyConfig(path))
}

import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import type { Fragment } from "effect/sql/Statement"

import { IsoDate, NonNegativeInt } from "./Formats.ts"

const NullableText = Schema.NullOr(Schema.String)
const NullableDate = Schema.NullOr(IsoDate)
const NullableCount = Schema.NullOr(NonNegativeInt)
const NullableMoney = Schema.NullOr(Schema.Finite)

export const DatasetRow = Schema.Struct({
  datasetKey: Schema.String,
  title: Schema.String,
  publisher: NullableText,
  sourceUrl: Schema.String,
  license: NullableText,
  sourceVersion: IsoDate,
  publisherDescription: NullableText
})
export type DatasetRow = typeof DatasetRow.Type

export const PlannedProjectRow = Schema.Struct({
  projectId: Schema.String,
  name: Schema.String,
  district: NullableText,
  gebied: NullableText,
  wijk: NullableText,
  publicationStage: NullableText,
  constructionStartPlanned: NullableDate,
  constructionStartRealised: NullableDate,
  totalUnits: NonNegativeInt,
  unitsSocialRent: NullableCount,
  unitsMidRent: NullableCount,
  unitsPrivateRent: NullableCount,
  unitsOwnerOccupied: NullableCount,
  unitsOther: NullableCount
})
export type PlannedProjectRow = typeof PlannedProjectRow.Type

const PlannedGroupRow = Schema.Struct({
  key: Schema.String,
  projects: NonNegativeInt,
  totalUnits: NonNegativeInt,
  unitsSocialRent: NonNegativeInt,
  unitsMidRent: NonNegativeInt,
  unitsPrivateRent: NonNegativeInt,
  unitsOwnerOccupied: NonNegativeInt,
  unitsOther: NonNegativeInt
})

const LabelGroupRow = Schema.Struct({ key: Schema.String, labels: NonNegativeInt })

export const AddressLabelRow = Schema.Struct({
  labelClass: Schema.String,
  label: Schema.String,
  buildYear: Schema.NullOr(Schema.Int),
  buildYearBand: NullableText,
  registeredOn: IsoDate,
  validUntil: NullableDate,
  surface: NullableMoney
})

export const RentalListingRow = Schema.Struct({
  listingId: Schema.String,
  name: NullableText,
  roomType: Schema.String,
  neighbourhood: NullableText,
  nightlyPrice: NullableMoney,
  minimumNights: NullableCount,
  nightsAvailable: NullableCount,
  estimatedOccupancyNights: NullableCount,
  estimatedRevenue: NullableMoney,
  registration: NullableText,
  registered: Schema.Boolean,
  hostListingsCount: NullableCount
})

const RentalGroupRow = Schema.Struct({
  key: Schema.String,
  listings: NonNegativeInt,
  nightsAvailable: NonNegativeInt,
  withRegistration: NonNegativeInt
})

export const HousingAreaRow = Schema.Struct({
  level: Schema.String,
  code: Schema.String,
  name: Schema.String,
  neighborhood: NullableText,
  housingStock: NonNegativeInt,
  newHomes: NullableCount,
  pctVacantHomes: Schema.NullOr(Schema.Finite),
  pctOwnerOccupied: Schema.NullOr(Schema.Finite),
  pctRent: Schema.NullOr(Schema.Finite),
  pctCorporationOwned: Schema.NullOr(Schema.Finite),
  pctOtherLandlordOwned: Schema.NullOr(Schema.Finite),
  averageWozValueThousandEur: Schema.NullOr(Schema.Finite),
  pctSingleFamilyHomes: Schema.NullOr(Schema.Finite),
  pctMultiFamilyHomes: Schema.NullOr(Schema.Finite),
  pctBuiltLastTenYears: Schema.NullOr(Schema.Finite),
  averageGasUseM3: Schema.NullOr(Schema.Finite),
  pctDistrictHeating: Schema.NullOr(Schema.Finite),
  pctHomesWithoutGas: Schema.NullOr(Schema.Finite),
  pctHomesWithSolarPower: Schema.NullOr(Schema.Finite),
  pctHomesMainlyElectricHeating: Schema.NullOr(Schema.Finite)
})
export type HousingAreaRow = typeof HousingAreaRow.Type

/**
 * One buurt in the Klimaateffectatlas: its inhabitants and buildings, the share of its area the atlas models in
 * each heat, rain-flood and extreme-flood class, and the share that is green, paved or shaded. A class the atlas
 * leaves empty is null; the heat and rain classes are shares of the whole buurt, with the part the atlas does not
 * model in the unknown class.
 */
export const ClimateAreaRow = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  wijkType: NullableText,
  inhabitants: NullableCount,
  buildings: NullableCount,
  pctHeat41to45: Schema.NullOr(Schema.Finite),
  pctHeat46to50: Schema.NullOr(Schema.Finite),
  pctHeat51Plus: Schema.NullOr(Schema.Finite),
  pctHeat46Plus: Schema.NullOr(Schema.Finite),
  pctHeatUnknown: Schema.NullOr(Schema.Finite),
  pctRain5to10cm: Schema.NullOr(Schema.Finite),
  pctRain10to15cm: Schema.NullOr(Schema.Finite),
  pctRain15to20cm: Schema.NullOr(Schema.Finite),
  pctRain20to30cm: Schema.NullOr(Schema.Finite),
  pctRainOver30cm: Schema.NullOr(Schema.Finite),
  pctRainUnknown: Schema.NullOr(Schema.Finite),
  pctFloodUpTo20cm: Schema.NullOr(Schema.Finite),
  pctFlood20to50cm: Schema.NullOr(Schema.Finite),
  pctFlood50to200cm: Schema.NullOr(Schema.Finite),
  pctFloodOver200cm: Schema.NullOr(Schema.Finite),
  pctGreen: Schema.NullOr(Schema.Finite),
  pctPaved: Schema.NullOr(Schema.Finite),
  pctShadow: Schema.NullOr(Schema.Finite)
})
export type ClimateAreaRow = typeof ClimateAreaRow.Type

const PlannedClimateRow = Schema.Struct({
  ...ClimateAreaRow.fields,
  plannedProjects: NonNegativeInt,
  plannedUnits: NonNegativeInt,
  plannedSocialRentUnits: NonNegativeInt
})
export type PlannedClimateRow = typeof PlannedClimateRow.Type

const UnmatchedPlansRow = Schema.Struct({ projects: NonNegativeInt, units: NonNegativeInt })

export type ClimateMeasure =
  | "heat_46_plus"
  | "heat_51_plus"
  | "rain_over_30cm"
  | "flood_50_200cm"
  | "flood_over_200cm"
  | "green"
  | "paved"
  | "shadow"
  | "inhabitants"

export type PlannedClimateMeasure = "planned_units" | Exclude<ClimateMeasure, "inhabitants">

const Value = Schema.Struct({ value: Schema.String })
const NullableValue = Schema.Struct({ value: NullableText })

/** A row of a list query that also carries the number of rows matching before the limit, from `count(*) OVER ()`. */
const Counted = <F extends Schema.Struct.Fields>(row: Schema.Struct<F>) =>
  Schema.Struct({ ...row.fields, total: NonNegativeInt })

export interface PlannedFilters {
  readonly district?: string | undefined
  readonly neighborhood?: string | undefined
  readonly minUnits?: number | undefined
  readonly buildingFrom?: string | undefined
}

export interface RentalFilters {
  readonly neighbourhood?: string | undefined
  readonly roomType?: string | undefined
  readonly registeredOnly?: boolean | undefined
  readonly minNightlyPrice?: number | undefined
}

export type HousingMeasure =
  | "housing_stock"
  | "pct_owner_occupied"
  | "pct_rent"
  | "pct_corporation_owned"
  | "average_woz_value_thousand_eur"
  | "pct_built_last_ten_years"

export type RankingOrder = "highest" | "lowest"

export interface HousingStockFilters {
  readonly areaLevel: string
  readonly area?: string | undefined
  readonly sortBy: HousingMeasure
  readonly order: RankingOrder
}

export type PlannedGroupBy = "district" | "neighborhood" | "planned_start_year"
export type LabelGroupBy = "label_class" | "build_year_band"
export type RentalGroupBy = "room_type" | "neighbourhood"

/** The rows of a list query and how many rows matched before its limit. */
const withTotal = <A extends { readonly total: number }>(found: ReadonlyArray<A>) => ({
  total: found[0]?.total ?? 0,
  rows: found.map(({ total: _total, ...row }) => row)
})

/**
 * Read-only queries over the `ams_data` schema that the Amsterdam ingestion project builds. Queries over the planned
 * housing take the peildatum to read, which the caller resolves once with `plannedSnapshot`, so every query behind one
 * answer reads the same snapshot even if a new one is loaded meanwhile.
 */
export class HousingRepo extends Context.Service<HousingRepo>()("HousingRepo", {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const rows = <S extends Schema.Top>(schema: S) => Schema.decodeUnknownEffect(Schema.Array(schema))
    /** Decodes a query that always returns exactly one row, such as an aggregate. */
    const oneRow = <S extends Schema.Top>(schema: S) => Schema.decodeUnknownEffect(Schema.Tuple([schema]))
    const where = (clauses: ReadonlyArray<Fragment>) => (clauses.length === 0 ? sql`TRUE` : sql.and(clauses))

    const datasets = Effect.fn("HousingRepo.datasets")(function* () {
      return yield* rows(DatasetRow)(
        yield* sql`
          SELECT dataset_key AS "datasetKey", title, publisher, source_url AS "sourceUrl", license,
                 source_version::text AS "sourceVersion", publisher_description AS "publisherDescription"
          FROM ams_data.datasets ORDER BY dataset_key`
      )
    })

    const values = Effect.fn("HousingRepo.values")(function* (query: Fragment) {
      const found = yield* rows(Value)(yield* sql`SELECT DISTINCT value FROM (${query}) AS v WHERE value IS NOT NULL`)
      return found.map((r) => r.value).sort()
    })

    const districts = () => values(sql`SELECT name AS value FROM ams_data.districts`)
    const neighborhoods = () => values(sql`SELECT name AS value FROM ams_data.neighborhoods`)

    /** The peildatum of the latest loaded planned-housing snapshot, or null when none is loaded. */
    const plannedSnapshot = Effect.fn("HousingRepo.plannedSnapshot")(function* () {
      const [row] = yield* oneRow(NullableValue)(
        yield* sql`SELECT max(peildatum)::text AS value FROM ams_data.planned_housing`
      )
      return row.value
    })

    /**
     * The plans, each with the district it stands in: the one its record names, or, when the record names none, the
     * district of the neighborhood it names, if `ams_data.neighborhoods` places that neighborhood in exactly one.
     * A plan with neither has a null district.
     */
    const plans = sql`(
      SELECT p.*, coalesce(p.stadsdeel, (
        SELECT CASE WHEN count(DISTINCT d.name) = 1 THEN min(d.name) END
        FROM ams_data.neighborhoods n JOIN ams_data.districts d ON d.district_code = n.district_code
        WHERE n.neighborhood_code = p.neighborhood_code
      )) AS district
      FROM ams_data.planned_housing p
    ) AS plans`

    const plannedWhere = (p: PlannedFilters) =>
      where([
        ...(p.district === undefined ? [] : [sql`district = ${p.district}`]),
        ...(p.neighborhood === undefined ? [] : [sql`wijk = ${p.neighborhood}`]),
        ...(p.minUnits === undefined ? [] : [sql`total_units >= ${p.minUnits}`]),
        ...(p.buildingFrom === undefined ? [] : [sql`construction_start_planned >= ${`${p.buildingFrom}-01-01`}::date`])
      ])

    const plannedProjects = Effect.fn("HousingRepo.plannedProjects")(function* (
      filters: PlannedFilters,
      limit: number
    ) {
      const found = yield* rows(Counted(PlannedProjectRow))(
        yield* sql`
          SELECT project_id AS "projectId", name, district, gebied, wijk,
                 publication_stage AS "publicationStage",
                 construction_start_planned::text AS "constructionStartPlanned",
                 construction_start_realised::text AS "constructionStartRealised",
                 coalesce(total_units, 0) AS "totalUnits",
                 coalesce(units_social_rent_corporation, 0) + coalesce(units_social_rent_independent, 0)
                   AS "unitsSocialRent",
                 coalesce(units_mid_rent, 0) AS "unitsMidRent",
                 coalesce(units_private_rent, 0) AS "unitsPrivateRent",
                 coalesce(units_private_sale, 0) + coalesce(units_affordable_sale, 0) AS "unitsOwnerOccupied",
                 coalesce(units_private_rent_or_sale, 0) + coalesce(units_non_self_contained, 0)
                   + coalesce(units_temporary, 0) + coalesce(units_student, 0) + coalesce(units_young, 0)
                   + coalesce(units_self_build, 0) + coalesce(units_unknown_tenure, 0) AS "unitsOther",
                 count(*) OVER ()::int AS total
          FROM ${plans}
          WHERE ${plannedWhere(filters)}
          ORDER BY total_units DESC NULLS LAST, project_id
          LIMIT ${limit}`
      )
      const { total, rows: projects } = withTotal(found)
      return { total, projects }
    })

    /**
     * Each plan leaves a tenure part it has not given yet null, so every part is read as zero before the parts are
     * added: a district whose plans are missing different parts still adds up, where adding the nulls themselves
     * would make its whole total zero.
     */
    const plannedSummary = Effect.fn("HousingRepo.plannedSummary")(function* (
      groupBy: PlannedGroupBy,
      filters: PlannedFilters
    ) {
      const key = {
        district: sql`coalesce(district, 'unknown')`,
        neighborhood: sql`coalesce(wijk, 'unknown')`,
        planned_start_year: sql`coalesce(extract(year FROM construction_start_planned)::int::text, 'not planned')`
      }[groupBy]
      return yield* rows(PlannedGroupRow)(
        yield* sql`
          SELECT ${key} AS key, count(*)::int AS projects,
                 coalesce(sum(total_units), 0)::int AS "totalUnits",
                 coalesce(sum(coalesce(units_social_rent_corporation, 0)
                   + coalesce(units_social_rent_independent, 0)), 0)::int AS "unitsSocialRent",
                 coalesce(sum(units_mid_rent), 0)::int AS "unitsMidRent",
                 coalesce(sum(units_private_rent), 0)::int AS "unitsPrivateRent",
                 coalesce(sum(coalesce(units_private_sale, 0) + coalesce(units_affordable_sale, 0)), 0)::int
                   AS "unitsOwnerOccupied",
                 coalesce(sum(coalesce(units_private_rent_or_sale, 0) + coalesce(units_non_self_contained, 0)
                   + coalesce(units_temporary, 0) + coalesce(units_student, 0) + coalesce(units_young, 0)
                   + coalesce(units_self_build, 0) + coalesce(units_unknown_tenure, 0)), 0)::int AS "unitsOther"
          FROM ${plans}
          WHERE ${plannedWhere(filters)}
          GROUP BY 1 ORDER BY 1`
      )
    })

    const labelClasses = () => values(sql`SELECT label_class AS value FROM ams_data.energy_labels`)
    const buildYearBands = () => values(sql`SELECT build_year_band AS value FROM ams_data.energy_labels`)
    const buurten = () =>
      values(sql`SELECT name AS value FROM ams_data.buurten UNION SELECT code AS value FROM ams_data.buurten`)

    const energyLabelsSummary = Effect.fn("HousingRepo.energyLabelsSummary")(function* (
      groupBy: LabelGroupBy,
      labelClass: string | undefined,
      buildYearBand: string | undefined,
      buurt: string | undefined
    ) {
      const key = { label_class: sql`e.label_class`, build_year_band: sql`coalesce(e.build_year_band, 'unknown')` }[
        groupBy
      ]
      const from =
        buurt === undefined
          ? sql`ams_data.energy_labels AS e`
          : sql`ams_data.energy_labels AS e
          JOIN ams_data.bag_verblijfsobjecten AS v ON v.bag_verblijfsobject_id = e.bag_object_id
          JOIN ams_data.buurten AS b ON b.buurt_id = v.buurt_id`
      return yield* rows(LabelGroupRow)(
        yield* sql`
          SELECT ${key} AS key, count(*)::int AS labels
          FROM ${from}
          WHERE ${where([
            ...(labelClass === undefined ? [] : [sql`e.label_class = ${labelClass}`]),
            ...(buildYearBand === undefined ? [] : [sql`e.build_year_band = ${buildYearBand}`]),
            ...(buurt === undefined ? [] : [sql`(b.name = ${buurt} OR b.code = ${buurt})`])
          ])}
          GROUP BY 1 ORDER BY 1`
      )
    })

    const energyLabelAtAddress = Effect.fn("HousingRepo.energyLabelAtAddress")(function* (
      postcode: string,
      houseNumber: number
    ) {
      return yield* rows(AddressLabelRow)(
        yield* sql`
          SELECT label_class AS "labelClass", label, build_year AS "buildYear", build_year_band AS "buildYearBand",
                 registered_on::text AS "registeredOn", valid_until::text AS "validUntil", surface::float8 AS surface
          FROM ams_data.energy_labels
          WHERE upper(postcode) = ${postcode.toUpperCase()} AND house_number = ${houseNumber}
          ORDER BY registered_on DESC, label_class`
      )
    })

    const rentalRoomTypes = () => values(sql`SELECT room_type AS value FROM ams_data.short_term_rentals`)
    const rentalNeighbourhoods = () => values(sql`SELECT neighbourhood AS value FROM ams_data.short_term_rentals`)

    const rentalWhere = (f: RentalFilters) =>
      where([
        ...(f.neighbourhood === undefined ? [] : [sql`neighbourhood = ${f.neighbourhood}`]),
        ...(f.roomType === undefined ? [] : [sql`room_type = ${f.roomType}`]),
        ...(f.registeredOnly === true ? [sql`registered`] : []),
        ...(f.minNightlyPrice === undefined ? [] : [sql`nightly_price >= ${f.minNightlyPrice}`])
      ])

    const rentalListings = Effect.fn("HousingRepo.rentalListings")(function* (filters: RentalFilters, limit: number) {
      const found = yield* rows(Counted(RentalListingRow))(
        yield* sql`
          SELECT listing_id AS "listingId", name, room_type AS "roomType", neighbourhood,
                 nightly_price::float8 AS "nightlyPrice", minimum_nights AS "minimumNights",
                 nights_available AS "nightsAvailable", estimated_occupancy_nights AS "estimatedOccupancyNights",
                 estimated_revenue::float8 AS "estimatedRevenue", registration, registered,
                 host_listings_count AS "hostListingsCount", count(*) OVER ()::int AS total
          FROM ams_data.short_term_rentals
          WHERE ${rentalWhere(filters)}
          ORDER BY nightly_price DESC NULLS LAST, listing_id
          LIMIT ${limit}`
      )
      const { total, rows: listings } = withTotal(found)
      return { total, listings }
    })

    const rentalSummary = Effect.fn("HousingRepo.rentalSummary")(function* (
      groupBy: RentalGroupBy,
      filters: RentalFilters
    ) {
      const key = {
        room_type: sql`room_type`,
        neighbourhood: sql`coalesce(neighbourhood, 'unknown')`
      }[groupBy]
      return yield* rows(RentalGroupRow)(
        yield* sql`
          SELECT ${key} AS key, count(*)::int AS listings,
                 coalesce(sum(nights_available), 0)::int AS "nightsAvailable",
                 count(*) FILTER (WHERE registered)::int AS "withRegistration"
          FROM ams_data.short_term_rentals
          WHERE ${rentalWhere(filters)}
          GROUP BY 1 ORDER BY 1`
      )
    })

    const housingAreaNames = (areaLevel: string) =>
      values(sql`SELECT area_name AS value FROM ams_data.housing_stock WHERE area_level = ${areaLevel}`)

    const housingStock = Effect.fn("HousingRepo.housingStock")(function* (filters: HousingStockFilters, limit: number) {
      const order = {
        housing_stock: sql`housing_stock`,
        pct_owner_occupied: sql`pct_owner_occupied`,
        pct_rent: sql`pct_rent`,
        pct_corporation_owned: sql`pct_corporation_owned`,
        average_woz_value_thousand_eur: sql`average_woz_value_thousand_eur`,
        pct_built_last_ten_years: sql`pct_built_last_ten_years`
      }[filters.sortBy]
      const direction = filters.order === "lowest" ? sql`ASC` : sql`DESC`
      const found = yield* rows(Counted(HousingAreaRow))(
        yield* sql`
          SELECT area_level AS level, area_code AS code, area_name AS name,
                 neighborhood_name AS neighborhood,
                 housing_stock AS "housingStock",
                 new_homes AS "newHomes", pct_vacant_homes::float8 AS "pctVacantHomes",
                 pct_owner_occupied::float8 AS "pctOwnerOccupied",
                 pct_rent::float8 AS "pctRent",
                 pct_corporation_owned::float8 AS "pctCorporationOwned",
                 pct_other_landlord_owned::float8 AS "pctOtherLandlordOwned",
                 average_woz_value_thousand_eur::float8 AS "averageWozValueThousandEur",
                 pct_single_family_homes::float8 AS "pctSingleFamilyHomes",
                 pct_multi_family_homes::float8 AS "pctMultiFamilyHomes",
                 pct_built_last_ten_years::float8 AS "pctBuiltLastTenYears",
                 average_gas_use_m3::float8 AS "averageGasUseM3",
                 pct_district_heating::float8 AS "pctDistrictHeating",
                 pct_homes_without_gas::float8 AS "pctHomesWithoutGas",
                 pct_homes_with_solar_power::float8 AS "pctHomesWithSolarPower",
                 pct_homes_mainly_electric_heating::float8 AS "pctHomesMainlyElectricHeating",
                 count(*) OVER ()::int AS total
          FROM ams_data.housing_stock
          WHERE ${where([
            sql`area_level = ${filters.areaLevel}`,
            ...(filters.area === undefined ? [] : [sql`area_name = ${filters.area}`])
          ])}
          ORDER BY ${order} ${direction} NULLS LAST, name
          LIMIT ${limit}`
      )
      const { total, rows: areas } = withTotal(found)
      return { total, areas }
    })

    const climateMeasure = {
      heat_46_plus: sql`c.pct_heat_46_plus`,
      heat_51_plus: sql`c.pct_heat_51_plus`,
      rain_over_30cm: sql`c.pct_rain_over_30cm`,
      flood_50_200cm: sql`c.pct_flood_50_200cm`,
      flood_over_200cm: sql`c.pct_flood_over_200cm`,
      green: sql`c.pct_green`,
      paved: sql`c.pct_paved`,
      shadow: sql`c.pct_shadow`,
      inhabitants: sql`c.inhabitants`,
      planned_units: sql`planned.units`
    } as const

    const climateColumns = sql`
      c.buurt_code AS code, c.name, c.wijk_type AS "wijkType", c.inhabitants, c.buildings,
      c.pct_heat_41_45::float8 AS "pctHeat41to45", c.pct_heat_46_50::float8 AS "pctHeat46to50",
      c.pct_heat_51_plus::float8 AS "pctHeat51Plus", c.pct_heat_46_plus::float8 AS "pctHeat46Plus",
      c.pct_heat_unknown::float8 AS "pctHeatUnknown",
      c.pct_rain_5_10cm::float8 AS "pctRain5to10cm", c.pct_rain_10_15cm::float8 AS "pctRain10to15cm",
      c.pct_rain_15_20cm::float8 AS "pctRain15to20cm", c.pct_rain_20_30cm::float8 AS "pctRain20to30cm",
      c.pct_rain_over_30cm::float8 AS "pctRainOver30cm", c.pct_rain_unknown::float8 AS "pctRainUnknown",
      c.pct_flood_up_to_20cm::float8 AS "pctFloodUpTo20cm", c.pct_flood_20_50cm::float8 AS "pctFlood20to50cm",
      c.pct_flood_50_200cm::float8 AS "pctFlood50to200cm", c.pct_flood_over_200cm::float8 AS "pctFloodOver200cm",
      c.pct_green::float8 AS "pctGreen", c.pct_paved::float8 AS "pctPaved", c.pct_shadow::float8 AS "pctShadow"
    `

    const climateNeighbourhoods = Effect.fn("HousingRepo.climateNeighbourhoods")(function* (
      measure: ClimateMeasure,
      order: RankingOrder,
      limit: number
    ) {
      const direction = order === "lowest" ? sql`ASC` : sql`DESC`
      const found = yield* rows(Counted(ClimateAreaRow))(
        yield* sql`
          SELECT ${climateColumns}, count(*) OVER ()::int AS total
          FROM ams_data.climate_buurten AS c
          ORDER BY ${climateMeasure[measure]} ${direction} NULLS LAST, c.name
          LIMIT ${limit}`
      )
      const { total, rows: neighbourhoods } = withTotal(found)
      return { total, neighbourhoods }
    })

    /**
     * The planned housing aggregated by buurt, joined to the climate the atlas records for that buurt by the
     * four-character code both use. The plans use the city's own buurt code (such as AA01), which is the tail of the
     * CBS code the atlas carries (BU0363AA01), so the join is on the last four characters. A plan whose code has no
     * atlas row is left out of the neighbourhoods and reported as unmatched.
     */
    const plannedClimate = Effect.fn("HousingRepo.plannedClimate")(function* (
      measure: PlannedClimateMeasure,
      order: RankingOrder,
      minUnits: number | undefined,
      limit: number
    ) {
      const direction = order === "lowest" ? sql`ASC` : sql`DESC`
      const found = yield* rows(Counted(PlannedClimateRow))(
        yield* sql`
            WITH planned AS (
              SELECT right(buurt_code, 4) AS buurt_code, count(*)::int AS projects,
                     coalesce(sum(total_units), 0)::int AS units,
                     coalesce(sum(coalesce(units_social_rent_corporation, 0)
                       + coalesce(units_social_rent_independent, 0)), 0)::int AS social_rent
              FROM ams_data.planned_housing
              WHERE buurt_code IS NOT NULL AND buurt_code <> ''
              GROUP BY 1
            )
            SELECT ${climateColumns}, planned.projects AS "plannedProjects",
                   planned.units AS "plannedUnits", planned.social_rent AS "plannedSocialRentUnits",
                   count(*) OVER ()::int AS total
            FROM ams_data.climate_buurten AS c
            JOIN planned ON planned.buurt_code = c.buurt_code
            WHERE ${minUnits === undefined ? sql`TRUE` : sql`planned.units >= ${minUnits}`}
            ORDER BY ${climateMeasure[measure]} ${direction} NULLS LAST, c.name
            LIMIT ${limit}`
      )
      const { total, rows: neighbourhoods } = withTotal(found)
      return { total, neighbourhoods }
    })

    /** The plans whose buurt the atlas does not cover, which the neighbourhood list therefore leaves out. */
    const unmatchedPlans = Effect.fn("HousingRepo.unmatchedPlans")(function* () {
      const [row] = yield* oneRow(UnmatchedPlansRow)(
        yield* sql`
          SELECT count(*)::int AS projects, coalesce(sum(total_units), 0)::int AS units
          FROM ams_data.planned_housing AS p
          WHERE p.buurt_code IS NULL OR p.buurt_code = ''
             OR NOT EXISTS (SELECT 1 FROM ams_data.climate_buurten AS c WHERE c.buurt_code = p.buurt_code)`
      )
      return row
    })

    return {
      datasets,
      districts,
      neighborhoods,
      plannedSnapshot,
      plannedProjects,
      plannedSummary,
      labelClasses,
      buildYearBands,
      buurten,
      energyLabelsSummary,
      energyLabelAtAddress,
      rentalRoomTypes,
      rentalNeighbourhoods,
      rentalListings,
      rentalSummary,
      housingAreaNames,
      housingStock,
      climateNeighbourhoods,
      plannedClimate,
      unmatchedPlans
    } as const
  })
}) {
  static readonly layer = Layer.effect(this, this.make)
}

{#
  One row per Amsterdam buurt in the latest Klimaateffectatlas buurtdashboard load. The atlas publishes, for each CBS
  buurt, the share of its area with a feels-like temperature in each class (PET from the AHN4 elevation model), the
  share that floods to each depth in a heavy rain shower, and the share that floods to each depth at an extremely small
  annual probability, beside green, paving, shade and inhabitants. The heat and rain shares arrive as fractions of the
  buurt and the flood shares as percentages; all are expressed here as percentages of the buurt. A class the atlas
  leaves empty is null, not zero. `buurt_code` is the four-character code the city's own registers and the planned
  housing use (BU0363AA01 -> AA01); `cbs_buurt_code` keeps the full CBS code.
#}
WITH latest AS (
    SELECT load_id, source_version
    FROM {{ source('raw_ams_data', 'load_manifest') }}
    WHERE load_id = {{ policyhuis_macros.latest_load('raw_ams_data', 'klimaateffectatlas_buurten') }}
)

SELECT
    record ->> 'buurtcode' AS cbs_buurt_code,
    right(record ->> 'buurtcode', 4) AS buurt_code,
    record ->> 'buurtnaam' AS name,
    record ->> 'Wijktype' AS wijk_type,
    (record ->> 'AANT_INW')::integer AS inhabitants,
    (record ->> 'BEV_DICHTH')::numeric AS inhabitants_per_km2,
    (record ->> 'Aantal_Panden')::integer AS buildings,
    (record ->> 'PET41tm45pAHN4')::numeric * 100 AS pct_heat_41_45,
    (record ->> 'PET46tm50pAHN4')::numeric * 100 AS pct_heat_46_50,
    (record ->> 'PET51pluspAHN4')::numeric * 100 AS pct_heat_51_plus,
    ((record ->> 'PET46tm50pAHN4')::numeric + (record ->> 'PET51pluspAHN4')::numeric) * 100 AS pct_heat_46_plus,
    (record ->> 'PET_NDpAHN4')::numeric * 100 AS pct_heat_unknown,
    (record ->> 'perc5_10mm')::numeric * 100 AS pct_rain_5_10cm,
    (record ->> 'perc10_15mm')::numeric * 100 AS pct_rain_10_15cm,
    (record ->> 'perc15_20mm')::numeric * 100 AS pct_rain_15_20cm,
    (record ->> 'perc20_30mm')::numeric * 100 AS pct_rain_20_30cm,
    (record ->> 'perc30mmME')::numeric * 100 AS pct_rain_over_30cm,
    (record ->> 'percNODATA')::numeric * 100 AS pct_rain_unknown,
    (record ->> 'P_tot20cm')::numeric AS pct_flood_up_to_20cm,
    (record ->> 'P_20tot50cm')::numeric AS pct_flood_20_50cm,
    (record ->> 'P_50tot200cm')::numeric AS pct_flood_50_200cm,
    (record ->> 'P_200pluscm')::numeric AS pct_flood_over_200cm,
    (record ->> 'Groen_PercLand')::numeric AS pct_green,
    (record ->> 'Steen_PercLand')::numeric AS pct_paved,
    (record ->> 'P_schaduw_fw')::numeric AS pct_shadow,
    (SELECT source_version FROM latest) AS source_version,
    geom,
    load_id
FROM {{ source('raw_ams_data', 'klimaateffectatlas_buurten') }}
WHERE load_id = (SELECT load_id FROM latest)

{#
  One row per Amsterdam buurt (neighborhood) from the Gebieden register, from the latest loaded snapshot. The
  identificatie is the BAG/gebieden buurt id carried on verblijfsobjecten; code is the human short code (such as
  AA01) and name is the neighborhood name.
#}
WITH latest AS (
    SELECT load_id, source_version
    FROM {{ source('raw_ams_data', 'load_manifest') }}
    WHERE load_id = {{ policyhuis_macros.latest_load('raw_ams_data', 'gebieden_buurten') }}
)

SELECT
    record ->> 'identificatie' AS buurt_id,
    record ->> 'code' AS code,
    record ->> 'naam' AS name,
    nullif(record ->> 'ligtInWijkId', '') AS wijk_id,
    (SELECT source_version FROM latest) AS source_version,
    load_id
FROM {{ source('raw_ams_data', 'gebieden_buurten') }}
WHERE load_id = (SELECT load_id FROM latest)

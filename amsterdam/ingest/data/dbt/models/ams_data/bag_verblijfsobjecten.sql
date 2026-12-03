{#
  One row per verblijfsobject (dwelling unit) in Amsterdam's BAG, from the latest loaded bulk export. The export is
  archived whole, but only the columns needed to join an object to its neighborhood are loaded. The neighborhood is the
  Amsterdam gebieden buurt identificatie as the BAG records it; `status` is the object's life-cycle state.
#}
WITH latest AS (
    SELECT load_id, source_version
    FROM {{ source('raw_ams_data', 'load_manifest') }}
    WHERE load_id = {{ policyhuis_macros.latest_load('raw_ams_data', 'bag_verblijfsobjecten') }}
),

objects AS (
    SELECT record, load_id
    FROM {{ source('raw_ams_data', 'bag_verblijfsobjecten') }}
    WHERE load_id = (SELECT load_id FROM latest)
)

SELECT
    record ->> 'Identificatie' AS bag_verblijfsobject_id,
    (record ->> 'Volgnummer')::integer AS volgnummer,
    nullif(record ->> 'Ligtinbuurtid', '') AS buurt_id,
    nullif(record ->> 'Statusomschrijving', '') AS status,
    nullif(record ->> 'Heefthoofdadresid', '') AS hoofdadres_id,
    (SELECT source_version FROM latest) AS source_version,
    load_id
FROM objects

{#
  One row per energy label the RVO register gives an Amsterdam address, from the latest EP-Online load. The
  raw load already keeps only the addresses of Amsterdam and of Weesp, which Amsterdam absorbed in 2022 and
  whose addresses kept its BAG municipality code (0457). An address is a dwelling unit (verblijfsobject), a
  berth (ligplaats) or a stand (standplaats): the register labels all three, each under its own BAG object ID.
  Each label is for one thermally zoned part of a building, so an address can hold several labels. The dates
  are the registration of the label, the date its energy performance was recorded, and the day it runs to. A
  label whose class the register has not recorded carries `unknown`, so a new-build label is counted rather
  than dropped. `source_version` is the register file's publication date.
#}
WITH latest AS (
    SELECT load_id, source_version
    FROM {{ source('raw_ams_data', 'load_manifest') }}
    WHERE load_id = {{ policyhuis_macros.latest_load('raw_ams_data', 'ep_online_energielabels') }}
),

labels AS (
    SELECT
        record,
        coalesce(
            nullif(record ->> 'BAGVerblijfsobjectID', ''),
            nullif(record ->> 'BAGLigplaatsID', ''),
            nullif(record ->> 'BAGStandplaatsID', '')
        ) AS bag_object_id,
        CASE
            WHEN nullif(record ->> 'BAGVerblijfsobjectID', '') IS NOT NULL THEN 'verblijfsobject'
            WHEN nullif(record ->> 'BAGLigplaatsID', '') IS NOT NULL THEN 'ligplaats'
            WHEN nullif(record ->> 'BAGStandplaatsID', '') IS NOT NULL THEN 'standplaats'
        END AS bag_object_type,
        CASE WHEN record ->> 'Bouwjaar' ~ '^[0-9]+$' THEN (record ->> 'Bouwjaar')::integer END AS build_year,
        load_id
    FROM {{ source('raw_ams_data', 'ep_online_energielabels') }}
    WHERE load_id = (SELECT load_id FROM latest)
)

SELECT
    substring(bag_object_id FROM 1 FOR 4) AS bag_prefix,
    bag_object_id,
    bag_object_type,
    record ->> 'Postcode' AS postcode,
    (record ->> 'Huisnummer')::integer AS house_number,
    nullif(record ->> 'Huisletter', '') AS house_letter,
    nullif(record ->> 'Huisnummertoevoeging', '') AS house_number_suffix,
    to_date(record ->> 'Registratiedatum', 'YYYYMMDD') AS registered_on,
    to_date(record ->> 'Opnamedatum', 'YYYYMMDD') AS recorded_on,
    to_date(record ->> 'GeldigTot', 'YYYYMMDD') AS valid_until,
    build_year,
    {{ build_year_band('build_year') }} AS build_year_band,
    coalesce(nullif(record ->> 'Energieklasse', ''), 'unknown') AS label,
    {{ energy_label_class("record ->> 'Energieklasse'") }} AS label_class,
    {{ decimal_comma("record ->> 'GebruiksoppervlakteThermischeZone'") }} AS surface,
    (SELECT source_version FROM latest) AS source_version,
    load_id
FROM labels

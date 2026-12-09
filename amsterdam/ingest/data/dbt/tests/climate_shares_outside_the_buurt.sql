{#
  A climate share outside the range the atlas publishes. Each measure is a share of a buurt, so a value below zero
  or above a hundred would mean the source changed its units; answers that compare or rank shares would then be
  wrong; the build fails instead. The publisher's own arithmetic leaves some shares a fraction above a hundred
  (such as 100.000000000248), so the test reads each to a millionth and keeps the published value untouched.
#}
SELECT DISTINCT c.buurt_code
FROM {{ ref('climate_buurten') }} AS c
CROSS JOIN LATERAL (
    VALUES
        (c.pct_heat_41_45), (c.pct_heat_46_50), (c.pct_heat_51_plus), (c.pct_heat_46_plus), (c.pct_heat_unknown),
        (c.pct_rain_5_10cm), (c.pct_rain_10_15cm), (c.pct_rain_15_20cm), (c.pct_rain_20_30cm),
        (c.pct_rain_over_30cm), (c.pct_rain_unknown),
        (c.pct_flood_up_to_20cm), (c.pct_flood_20_50cm), (c.pct_flood_50_200cm), (c.pct_flood_over_200cm),
        (c.pct_green), (c.pct_paved), (c.pct_shadow)
) AS share(value)
WHERE round(share.value::numeric, 6) < 0 OR round(share.value::numeric, 6) > 100

{#
  Buurten whose CBS code is not the city's code followed by the four-character code the model joins on. The planned
  housing and the city's registers use the short code (`AA01`), while the atlas publishes the CBS code
  (`BU0363AA01`), so the model derives one from the other; a buurt that breaks the rule would join to the wrong
  plans or to none; the build fails instead.
#}
SELECT cbs_buurt_code, buurt_code
FROM {{ ref('climate_buurten') }}
WHERE cbs_buurt_code <> 'BU0363' || buurt_code

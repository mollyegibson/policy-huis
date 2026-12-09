# Decision: verified source licences (BAG, EP-Online, Klimaateffectatlas and the Basiswetten Bestand)

**Status:** Verified and recorded, 2026-12-09. Corrects the licence values in the plans to match the publishers; no change to what is loaded.  
**Scope:** the Amsterdam sources whose licence the plans record, and whose terms need stating: BAG, EP-Online, the Klimaateffectatlas and the national law corpus from the Basiswetten Bestand.

## Decision

Record BAG as **CC0 1.0**, EP-Online as **custom webservice terms, not a Creative Commons licence**, the Klimaateffectatlas as **CC BY 4.0** with the publisher's requested attribution, and the Basiswetten Bestand as **CC-0 1.0**, each with the publisher's own evidence. Use these values in the source tables and in any future citation metadata.

## Evidence

| Source | Licence or terms | Evidence | Verified |
|---|---|---|---|
| BAG (national, PDOK/Kadaster) | **CC0 1.0** | The PDOK Atom feed declares `<rights>https://creativecommons.org/publicdomain/zero/1.0/deed.nl</rights>` on the feed and on every entry, including the XML extract and the GeoPackage: <https://service.pdok.nl/lv/bag/atom/bag.xml> | 2026-12-09 |
| BAG (Amsterdam DSO bulk) | No separate licence declared; **openbare data** | The dataset page states `Autorisatie: Geen; dit is openbare data.` and `Licentie: -`: <https://api.data.amsterdam.nl/v1/docs/datasets/bag@v1.html>. The extract is BAG data; the national rights declaration is CC0 and the municipal portal adds no separate terms. | 2026-12-09 |
| EP-Online (RVO) | **Custom terms**: free use, but no bulk redistribution of individual-level records | The API-key terms state: "De ter beschikking gestelde gegevens zijn vrij te gebruiken, tenzij de gegevens op individueel niveau aan derden worden verstrekt. Het is niet toegestaan de gegevens direct op individueel niveau herkenbaar in grote aantallen aan derden te leveren... Het is wel toegestaan gegevens op individueel niveau in grote aantallen indirect aan derden te leveren..." <https://apikey.ep-online.nl/Home/TermsOfUse> | 2026-12-09 |
| Klimaateffectatlas (CAS) | **CC BY 4.0**, attribution "Klimaateffectatlas, 2026" | The retrieving-data page states the data is available under CC BY 4.0 and asks for the credit "Klimaateffectatlas, 2026": <https://www.klimaateffectatlas.nl/en/retrieving-data>. The WFS and WMS capabilities name the same publisher, Stichting Climate Adaptation Services: <https://cas.cloud.sogelink.com/public/data/org/gws/YWFMLMWERURF/kea_public/wfs?service=wfs&request=getcapabilities> | 2026-12-09 |
| Basiswetten Bestand (Logius/KOOP) | **CC-0 1.0** | The dataset page records the licence as `CC-0 (1.0)` and every download as `CC-0 (1.0)`: <https://data.overheid.nl/dataset/basis-wetten-bestand>. The repository serves the same states the loader verifies against each regulation's manifest. | 2026-12-09 |

## Corrections

- **Netherlands Ingestion and Tools Plan:** BAG changed from `CC BY 4.0` to `CC0 1.0`; EP-Online changed from `CC BY 4.0` to `EP-Online terms (no bulk redistribution)`; the Klimaateffectatlas row now names the open WFS and the layer's date version.
- **Amsterdam Implementation Plan:** EP-Online's "Geen open licentie" expanded to state the actual restriction and link the terms; BAG's `CC0 1.0` kept and sourced to the PDOK rights declaration, with the Amsterdam dataset's "no separate licence" noted; the Klimaateffectatlas named as a confirmed source read through the WFS, with its attribution recorded; the Building Decree added to the documents corpus, with the Basiswetten Bestand's CC-0 recorded here.

## Consequences

**BAG (CC0 1.0).** No attribution is legally required, but PolicyHuis still cites Kadaster / Gemeente Amsterdam as the publisher, as it does for every source.

**EP-Online (custom terms).** The following controls apply:

1. The raw register file and any bulk individual-level export stay inside the project's controlled storage and are never served or redistributed as a dataset.
2. Individual labels may appear in answers and citations, because the terms allow indirect individual-level use in large numbers (for example, on a website). They must not be exposed as a downloadable copy of the source file.
3. The API key is personal and must not be shared with third parties; it stays in the project's `.env` and is never committed, logged or put in the manifest.

**Klimaateffectatlas (CC BY 4.0).** Attribution is required: answers and any published extract credit "Klimaateffectatlas, 2026", and the citation names Stichting Climate Adaptation Services as the publisher. The source's licence and publisher are recorded in the load manifest, and the citation carries the publisher and source URL, so the credit is reproducible from the repository.

**Basiswetten Bestand (CC-0 1.0).** No attribution is required, but PolicyHuis still cites the regulation's publisher, as it does for every source. The licence is recorded in each load manifest by the loader's `LICENSE` constant.

## Open items

- The suspect dates in the Netherlands source table, already flagged in that plan's open questions, remain the source owner's to confirm; they are unrelated to this licence check.
- CBS StatLine records `CC BY 4.0` in both plans; it agrees and was not re-checked in this pass.

# Decision: Wonen in Amsterdam license use (draft)

**Status:** Draft, needs project-owner confirmation before any load.  
**Date:** 2026-12-07  
**Scope:** Reuse of selected Wonen in Amsterdam (WiA) factsheets/reports published on OpenResearch Amsterdam in the PolicyHuis corpus (`ams-docs`).

## Sources and licenses

- WiA 2025 woningmarkt factsheet: `https://openresearch.amsterdam/nl/page/135067/factsheet-wonen-in-amsterdam-wia-2025-%E2%80%93-woningmarkt`
  - Page notice: `© factsheet woningmarkt 2025 - directie Wonen - CC BY-NC-SA Attribution-NonCommercial-ShareAlike`.
  - OpenResearch disclaimer/footer: published material is licensed under CC BY-NC-SA unless otherwise stated (`https://openresearch.amsterdam/nl/page/37565/disclaimer-van-openresearch`).
- O&S copyright page states O&S reports/data/texts/visualizations/publications are CC BY 4.0 unless otherwise noted (`https://onderzoek.amsterdam.nl/artikel/copyright`). This applies only to material published under that O&S notice; WiA factsheets on OpenResearch carry the CC BY-NC-SA notice.

## Intended use

PolicyHuis would ingest selected WiA factsheets as declared source documents: archive the original PDF/HTML source, extract text, split into passages, translate/embed for search, and answer user questions with excerpts and citations back to the original source.

## Project decision (draft)

PolicyHuis treats this intended use as compatible with the stated licenses when all conditions below are met.

### CC BY 4.0 (where applicable)

- Provide attribution to Onderzoek en Statistiek / Gemeente Amsterdam and the source document.
- Include the license reference (`https://creativecommons.org/licenses/by/4.0/`).
- Indicate if material was changed (extraction, passage splitting, machine translation).
- Do not imply endorsement by Gemeente Amsterdam / O&S.

### CC BY-NC-SA (WiA on OpenResearch)

- Provide attribution to the authors/publisher and the source document/URL.
- Use is non-commercial.
- If PolicyHuis distributes the WiA material or adaptations of it, distribute that material under the same CC BY-NC-SA license (or a compatible license as allowed by CC).
- Indicate if material was changed (extraction, passage splitting, machine translation).

## Required controls before load

1. Confirm the project use is non-commercial for the selected deployment/context.
2. Record attribution text per document (title, author/publisher, source URL, license, changes made).
3. Ensure the UI/API citation shows the source and license for WiA passages.
4. Do not redistribute the raw archived source outside the project's controlled storage except as allowed by the license; if excerpts/adaptations are distributed, include CC BY-NC-SA attribution and share-alike notice.
5. Keep the original Dutch text and record machine-translation model (existing PolicyHuis provenance rule).
6. Obtain project-owner confirmation of this decision and record confirmer/date in this file.

## Open items

- Confirm whether the intended PolicyHuis deployment is non-commercial in the CC BY-NC-SA sense.
- Confirm share-alike handling for stored/served excerpts and translations.
- If any selected WiA document has a different license notice, that notice controls.
"""Pages shaped like a Dutch housing ordinance and a report, as pypdf extracts them."""

import hashlib

from policyhuis_ingest.testing import pdf

ORDINANCE_PAGES = [
    [
        "Huisvestingsverordening Amsterdam 2024",
        "(June 5, 2026)",
        "Artikel 1.1 Begripsbepalingen",
        "In deze verordening wordt verstaan onder:",
        "a. woning: een woning als bedoeld in de wet;",
        "Artikel 1.2 Toepassingsgebied",
        "1. Deze verordening is van toepassing op de gemeente Amsterdam.",
        "2. Het college draagt zorg voor uitvoering.",
    ]
]

REPORT_PAGES = [
    [
        "Woningbouwplan Amsterdam",
        "(June 5, 2026)",
        "1. Inleiding",
        "Dit plan beschrijft de woningbouw in Amsterdam.",
        "2. Doelen",
        "Het doel is duizend woningen per jaar.",
    ]
]


def ordinance_pdf() -> bytes:
    return pdf(ORDINANCE_PAGES)


def report_pdf() -> bytes:
    return pdf(REPORT_PAGES)


BWB_ID = "BWBR0000001"
REPOSITORY = "https://repository.officiele-overheidspublicaties.nl"
LAW_LABEL = "2026-01-01_0"


def law_state() -> bytes:
    """A regulation's state, with one article in a chapter and paragraph and one numbered subdivision."""
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<toestand bwb-id="{BWB_ID}" inwerkingtreding="2026-01-01">
  <wetgeving soort="wet">
    <intitule>Wet van een datum, houdende regels over wonen (Voorbeeldwet)</intitule>
    <hoofdstuk label="Hoofdstuk 1">
      <kop><label>Hoofdstuk</label><nr status="officieel">1</nr><titel>Algemene bepalingen</titel></kop>
      <paragraaf label="§ 1">
        <kop><label>§</label><nr status="officieel">1</nr><titel>Begripsbepalingen</titel></kop>
        <artikel label="Artikel 1" bwb-ng-variabel-deel="/Hoofdstuk1/Paragraaf1/Artikel1" inwerking="2026-01-01">
          <kop><label>Artikel</label><nr status="officieel">1</nr></kop>
          <lid><lidnr status="officieel">1</lidnr><al>In deze wet wordt verstaan onder huurder: de huurder van een
            woonruimte.</al></lid>
        </artikel>
      </paragraaf>
    </hoofdstuk>
  </wetgeving>
</toestand>""".encode()


def law_responses() -> dict[str, bytes]:
    """A regulation's manifest and its state, keyed by the URLs the repository serves them at."""
    state = law_state()
    manifest = (
        f'<?xml version="1.0" encoding="utf-8"?><work label="{BWB_ID}" '
        f'_latestItem="{LAW_LABEL}/xml/{BWB_ID}_{LAW_LABEL}.xml"><expression label="{LAW_LABEL}">'
        "<metadata><datum_inwerkingtreding>2026-01-01</datum_inwerkingtreding>"
        '<einddatum>9999-12-31</einddatum></metadata><manifestation label="xml"><metadata>'
        f"<size>{len(state)}</size><hashcode>{hashlib.sha512(state).hexdigest()}</hashcode></metadata>"
        f'<item label="{BWB_ID}_{LAW_LABEL}.xml" _deleted="false" /></manifestation></expression></work>'
    ).encode()
    base = f"{REPOSITORY}/bwb/{BWB_ID}"
    return {
        f"{base}/manifest.xml": manifest,
        f"{base}/{LAW_LABEL}/xml/{BWB_ID}_{LAW_LABEL}.xml": state,
    }

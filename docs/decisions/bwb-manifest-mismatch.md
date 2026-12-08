# Decision: exclude five BWB regulations with stale manifests

**Status:** Accepted, 2026-12-08.  
**Scope:** the `wonen` legal area in `amsterdam/ingest/documents/config/areas.yaml` and the generated
`sources.wonen.yaml` and `corpus.wonen.yaml`.

## Decision

Exclude `BWBR0006656`, `BWBR0006657`, `BWBR0037891`, `BWBR0028053` and `BWBR0039181` from the generated `wonen` area
until KOOP republishes manifests whose `hashcode` and `size` match the files the repository serves.

The loader continues to verify every BWB state against its manifest and refuses any file it cannot verify. No
trust-on-first-use hash or other bypass is added.

## Evidence

For the 14 other `wonen` regulations, the manifest's `size` equals the served file's length and the SHA-512 matches.
For these five, the manifest's `size` is 1.6-3.5 KB while the repository serves 8.6-32.9 KB under the same state
label, and the SHA-512 mismatches for every state, including both states of `BWBR0037891`:

| Regulation | Manifest size | Served bytes |
|---|---:|---:|
| `BWBR0006656` Besluit huurprijswijziging gesubsidieerde onzelfstandige woonruimte | 2,307 | 15,859 |
| `BWBR0006657` Besluit wijziging huurprijzen woonwagens | 1,609 | 8,602 |
| `BWBR0037891` Wet doorstroming huurmarkt 2015 | 3,466 | 32,917 |
| `BWBR0028053` Wet kraken en leegstand | 2,857 | 24,116 |
| `BWBR0039181` Wet verduidelijking voorschriften woonboten | 2,500 | 15,473 |

The repository's `/xml/` result endpoint returns the same stale metadata, so no publisher hash verifies these files.
The served files are well-formed and parse (after `<enig-artikel>` support for `BWBR0006657`), so the content is
usable; only the publisher's hash is wrong. All five are in force (`einddatum 9999-12-31`).

## Consequences

- The 14 verifiable `wonen` regulations load and `ingest --area wonen` completes.
- The five are absent from the corpus. `Wet doorstroming huurmarkt 2015` is partly covered by the loaded `Wet vaste
  huurcontracten` and `Besluit specifieke groepen tijdelijke huurovereenkomst`; `Wet kraken en leegstand` has no
  loaded substitute.
- The loader's error names the byte-count disagreement, so a future stale manifest is diagnosed without inspecting
  the hashes.

## Re-adding

Re-add the five to `areas.yaml` only when one of these holds:

1. KOOP republishes manifests whose `hashcode`/`size` match the served files. Report the five IDs through
   `https://www.overheid.nl/contact?subject=wetten_overheid_nl`.
2. The five are loaded from the Basiswetten Bestand basisset (about 14 GB zipped, on request from KOOP) and its
   manifests verify the files.
3. Another source publishes a verifiable hash for the files.

Do not add a trust-on-first-use hash or otherwise bypass verification.

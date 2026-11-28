import type { Citation } from "@policyhuis/protocol/Citation"

/**
 * How a citation compares with the one sent earlier in the question under the same `citationId`:
 * - `same`: identical.
 * - `fuller`: only the quote differs, and the later quote contains the earlier one, as a provision's full text contains
 *   the first sentence an outline quotes; it replaces the earlier citation.
 * - `shorter`: the reverse of `fuller`; the earlier citation stands.
 * - `conflicting`: any other difference, which means a server gave one ID two meanings.
 */
export type CitationRepeat = "same" | "fuller" | "shorter" | "conflicting"

export const compareRepeat = (earlier: Citation, later: Citation): CitationRepeat => {
  if (JSON.stringify(earlier) === JSON.stringify(later)) return "same"
  if (JSON.stringify({ ...earlier, quote: null }) !== JSON.stringify({ ...later, quote: null })) return "conflicting"
  const before = earlier.quote ?? ""
  const after = later.quote ?? ""
  if (after.includes(before)) return "fuller"
  if (before.includes(after)) return "shorter"
  return "conflicting"
}

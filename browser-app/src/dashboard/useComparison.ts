import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"

import type { LatestComparison } from "@policyhuis/protocol/EvaluationsApi"

import { comparisonAtom } from "./comparisonAtom.ts"

/** Where the dashboard's data stands: loading, failed, nothing posted yet, or the latest comparison. */
export type ComparisonState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "empty" }
  | { readonly status: "ready"; readonly comparison: LatestComparison }

/** The latest comparison, fetched once per page load, and a way to fetch it again after a failure. */
export const useComparison = (): { readonly state: ComparisonState; readonly retry: () => void } => {
  const result = useAtomValue(comparisonAtom)
  const retry = useAtomRefresh(comparisonAtom)
  if (AsyncResult.isSuccess(result)) {
    return {
      state: result.value === null ? { status: "empty" } : { status: "ready", comparison: result.value },
      retry
    }
  }
  return { state: AsyncResult.isFailure(result) ? { status: "failed" } : { status: "loading" }, retry }
}

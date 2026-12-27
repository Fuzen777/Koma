import { strings } from "./strings"

/** Bars in the effort meter, one per level from low to max. */
export const REASONING_EFFORT_BARS = 5

const FILLED_BARS: Record<string, number> = {
  minimal: 1,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
}

export interface ReasoningEffortDisplay {
  label: string
  /** Filled bars, or null for a level Koma can't rank. */
  filledBars: number | null
}

/** How to show a comment's effort, or null when it wasn't recorded. */
export function describeReasoningEffort(
  effort: string | null | undefined,
): ReasoningEffortDisplay | null {
  const level = effort?.trim().toLowerCase()
  if (!level) {
    return null
  }
  return {
    label: strings.reasoningEffort.levels[level] ?? level,
    filledBars: FILLED_BARS[level] ?? null,
  }
}

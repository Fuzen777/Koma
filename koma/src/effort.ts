import type { Effort } from "./bindings/Effort"

/** Effort sizes, smallest first. */
export const EFFORT_VALUES: ReadonlyArray<Effort> = ["xs", "s", "m", "l", "xl"]

/** Filter value matching tasks without an estimate. */
export const EFFORT_NOT_ESTIMATED = "none"

/** A size or `none`; `null` keeps every task. */
export type EffortFilterValue = Effort | typeof EFFORT_NOT_ESTIMATED | null

export function formatEffort(effort: Effort): string {
  return effort.toUpperCase()
}

export function parseEffortFilter(raw: string): EffortFilterValue {
  if (raw === EFFORT_NOT_ESTIMATED) {
    return EFFORT_NOT_ESTIMATED
  }
  return EFFORT_VALUES.find((value) => value === raw) ?? null
}

export function matchesEffortFilter(
  effort: Effort | null | undefined,
  filter: EffortFilterValue,
): boolean {
  if (filter === null) {
    return true
  }
  if (filter === EFFORT_NOT_ESTIMATED) {
    return !effort
  }
  return effort === filter
}

/** Compares two estimates by size; unestimated tasks compare as `null` so callers can sort them last. */
export function effortRank(effort: Effort | null | undefined): number | null {
  return effort ? EFFORT_VALUES.indexOf(effort) : null
}

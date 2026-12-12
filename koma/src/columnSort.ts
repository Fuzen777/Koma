import type { BoardGrouping } from "./bindings/BoardGrouping"
import type { SortPrefs } from "./bindings/SortPrefs"
import type { StatusGroup } from "./bindings/StatusGroup"

export function columnSortKey(grouping: BoardGrouping, columnId: string): string {
  return `${grouping}:${columnId.toLowerCase()}`
}

/** Done keeps its closed-date cutoff order and does not accept a sort override. */
export function canOverrideColumnSort(column: { statusGroup?: StatusGroup }): boolean {
  return column.statusGroup !== "done"
}

export function resolveColumnSort(
  boardSort: SortPrefs,
  columnSorts: Record<string, SortPrefs> | undefined,
  grouping: BoardGrouping,
  columnId: string,
): { sort: SortPrefs; isOverride: boolean } {
  const override = columnSorts?.[columnSortKey(grouping, columnId)]
  if (!override) {
    return { sort: boardSort, isOverride: false }
  }
  return { sort: override, isOverride: true }
}

export function setColumnSortOverride(
  columnSorts: Record<string, SortPrefs> | undefined,
  grouping: BoardGrouping,
  columnId: string,
  next: SortPrefs | null,
): Record<string, SortPrefs> {
  const updated = { ...(columnSorts ?? {}) }
  const key = columnSortKey(grouping, columnId)
  if (next === null) {
    delete updated[key]
  } else {
    updated[key] = next
  }
  return updated
}

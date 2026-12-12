import { describe, expect, it } from "vitest"
import type { SortPrefs } from "./bindings/SortPrefs"
import {
  canOverrideColumnSort,
  columnSortKey,
  resolveColumnSort,
  setColumnSortOverride,
} from "./columnSort"

const boardSort: SortPrefs = {
  key: "manual",
  descending: false,
  ready_first: false,
  custom_rules: [],
}

const prioritySort: SortPrefs = {
  key: "priority",
  descending: true,
  ready_first: true,
  custom_rules: [],
}

describe("columnSort", () => {
  it("resolves overrides per grouping and column ID, falling back to board sort", () => {
    const map = setColumnSortOverride(undefined, "status", "Pending", prioritySort)
    expect(columnSortKey("status", "Pending")).toBe("status:pending")

    expect(resolveColumnSort(boardSort, map, "status", "pending")).toEqual({
      sort: prioritySort,
      isOverride: true,
    })
    expect(resolveColumnSort(boardSort, map, "status", "current")).toEqual({
      sort: boardSort,
      isOverride: false,
    })
    expect(resolveColumnSort(boardSort, map, "type", "pending")).toEqual({
      sort: boardSort,
      isOverride: false,
    })

    const cleared = setColumnSortOverride(map, "status", "pending", null)
    expect(cleared).toEqual({})
    expect(resolveColumnSort(boardSort, cleared, "status", "pending").isOverride).toBe(false)
  })

  it("disallows sort overrides on Done columns", () => {
    expect(canOverrideColumnSort({ statusGroup: "done" })).toBe(false)
    expect(canOverrideColumnSort({ statusGroup: "pending" })).toBe(true)
    expect(canOverrideColumnSort({})).toBe(true)
  })
})

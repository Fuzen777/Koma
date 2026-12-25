import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import {
  arrangeProjects,
  canDragReorderSidebarProjects,
  isSidebarSortFilterActive,
  moveProjectUid,
  orderProjects,
} from "./projectOrder"

function project(uid: string): ProjectSummary {
  return { uid } as ProjectSummary
}

function makeScopedProject(
  uid: string,
  name: string,
  overrides: Partial<ProjectSummary> = {},
): ProjectSummary {
  return {
    uid,
    name,
    open_count: 0,
    triage_count: 0,
    pending_count: 0,
    active_count: 0,
    review_count: 0,
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
    ...overrides,
  } as ProjectSummary
}

describe("orderProjects", () => {
  const incoming = [project("a"), project("b"), project("c"), project("d")]

  it("keeps the incoming order without a saved order", () => {
    expect(orderProjects(incoming, []).map((p) => p.uid)).toEqual(["a", "b", "c", "d"])
  })

  it("applies the saved order and appends new projects in their incoming order", () => {
    expect(orderProjects(incoming, ["c", "gone", "a"]).map((p) => p.uid)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ])
  })
})

describe("moveProjectUid", () => {
  it("moves a project down or up to the hovered position", () => {
    expect(moveProjectUid(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"])
    expect(moveProjectUid(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"])
  })

  it("returns null when nothing moves", () => {
    expect(moveProjectUid(["a", "b"], "a", "a")).toBeNull()
    expect(moveProjectUid(["a", "b"], "x", "a")).toBeNull()
  })
})

describe("arrangeProjects", () => {
  const incoming = [
    makeScopedProject("a", "zeta", {
      open_count: 2,
      triage_count: 1,
      pending_count: 1,
      last_activity: "2026-01-01T00:00:00Z",
      open_last_activity: "2026-01-01T00:00:00Z",
      triage_last_activity: "2026-04-01T00:00:00Z",
      pending_last_activity: "2026-01-01T00:00:00Z",
    }),
    makeScopedProject("b", "Alpha", {
      open_count: 0,
      last_activity: null,
    }),
    makeScopedProject("c", "beta", {
      open_count: 1,
      triage_count: 1,
      review_count: 1,
      last_activity: "2026-03-01T00:00:00Z",
      open_last_activity: "2026-03-01T00:00:00Z",
      triage_last_activity: "2026-02-01T00:00:00Z",
      review_last_activity: "2026-03-01T00:00:00Z",
    }),
    makeScopedProject("d", "Gamma", {
      open_count: 1,
      active_count: 1,
      last_activity: "2026-02-01T00:00:00Z",
      open_last_activity: "2026-02-01T00:00:00Z",
      active_last_activity: "2026-02-01T00:00:00Z",
    }),
  ]

  it("keeps the manual order with pinned projects first", () => {
    const arranged = arrangeProjects(incoming, {
      savedOrder: ["d", "c"],
      sort: "manual",
      pinned: ["a"],
    })
    expect(arranged.map((p) => p.uid)).toEqual(["a", "d", "c", "b"])
  })

  it("sorts by last activity, projects without tasks last, pinned still first", () => {
    const arranged = arrangeProjects(incoming, {
      savedOrder: [],
      sort: "last_activity",
      pinned: ["b"],
    })
    expect(arranged.map((p) => p.uid)).toEqual(["b", "c", "d", "a"])
  })

  it("sorts alphabetically case-insensitively with pinned projects first", () => {
    const arranged = arrangeProjects(incoming, {
      savedOrder: [],
      sort: "alphabetical",
      pinned: ["a"],
    })
    expect(arranged.map((p) => p.uid)).toEqual(["a", "b", "c", "d"])
  })

  it("uses per-scope timestamps when sorting by last activity and hides empty projects", () => {
    const hidden = arrangeProjects(incoming, {
      savedOrder: [],
      sort: "last_activity",
      pinned: ["b"],
      scope: "triage",
      hideEmpty: true,
    })
    expect(hidden.map((p) => p.uid)).toEqual(["a", "c"])

    const allScopeWithHide = arrangeProjects(incoming, {
      savedOrder: [],
      sort: "manual",
      pinned: [],
      scope: "all",
      hideEmpty: true,
    })
    expect(allScopeWithHide.map((p) => p.uid)).toEqual(["a", "b", "c", "d"])
  })

  it("moves non-matching projects below matching ones when hideEmpty is false", () => {
    const arranged = arrangeProjects(incoming, {
      savedOrder: [],
      sort: "alphabetical",
      pinned: [],
      scope: "triage",
      hideEmpty: false,
    })
    expect(arranged.map((p) => p.uid)).toEqual(["c", "a", "b", "d"])

    const manualKept = arrangeProjects(incoming, {
      savedOrder: ["d", "b", "c", "a"],
      sort: "last_activity",
      pinned: [],
      scope: "review",
      hideEmpty: false,
    })
    expect(manualKept.map((p) => p.uid)).toEqual(["c", "d", "b", "a"])
  })

  it("reports active filter state and drag-reorder eligibility", () => {
    expect(isSidebarSortFilterActive("manual", "all")).toBe(false)
    expect(isSidebarSortFilterActive("alphabetical", "all")).toBe(true)
    expect(isSidebarSortFilterActive("manual", "triage")).toBe(true)

    expect(canDragReorderSidebarProjects("manual", "all")).toBe(true)
    expect(canDragReorderSidebarProjects("last_activity", "all")).toBe(false)
    expect(canDragReorderSidebarProjects("alphabetical", "all")).toBe(false)
    expect(canDragReorderSidebarProjects("manual", "pending")).toBe(false)
  })
})

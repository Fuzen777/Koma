import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import {
  arrangeProjects,
  arrangeSubprojects,
  canDragReorderProject,
  canDragReorderSidebarProjects,
  canMoveProjectPair,
  isSidebarSortFilterActive,
  moveProjectUid,
  moveSubproject,
  orderProjects,
  togglePinnedSubproject,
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

  it("keeps pinned projects in manual order when excludePinned is true while sorting unpinned", () => {
    const arrangedAlpha = arrangeProjects(incoming, {
      savedOrder: ["a", "c", "d", "b"],
      sort: "alphabetical",
      pinned: ["a", "c"],
      excludePinned: true,
    })
    expect(arrangedAlpha.map((p) => p.uid)).toEqual(["a", "c", "b", "d"])

    const arrangedActivity = arrangeProjects(incoming, {
      savedOrder: ["b", "a", "d", "c"],
      sort: "last_activity",
      pinned: ["b", "a"],
      excludePinned: true,
    })
    expect(arrangedActivity.map((p) => p.uid)).toEqual(["b", "a", "c", "d"])

    const sortedWithPinned = arrangeProjects(incoming, {
      savedOrder: ["a", "c", "d", "b"],
      sort: "alphabetical",
      pinned: ["a", "c"],
      excludePinned: false,
    })
    expect(sortedWithPinned.map((p) => p.uid)).toEqual(["c", "a", "b", "d"])
  })

  it("still filters pinned projects by scope and hideEmpty while keeping manual order", () => {
    const kept = arrangeProjects(incoming, {
      savedOrder: ["b", "a", "c", "d"],
      sort: "last_activity",
      pinned: ["b", "a", "c"],
      scope: "triage",
      hideEmpty: false,
      excludePinned: true,
    })
    expect(kept.map((p) => p.uid)).toEqual(["a", "c", "b", "d"])

    const hidden = arrangeProjects(incoming, {
      savedOrder: ["b", "a", "c", "d"],
      sort: "last_activity",
      pinned: ["b", "a", "c"],
      scope: "triage",
      hideEmpty: true,
      excludePinned: true,
    })
    expect(hidden.map((p) => p.uid)).toEqual(["a", "c"])
  })

  it("allows pinned-only drag reordering under non-manual sort when excludePinned is true", () => {
    expect(
      canDragReorderProject("p1", {
        sort: "alphabetical",
        scope: "all",
        pinned: ["p1", "p2"],
        excludePinned: true,
      }),
    ).toBe(true)
    expect(
      canDragReorderProject("u1", {
        sort: "alphabetical",
        scope: "all",
        pinned: ["p1", "p2"],
        excludePinned: true,
      }),
    ).toBe(false)
    expect(
      canDragReorderProject("p1", {
        sort: "alphabetical",
        scope: "triage",
        pinned: ["p1", "p2"],
        excludePinned: true,
      }),
    ).toBe(false)
    expect(
      canMoveProjectPair("p1", "p2", {
        sort: "last_activity",
        scope: "all",
        pinned: ["p1", "p2"],
        excludePinned: true,
      }),
    ).toBe(true)
    expect(
      canMoveProjectPair("p1", "u1", {
        sort: "last_activity",
        scope: "all",
        pinned: ["p1", "p2"],
        excludePinned: true,
      }),
    ).toBe(false)
    expect(
      canMoveProjectPair("p1", "p2", {
        sort: "last_activity",
        scope: "all",
        pinned: ["p1", "p2"],
        excludePinned: false,
      }),
    ).toBe(false)
  })
})

describe("subproject order", () => {
  const counts = (subproject: string, last_activity: string | null) => ({ subproject, last_activity })
  const withSubprojects = {
    uid: "p",
    config: {
      subprojects: [
        { id: "core", name: "Core" },
        { id: "old", name: "Old", archived: true },
        { id: "app", name: "App" },
        { id: "docs", name: "Docs" },
        { id: "cli", name: "CLI" },
      ],
    },
    subproject_counts: [
      counts("core", "2026-01-02T00:00:00Z"),
      counts("app", "2026-01-01T00:00:00Z"),
      counts("docs", null),
      counts("cli", "2026-01-03T00:00:00Z"),
    ],
  } as unknown as ProjectSummary
  const arrange = (options: Partial<Parameters<typeof arrangeSubprojects>[1]>) =>
    arrangeSubprojects(withSubprojects, {
      savedOrder: undefined,
      sort: "manual",
      pinned: [],
      excludePinned: true,
      ...options,
    }).map((sub) => sub.id)

  it("keeps the project's order until one is saved, without archived subprojects", () => {
    expect(arrange({})).toEqual(["core", "app", "docs", "cli"])
    expect(arrange({ savedOrder: ["cli", "gone", "app"] })).toEqual(["cli", "app", "core", "docs"])
  })

  it("follows the project sort", () => {
    expect(arrange({ sort: "alphabetical" })).toEqual(["app", "cli", "core", "docs"])
    expect(arrange({ sort: "last_activity" })).toEqual(["cli", "core", "app", "docs"])
  })

  it("keeps pinned subprojects first, sorted only when they are not excluded", () => {
    const pinned = ["docs", "app"]
    const savedOrder = ["docs", "app", "core", "cli"]
    expect(arrange({ pinned })).toEqual(["app", "docs", "core", "cli"])
    expect(arrange({ pinned, savedOrder, sort: "alphabetical" })).toEqual([
      "docs",
      "app",
      "cli",
      "core",
    ])
    expect(arrange({ pinned, savedOrder, sort: "alphabetical", excludePinned: false })).toEqual([
      "app",
      "docs",
      "cli",
      "core",
    ])
  })

  it("saves every subproject's place when one moves", () => {
    expect(moveSubproject(withSubprojects, undefined, "cli", "core")).toEqual([
      "cli",
      "core",
      "old",
      "app",
      "docs",
    ])
    expect(moveSubproject(withSubprojects, undefined, "cli", "cli")).toBeNull()
  })

  it("pins and unpins within one project", () => {
    const pinned = togglePinnedSubproject({ other: ["x"] }, "p", "cli")
    expect(pinned).toEqual({ other: ["x"], p: ["cli"] })
    expect(togglePinnedSubproject(pinned, "p", "cli")).toEqual({ other: ["x"] })
  })
})

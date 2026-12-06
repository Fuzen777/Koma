import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import { arrangeProjects, moveProjectUid, orderProjects } from "./projectOrder"

function project(uid: string): ProjectSummary {
  return { uid } as ProjectSummary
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
  const withActivity = (uid: string, last_activity: string | null) =>
    ({ uid, last_activity }) as ProjectSummary
  const incoming = [
    withActivity("a", "2026-01-01T00:00:00Z"),
    withActivity("b", null),
    withActivity("c", "2026-03-01T00:00:00Z"),
    withActivity("d", "2026-02-01T00:00:00Z"),
  ]

  it("keeps the manual order with pinned projects first", () => {
    const arranged = arrangeProjects(incoming, { savedOrder: ["d", "c"], sort: "manual", pinned: ["a"] })
    expect(arranged.map((p) => p.uid)).toEqual(["a", "d", "c", "b"])
  })

  it("sorts by last activity, projects without tasks last, pinned still first", () => {
    const arranged = arrangeProjects(incoming, { savedOrder: [], sort: "last_activity", pinned: ["b"] })
    expect(arranged.map((p) => p.uid)).toEqual(["b", "c", "d", "a"])
  })
})

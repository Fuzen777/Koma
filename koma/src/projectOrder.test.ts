import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import { moveProjectUid, orderProjects } from "./projectOrder"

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

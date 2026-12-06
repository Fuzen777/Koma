import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import { getSidebarBadges, getSubprojectBadges } from "./sidebarBadges"

const project = {
  open_count: 6,
  triage_count: 2,
  active_count: 0,
  review_count: 1,
  subproject_counts: [{ subproject: "android", triage: 1, pending: 0, active: 2, review: 0 }],
} as ProjectSummary

describe("sidebar badges", () => {
  it("keeps a fixed group order and drops zero counts", () => {
    expect(getSidebarBadges(project, ["review", "active", "triage", "pending"])).toEqual([
      { group: "triage", count: 2 },
      { group: "pending", count: 3 },
      { group: "review", count: 1 },
    ])
  })

  it("shows only the chosen groups", () => {
    expect(getSidebarBadges(project, ["review"])).toEqual([{ group: "review", count: 1 }])
    expect(getSidebarBadges(project, [])).toEqual([])
  })

  it("gives subprojects the same badges from their own counts", () => {
    expect(getSubprojectBadges(project, "Android", ["triage", "active", "review"])).toEqual([
      { group: "triage", count: 1 },
      { group: "active", count: 2 },
    ])
    expect(getSubprojectBadges(project, "script", ["triage"])).toEqual([])
  })
})

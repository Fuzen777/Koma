import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import {
  getSidebarBadges,
  getSubprojectAgentReadyCounts,
  getSubprojectBadges,
  resolveAgentReadyBadgeState,
} from "./sidebarBadges"

const project = {
  open_count: 6,
  triage_count: 2,
  active_count: 0,
  review_count: 1,
  agent_ready_count: 2,
  agent_unready_count: 3,
  subproject_counts: [
    { subproject: "android", triage: 1, pending: 0, active: 2, review: 0, agent_ready: 1, agent_unready: 0, last_activity: null },
  ],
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

  it("resolves all four states of the Agent Ready split pill", () => {
    expect(resolveAgentReadyBadgeState(0, 0)).toBeNull()
    expect(resolveAgentReadyBadgeState(4, 0)).toEqual({ kind: "all-ready", ready: 4 })
    expect(resolveAgentReadyBadgeState(2, 3)).toEqual({ kind: "partial", ready: 2, unready: 3 })
    expect(resolveAgentReadyBadgeState(0, 5)).toEqual({ kind: "all-unready", ready: 0, unready: 5 })
    expect(getSubprojectAgentReadyCounts(project, "Android")).toEqual({ ready: 1, unready: 0 })
    expect(getSubprojectAgentReadyCounts(project, "missing")).toEqual({ ready: 0, unready: 0 })
  })
})

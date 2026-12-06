import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import { getNonEmptyGroups, getProjectGroupCounts } from "./projectStats"

describe("project stats", () => {
  it("derives the pending count from the open total", () => {
    const project = {
      open_count: 10,
      triage_count: 2,
      active_count: 3,
      review_count: 1,
    } as ProjectSummary
    expect(getProjectGroupCounts(project)).toEqual({
      triage: 2,
      pending: 4,
      active: 3,
      review: 1,
    })
  })

  it("keeps only non-empty groups, in pipeline order", () => {
    expect(getNonEmptyGroups({ triage: 0, pending: 4, active: 0, review: 2 })).toEqual([
      { key: "pending", count: 4 },
      { key: "review", count: 2 },
    ])
    expect(getNonEmptyGroups({ triage: 0, pending: 0, active: 0, review: 0 })).toEqual([])
  })
})

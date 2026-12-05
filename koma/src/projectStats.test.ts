import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import { getProjectGroupCounts } from "./projectStats"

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
})

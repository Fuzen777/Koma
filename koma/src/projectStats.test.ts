import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { getLastActivityByProject, getProjectGroupCounts } from "./projectStats"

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

  it("keeps the latest task change per project", () => {
    const record = (projectUid: string, updatedAt: string) =>
      ({ project_uid: projectUid, task: { updated_at: updatedAt } }) as TaskRecord
    const latest = getLastActivityByProject([
      record("a", "2026-11-01T10:00:00Z"),
      record("a", "2026-12-01T10:00:00Z"),
      record("b", "2026-10-05T10:00:00Z"),
      record("a", "2026-11-20T10:00:00Z"),
    ])
    expect(latest.get("a")).toBe("2026-12-01T10:00:00Z")
    expect(latest.get("b")).toBe("2026-10-05T10:00:00Z")
    expect(latest.has("c")).toBe(false)
  })
})

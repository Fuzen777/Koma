import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SubprojectDef } from "./bindings/SubprojectDef"
import {
  hasVisibleSidebarSubprojects,
  sidebarProjectRowPaddingClass,
} from "./sidebarProjectAlignment"

function makeProject(uid: string, subprojects: SubprojectDef[] = []): ProjectSummary {
  return {
    uid,
    path: `repo/${uid}`,
    name: uid,
    prefix: "TST",
    next_id: 1,
    is_pinned: false,
    is_archived: false,
    last_branch: null,
    config: {
      schema_version: 1,
      name: uid,
      prefix: "TST",
      next_id: 1,
      default_template: null,
      types: [],
      statuses: [],
      labels: [],
      templates: [],
      subprojects,
    },
    open_count: 0,
    review_count: 0,
    triage_count: 0,
    pending_count: 0,
    active_count: 0,
    agent_ready_count: 0,
    agent_unready_count: 0,
    divergence_count: 0,
    subproject_counts: [],
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
    inheritance: "legacy",
  }
}

describe("sidebarProjectAlignment", () => {
  it("detects when any visible project has active subprojects", () => {
    const empty = makeProject("empty")
    const archivedOnly = makeProject("archived", [
      { id: "old", name: "Old", archived: true },
    ])
    const withActive = makeProject("active", [
      { id: "ui", name: "UI", archived: false },
    ])

    expect(hasVisibleSidebarSubprojects([])).toBe(false)
    expect(hasVisibleSidebarSubprojects([empty, archivedOnly])).toBe(false)
    expect(hasVisibleSidebarSubprojects([empty, withActive])).toBe(true)
  })

  it("computes row padding classes for collapsed and expanded states", () => {
    expect(sidebarProjectRowPaddingClass(true, true)).toBe("justify-center px-0")
    expect(sidebarProjectRowPaddingClass(true, false)).toBe("justify-center px-0")
    expect(sidebarProjectRowPaddingClass(false, true)).toBe("justify-between gap-2 pr-2.5 pl-6")
    expect(sidebarProjectRowPaddingClass(false, false)).toBe("justify-between gap-2 pr-2.5 pl-2.5")
  })
})

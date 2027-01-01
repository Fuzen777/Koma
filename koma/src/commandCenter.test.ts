import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  computeCommandCenterSummary,
  createCustomSection,
  createSectionFromPreset,
  reorderSections,
  resolveCommandCenterSections,
  sanitizeSelectedProjects,
  selectSectionTasks,
  toggleSelectedProject,
} from "./commandCenter"

const NOW_MS = Date.parse("2026-12-12T12:00:00Z")

function makeTask(
  id: string,
  statusGroup: StatusGroup,
  overrides: Partial<TaskRecord["task"]> & { project_uid?: string } = {},
): TaskRecord {
  const { project_uid = "proj-1", ...taskOverrides } = overrides
  return {
    internal_uid: `uid-${id}`,
    project_uid,
    project_name: project_uid === "proj-2" ? "Beta" : "Alpha",
    project_prefix: project_uid === "proj-2" ? "BETA" : "ALPH",
    status_group: statusGroup,
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: `Task ${id}`,
      description: "",
      type: "feature",
      status: statusGroup,
      priority: 5,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-11T10:00:00Z",
      closed_at: statusGroup === "done" ? "2026-12-10T10:00:00Z" : null,
      ...taskOverrides,
    },
  }
}

describe("commandCenter helpers", () => {
  it("shows no section until the person adds one, and keeps saved ones as they are", () => {
    expect(resolveCommandCenterSections(undefined)).toEqual([])
    expect(resolveCommandCenterSections([])).toEqual([])
    const saved = [createSectionFromPreset("stale", []), createCustomSection([])]
    expect(resolveCommandCenterSections(saved)).toEqual(saved)
  })

  it("evaluates Ready to Start preset by excluding blocked tasks, non-pending tasks, and concerns", () => {
    const readyHigh = makeTask("ALPH-001", "pending", { priority: 8 })
    const readyLow = makeTask("ALPH-002", "pending", { priority: 4 })
    const blocker = makeTask("ALPH-003", "active")
    const blockedPending = makeTask("ALPH-004", "pending", {
      priority: 10,
      blocked_by: ["ALPH-003"],
    })
    const concernPending = makeTask("ALPH-005", "pending", { type: "concern", priority: 9 })
    const allTasks = [readyHigh, readyLow, blocker, blockedPending, concernPending]

    const section = createSectionFromPreset("ready-to-start", [])
    const picked = selectSectionTasks(section, allTasks, allTasks, NOW_MS)
    expect(picked.map((t) => t.task.id)).toEqual(["ALPH-001", "ALPH-002"])
  })

  it("evaluates Quick Wins, Recently Done, and Stale presets accurately", () => {
    const quickWin = makeTask("ALPH-001", "pending", { labels: ["quick-win"] })
    const recentDone = makeTask("ALPH-002", "done", { closed_at: "2026-12-10T10:00:00Z" })
    const oldDone = makeTask("ALPH-003", "done", { closed_at: "2026-11-20T10:00:00Z" })
    const staleOpen = makeTask("ALPH-004", "pending", {
      created_at: "2026-10-01T10:00:00Z",
      updated_at: "2026-10-15T10:00:00Z",
    })
    const freshOpen = makeTask("ALPH-005", "active", {
      updated_at: "2026-12-11T10:00:00Z",
    })
    const quietOngoing = makeTask("ALPH-006", "pending", {
      labels: ["ongoing"],
      created_at: "2026-10-01T10:00:00Z",
      updated_at: "2026-10-15T10:00:00Z",
    })
    const tasks = [quickWin, recentDone, oldDone, staleOpen, freshOpen, quietOngoing]

    expect(
      selectSectionTasks(createSectionFromPreset("quick-wins", []), tasks, tasks, NOW_MS).map(
        (t) => t.task.id,
      ),
    ).toEqual(["ALPH-001"])

    expect(
      selectSectionTasks(createSectionFromPreset("recently-done", []), tasks, tasks, NOW_MS).map(
        (t) => t.task.id,
      ),
    ).toEqual(["ALPH-002"])

    expect(
      selectSectionTasks(createSectionFromPreset("stale", []), tasks, tasks, NOW_MS).map(
        (t) => t.task.id,
      ),
    ).toEqual(["ALPH-004"])
  })

  it("computes summary counts scoped by selected projects and recent done window", () => {
    const tasks = [
      makeTask("ALPH-001", "triage", { project_uid: "proj-1" }),
      makeTask("ALPH-002", "pending", { project_uid: "proj-1" }),
      makeTask("ALPH-003", "active", { project_uid: "proj-1" }),
      makeTask("ALPH-004", "review", { project_uid: "proj-2" }),
      makeTask("ALPH-005", "done", {
        project_uid: "proj-1",
        closed_at: "2026-12-11T09:00:00Z",
      }),
      makeTask("ALPH-006", "done", {
        project_uid: "proj-1",
        closed_at: "2026-11-01T09:00:00Z",
      }),
      makeTask("ALPH-007", "review", { project_uid: "proj-1", labels: ["ongoing"] }),
    ]

    expect(computeCommandCenterSummary(tasks, [], NOW_MS)).toEqual({
      triage: 1,
      pending: 1,
      active: 1,
      review: 1,
      doneThisWeek: 1,
    })
    expect(computeCommandCenterSummary(tasks, ["proj-1"], NOW_MS)).toEqual({
      triage: 1,
      pending: 1,
      active: 1,
      review: 0,
      doneThisWeek: 1,
    })
  })

  it("generates collision-free IDs, reorders sections, and toggles/sanitizes project chips", () => {
    const defaults = (["needs-review", "active", "needs-triage", "needs-testing"] as const).map(
      (presetId) => createSectionFromPreset(presetId, []),
    )
    const dup = createSectionFromPreset(
      "active",
      defaults.map((s) => s.id),
    )
    expect(dup.id).toBe("active-2")
    const custom1 = createCustomSection(defaults.map((s) => s.id))
    expect(custom1.id).toBe("custom")
    const custom2 = createCustomSection([...defaults.map((s) => s.id), custom1.id])
    expect(custom2.id).toBe("custom-2")

    const reordered = reorderSections(defaults, "needs-triage", "needs-review")
    expect(reordered.map((s) => s.id)).toEqual([
      "needs-triage",
      "needs-review",
      "active",
      "needs-testing",
    ])

    const visibleProjects = [{ uid: "proj-1" }, { uid: "proj-2" }] as ProjectSummary[]
    expect(sanitizeSelectedProjects(["proj-1", "archived"], visibleProjects)).toEqual(["proj-1"])
    expect(toggleSelectedProject(["proj-1"], "proj-2")).toEqual(["proj-1", "proj-2"])
    expect(toggleSelectedProject(["proj-1", "proj-2"], "proj-1")).toEqual(["proj-2"])
  })
})

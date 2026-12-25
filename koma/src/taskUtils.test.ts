import { describe, expect, it } from "vitest"
import type { Effort } from "./bindings/Effort"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  canCopyGrillTaskCommand,
  canCopySkillTaskCommand,
  collectRelatedLinks,
  clampCardTitleLines,
  computeProjectTabCounts,
  createDefaultListFilter,
  filterAndSortListTasks,
  filterBoardDoneTasks,
  formatGrillProjectCommand,
  formatGrillSubprojectCommand,
  formatGrillTaskCommand,
  formatSkillProjectCommand,
  formatSkillSubprojectCommand,
  formatSkillTaskCommand,
  formatTaskIdAndTitle,
  groupCommandCenterTasks,
  isTaskBlocked,
  resolveListFiltersForOnlyUids,
  selectArchiveTasks,
} from "./taskUtils"

function makeTaskRecord(overrides: {
  id: string
  projectUid?: string
  status?: string
  group?: StatusGroup
  type?: string
  priority?: number
  labels?: string[]
  order?: number
  blockedBy?: string[]
  related?: string[]
  closedAt?: string | null
  title?: string
  effort?: Effort
  subproject?: string
}): TaskRecord {
  const group = overrides.group ?? "pending"
  return {
    internal_uid: `uid-${overrides.id}`,
    project_uid: overrides.projectUid ?? "proj-a",
    project_name: overrides.projectUid === "proj-b" ? "Tsundoku" : "Kotodama",
    project_prefix: overrides.projectUid === "proj-b" ? "TSUN" : "KOTO",
    status_group: group,
    sync_state: "synced",
    task: {
      schema_version: 1,
      id: overrides.id,
      aliases: [],
      title: overrides.title ?? `Task ${overrides.id}`,
      description: "",
      type: overrides.type ?? "task",
      status: overrides.status ?? group,
      priority: overrides.priority ?? 5,
      labels: overrides.labels ?? [],
      order: overrides.order ?? 1000,
      parent: null,
      blocked_by: overrides.blockedBy ?? [],
      related: overrides.related,
      comments: [],
      created_at: "2026-11-20T10:00:00Z",
      updated_at: "2026-11-25T10:00:00Z",
      closed_at: overrides.closedAt ?? null,
      effort: overrides.effort,
      subproject: overrides.subproject,
    },
  }
}

describe("taskUtils", () => {
  it("applies recent Done cutoff and limit on Board while Archive keeps every completed task", () => {
    const nowMs = Date.parse("2026-11-27T12:00:00Z")
    const doneTasks = [
      makeTaskRecord({ id: "KOTO-001", group: "done", closedAt: "2026-11-26T12:00:00Z" }),
      makeTaskRecord({ id: "KOTO-002", group: "done", closedAt: "2026-11-20T12:00:00Z" }),
      makeTaskRecord({ id: "KOTO-003", group: "done", closedAt: "2026-10-01T12:00:00Z" }),
    ]

    const boardLimited = filterBoardDoneTasks(doneTasks, 14, 1, nowMs)
    expect(boardLimited.visible.map((t) => t.task.id)).toEqual(["KOTO-001"])
    expect(boardLimited.hiddenCount).toBe(2)

    const archive = selectArchiveTasks([
      ...doneTasks,
      makeTaskRecord({ id: "KOTO-004", group: "pending" }),
    ])
    expect(archive.map((t) => t.task.id)).toEqual(["KOTO-001", "KOTO-002", "KOTO-003"])
  })

  it("filters and sorts List view tasks across priority, quick-win, type, and Done visibility", () => {
    const dataset = [
      makeTaskRecord({ id: "KOTO-001", group: "pending", type: "bug", priority: 6, labels: ["quick-win"] }),
      makeTaskRecord({ id: "KOTO-002", group: "active", type: "feature", priority: 9, labels: ["quick-win"] }),
      makeTaskRecord({ id: "KOTO-003", group: "triage", type: "bug", priority: 10 }),
      makeTaskRecord({ id: "KOTO-004", group: "done", type: "bug", priority: 8, closedAt: "2026-11-26T10:00:00Z" }),
    ]

    const quickWins = filterAndSortListTasks(
      dataset,
      { ...createDefaultListFilter(), quickWinOnly: true },
      { field: "priority", direction: "desc" },
    )
    expect(quickWins.map((t) => t.task.id)).toEqual(["KOTO-002", "KOTO-001"])

    const bugsWithDone = filterAndSortListTasks(
      dataset,
      { ...createDefaultListFilter(), type: "bug", includeDone: true, minPriority: 7 },
      { field: "priority", direction: "desc" },
    )
    expect(bugsWithDone.map((t) => t.task.id)).toEqual(["KOTO-003", "KOTO-004"])
  })

  it("groups Command Center tasks across projects by semantic bucket and priority", () => {
    const tasks = [
      makeTaskRecord({ id: "KOTO-001", projectUid: "proj-a", group: "review", priority: 6 }),
      makeTaskRecord({ id: "TSUN-001", projectUid: "proj-b", group: "review", priority: 9 }),
      makeTaskRecord({ id: "KOTO-002", projectUid: "proj-a", group: "active", priority: 7 }),
      makeTaskRecord({ id: "TSUN-002", projectUid: "proj-b", group: "triage", priority: 8 }),
      makeTaskRecord({ id: "KOTO-003", projectUid: "proj-a", group: "pending", priority: 10 }),
      makeTaskRecord({ id: "KOTO-004", projectUid: "proj-a", group: "parked", priority: 10 }),
    ]

    const grouped = groupCommandCenterTasks(tasks)
    expect(grouped.review.map((t) => t.task.id)).toEqual(["TSUN-001", "KOTO-001"])
    expect(grouped.active.map((t) => t.task.id)).toEqual(["KOTO-002"])
    expect(grouped.triage.map((t) => t.task.id)).toEqual(["TSUN-002"])
  })

  it("treats blockers in done or parked as resolved", () => {
    const openBlocker = makeTaskRecord({ id: "KOTO-001", group: "active" })
    const doneBlocker = makeTaskRecord({ id: "KOTO-002", group: "done" })
    const parkedBlocker = makeTaskRecord({ id: "KOTO-003", group: "parked" })

    const blockedTask = makeTaskRecord({ id: "KOTO-010", blockedBy: ["KOTO-001"] })
    const unblockedTask = makeTaskRecord({ id: "KOTO-011", blockedBy: ["KOTO-002", "KOTO-003"] })

    const universe = [openBlocker, doneBlocker, parkedBlocker, blockedTask, unblockedTask]
    expect(isTaskBlocked(blockedTask, universe)).toBe(true)
    expect(isTaskBlocked(unblockedTask, universe)).toBe(false)
  })
})

describe("clampCardTitleLines", () => {
  it("keeps the Board card title limit between 1 and 10 lines", () => {
    expect(clampCardTitleLines(4)).toBe(4)
    expect(clampCardTitleLines(0)).toBe(1)
    expect(clampCardTitleLines(25)).toBe(10)
    expect(clampCardTitleLines(2.6)).toBe(3)
    expect(clampCardTitleLines(undefined)).toBe(4)
    expect(clampCardTitleLines(Number.NaN)).toBe(4)
  })
})

describe("collectRelatedLinks", () => {
  it("shows links stored on either task, once each", () => {
    const first = makeTaskRecord({ id: "KOTO-001", related: ["KOTO-002"] })
    const second = makeTaskRecord({ id: "KOTO-002" })
    const third = makeTaskRecord({ id: "KOTO-003", related: ["koto-001"] })
    const all = [first, second, third]

    expect(collectRelatedLinks(first, all).map((link) => [link.id, link.owner.task.id])).toEqual([
      ["KOTO-002", "KOTO-001"],
      ["KOTO-003", "KOTO-003"],
    ])
    expect(collectRelatedLinks(second, all).map((link) => [link.id, link.owner.task.id])).toEqual([
      ["KOTO-001", "KOTO-001"],
    ])
  })

  it("keeps links to tasks that no longer exist so they can be removed", () => {
    const lonely = makeTaskRecord({ id: "KOTO-004", related: ["KOTO-999"] })
    const [link] = collectRelatedLinks(lonely, [lonely])
    expect(link.id).toBe("KOTO-999")
    expect(link.record).toBeUndefined()
  })

  it("filters List rows by effort and sorts unestimated tasks last in both directions", () => {
    const tasks = [
      makeTaskRecord({ id: "KOTO-001", effort: "xl" }),
      makeTaskRecord({ id: "KOTO-002" }),
      makeTaskRecord({ id: "KOTO-003", effort: "xs" }),
    ]
    const ids = (rows: TaskRecord[]) => rows.map((row) => row.task.id)
    const filters = createDefaultListFilter()
    expect(ids(filterAndSortListTasks(tasks, filters, { field: "effort", direction: "asc" }))).toEqual(
      ["KOTO-003", "KOTO-001", "KOTO-002"],
    )
    expect(
      ids(filterAndSortListTasks(tasks, filters, { field: "effort", direction: "desc" })),
    ).toEqual(["KOTO-001", "KOTO-003", "KOTO-002"])
    expect(
      ids(filterAndSortListTasks(tasks, { ...filters, effort: "none" }, { field: "id", direction: "asc" })),
    ).toEqual(["KOTO-002"])
    expect(
      ids(filterAndSortListTasks(tasks, { ...filters, effort: "xs" }, { field: "id", direction: "asc" })),
    ).toEqual(["KOTO-003"])
  })
})

describe("formatTaskIdAndTitle", () => {
  it("formats a task ID and title as ID - Title", () => {
    expect(formatTaskIdAndTitle("KOMA-104", "Copy Task ID + Title RMB menu")).toBe(
      "KOMA-104 - Copy Task ID + Title RMB menu",
    )
  })

  it("trims surrounding whitespace from the title", () => {
    expect(formatTaskIdAndTitle("KOMA-104", "  Trimmed Title  ")).toBe(
      "KOMA-104 - Trimmed Title",
    )
  })

  it("falls back to the task ID when the title is empty or blank", () => {
    expect(formatTaskIdAndTitle("KOMA-104", "")).toBe("KOMA-104")
    expect(formatTaskIdAndTitle("KOMA-104", "   ")).toBe("KOMA-104")
  })
})

describe("computeProjectTabCounts", () => {
  it("counts open concerns, parked tasks, and exact archive totals without a cap", () => {
    const doneTasks = Array.from({ length: 105 }, (_, index) =>
      makeTaskRecord({ id: `KOMA-D${index}`, group: "done", status: "done" }),
    )
    const tasks = [
      makeTaskRecord({ id: "KOMA-C1", type: "concern", group: "pending", status: "pending" }),
      makeTaskRecord({ id: "KOMA-C2", type: "concern", group: "done", status: "done" }),
      makeTaskRecord({ id: "KOMA-P1", group: "parked", status: "parked" }),
      makeTaskRecord({ id: "KOMA-P2", group: "parked", status: "later" }),
      makeTaskRecord({ id: "KOMA-A1", group: "active", status: "current" }),
      ...doneTasks,
    ]
    expect(computeProjectTabCounts(tasks)).toEqual({
      concerns: 1,
      parked: 2,
      archive: 106,
    })
    expect(computeProjectTabCounts([])).toEqual({
      concerns: 0,
      parked: 0,
      archive: 0,
    })
  })

  it("produces folder-scoped counts when given tasks filtered to one subproject", () => {
    const tasks = [
      makeTaskRecord({ id: "KOMA-C1", type: "concern", group: "pending", subproject: "android" }),
      makeTaskRecord({ id: "KOMA-C2", type: "concern", group: "pending", subproject: "desktop" }),
      makeTaskRecord({ id: "KOMA-P1", group: "parked", status: "parked", subproject: "android" }),
      makeTaskRecord({ id: "KOMA-D1", group: "done", status: "done", subproject: "desktop" }),
    ]
    expect(
      computeProjectTabCounts(tasks.filter((rec) => rec.task.subproject === "android")),
    ).toEqual({
      concerns: 1,
      parked: 1,
      archive: 0,
    })
  })
})

describe("agent skill copy helpers", () => {
  it("formats task, project, and subproject commands for all bundled skills and gates koma-work on agent-ready", () => {
    expect(formatGrillTaskCommand("KOMA-122", "  Bundle Skill  ")).toBe(
      "/koma-grill KOMA-122 - Bundle Skill",
    )
    expect(formatSkillTaskCommand("koma-work", "KOMA-157", " Bundle Suite ")).toBe(
      "/koma-work KOMA-157 - Bundle Suite",
    )
    expect(formatSkillTaskCommand("koma-cycle", "KOMA-157", "Bundle Suite")).toBe(
      "/koma-cycle KOMA-157 - Bundle Suite",
    )
    expect(formatGrillProjectCommand(" KOMA ")).toBe("/koma-grill KOMA")
    expect(formatSkillProjectCommand("koma-work", " KOMA ")).toBe("/koma-work KOMA")
    expect(formatSkillProjectCommand("koma-cycle", " KOMA ")).toBe("/koma-cycle KOMA")
    expect(formatGrillSubprojectCommand("KOMA", " Android App ")).toBe(
      "/koma-grill KOMA Android App",
    )
    expect(formatSkillSubprojectCommand("koma-work", "KOMA", " Android App ")).toBe(
      "/koma-work KOMA Android App",
    )
    expect(formatSkillSubprojectCommand("koma-cycle", "KOMA", " Android App ")).toBe(
      "/koma-cycle KOMA Android App",
    )

    const unreadyPending = makeTaskRecord({ id: "KOMA-1", group: "pending", labels: [] })
    const readyPending = makeTaskRecord({
      id: "KOMA-2",
      group: "pending",
      labels: ["agent-ready"],
    })
    const doneReady = makeTaskRecord({ id: "KOMA-3", group: "done", labels: ["agent-ready"] })
    const concernReady = makeTaskRecord({
      id: "KOMA-4",
      group: "pending",
      type: "concern",
      labels: ["agent-ready"],
    })

    expect(canCopyGrillTaskCommand(unreadyPending)).toBe(true)
    expect(canCopySkillTaskCommand(unreadyPending, "koma-cycle")).toBe(true)
    expect(canCopySkillTaskCommand(unreadyPending, "koma-work")).toBe(false)
    expect(canCopySkillTaskCommand(readyPending, "koma-work")).toBe(true)

    for (const skill of ["koma-grill", "koma-work", "koma-cycle"] as const) {
      expect(canCopySkillTaskCommand(doneReady, skill)).toBe(false)
      expect(canCopySkillTaskCommand(concernReady, skill)).toBe(false)
    }
  })
})

describe("resolveListFiltersForOnlyUids", () => {
  it("forces includeDone when handing off explicit task UIDs so Done, Parked, and Concern rows render", () => {
    const defaults = createDefaultListFilter()
    expect(resolveListFiltersForOnlyUids(defaults, null).includeDone).toBe(false)
    expect(resolveListFiltersForOnlyUids(defaults, []).includeDone).toBe(false)

    const handedOff = [
      makeTaskRecord({ id: "KOMA-1", group: "done", status: "done" }),
      makeTaskRecord({ id: "KOMA-2", group: "parked", status: "parked" }),
      makeTaskRecord({ id: "KOMA-3", group: "pending", type: "concern" }),
      makeTaskRecord({ id: "KOMA-4", group: "triage", status: "triage" }),
    ]
    const effective = resolveListFiltersForOnlyUids(
      defaults,
      handedOff.map((t) => t.internal_uid),
    )
    expect(effective.includeDone).toBe(true)
    const rows = filterAndSortListTasks(handedOff, effective, { field: "id", direction: "asc" })
    expect(rows.map((r) => r.task.id)).toEqual(["KOMA-1", "KOMA-2", "KOMA-3", "KOMA-4"])
  })
})

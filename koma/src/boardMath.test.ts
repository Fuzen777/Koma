import { describe, expect, it } from "vitest"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  BOARD_COLUMN_FLOOR,
  applyOptimisticBoardReorder,
  clampColumnWidth,
  columnDropId,
  columnWidthKey,
  computeBoardReorderPayload,
  groupOpenTasksByType,
  isBoardColumnVisible,
  resolveDropStatus,
  buildCustomBoard,
  collectOffBoardMatches,
  defaultSubGroups,
  formatOffBoardBreakdown,
  moveSubGroup,
  orderSubGroups,
  parseSubGroupDropId,
  reorderCustomColumnSubGroups,
  resolveBoardDoneCutoff,
  resolveBoardDropTarget,
  resolveDropFields,
  resolveDropType,
  splitIntoSubGroups,
  subGroupDropId,
  toggleCustomColumnStatus,
  toggleCustomColumnSubGroupByType,
  withColumnWidth,
} from "./boardMath"

const PROJECT_CONFIG: ProjectConfig = {
  schema_version: 1,
  name: "Kotodama",
  prefix: "KOTO",
  next_id: 5,
  default_template: null,
  types: [{ id: "task", label: "Task" }],
  statuses: [
    { id: "triage", label: "Triage", group: "triage", visible_on_board: true, order: 0 },
    { id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 1 },
    { id: "current", label: "Current", group: "active", visible_on_board: true, order: 2 },
    { id: "done", label: "Done", group: "done", visible_on_board: true, order: 3 },
  ],
  labels: [],
  templates: [],
}

function task(id: string, status: string, group: StatusGroup, order: number): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: "proj-a",
    project_name: "Kotodama",
    project_prefix: "KOTO",
    status_group: group,
    sync_state: "synced",
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: id,
      description: "",
      type: "task",
      status,
      priority: 5,
      labels: [],
      order,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-11-27T10:00:00Z",
      updated_at: "2026-11-27T10:00:00Z",
      closed_at: group === "done" ? "2026-11-27T11:00:00Z" : null,
    },
  }
}

describe("boardMath", () => {
  it("computes fractional midpoint, prepend, append, cross-column, and no-op payloads", () => {
    const tasks = [
      task("KOTO-001", "pending", "pending", 1000),
      task("KOTO-002", "pending", "pending", 2000),
      task("KOTO-003", "pending", "pending", 3000),
      task("KOTO-004", "current", "active", 1000),
    ]

    // Drop KOTO-003 before KOTO-002 -> between 1000 and 2000 (1500)
    const midMove = computeBoardReorderPayload({
      tasks,
      projectUid: "proj-a",
      activeInternalUid: "uid-KOTO-003",
      overId: "uid-KOTO-002",
    })
    expect(midMove).toEqual({
      input: {
        project_uid: "proj-a",
        task_id: "KOTO-003",
        target_status: "pending",
        prev_order: 1000,
        next_order: 2000,
      },
      optimisticOrder: 1500,
    })

    // Drop KOTO-004 into empty `done` column -> 1000
    const emptyColMove = computeBoardReorderPayload({
      tasks,
      projectUid: "proj-a",
      activeInternalUid: "uid-KOTO-004",
      overId: columnDropId("done"),
    })
    expect(emptyColMove?.optimisticOrder).toBe(1000)
    expect(emptyColMove?.input.target_status).toBe("done")

    // Dropping on self is a no-op
    expect(
      computeBoardReorderPayload({
        tasks,
        projectUid: "proj-a",
        activeInternalUid: "uid-KOTO-001",
        overId: "uid-KOTO-001",
      }),
    ).toBeNull()
  })

  it("maintains closed_at optimistically when dragging into and out of Done", () => {
    const initial = [task("KOTO-001", "current", "active", 1000)]

    const movedDone = applyOptimisticBoardReorder(
      initial,
      {
        project_uid: "proj-a",
        task_id: "KOTO-001",
        target_status: "done",
        prev_order: null,
        next_order: null,
      },
      1000,
      PROJECT_CONFIG,
      "2026-11-27T18:00:00Z",
    )
    expect(movedDone[0].status_group).toBe("done")
    expect(movedDone[0].task.closed_at).toBe("2026-11-27T18:00:00Z")

    const reopened = applyOptimisticBoardReorder(
      movedDone,
      {
        project_uid: "proj-a",
        task_id: "KOTO-001",
        target_status: "pending",
        prev_order: null,
        next_order: null,
      },
      1000,
      PROJECT_CONFIG,
      "2026-11-27T19:00:00Z",
    )
    expect(reopened[0].status_group).toBe("pending")
    expect(reopened[0].task.closed_at).toBeNull()
  })
})

describe("resolveDropStatus", () => {
  const tasks = [
    task("KOTO-001", "triage", "triage", 1000),
    task("KOTO-002", "pending", "pending", 1000),
  ]

  it("resolves the target column from a hovered column or card", () => {
    expect(resolveDropStatus(tasks, columnDropId("pending"))).toBe("pending")
    expect(resolveDropStatus(tasks, "uid-KOTO-002")).toBe("pending")
    expect(resolveDropStatus(tasks, "uid-KOTO-001")).toBe("triage")
  })

  it("returns null when nothing usable is hovered", () => {
    expect(resolveDropStatus(tasks, null)).toBeNull()
    expect(resolveDropStatus(tasks, "uid-missing")).toBeNull()
  })
})

describe("Type board grouping", () => {
  it("groups open work by type, ordered by board status then position", () => {
    const feature = (id: string, status: string, group: StatusGroup, order: number) => {
      const record = task(id, status, group, order)
      return { ...record, task: { ...record.task, type: "Feature" } }
    }
    const tasks = [
      feature("KOTO-001", "current", "active", 1000),
      feature("KOTO-002", "triage", "triage", 2000),
      feature("KOTO-003", "triage", "triage", 1000),
      feature("KOTO-004", "done", "done", 1000),
      task("KOTO-005", "pending", "pending", 1000),
    ]
    const groups = groupOpenTasksByType(tasks, PROJECT_CONFIG)
    expect(groups.get("feature")?.map((t) => t.task.id)).toEqual([
      "KOTO-003",
      "KOTO-002",
      "KOTO-001",
    ])
    expect(groups.get("task")?.map((t) => t.task.id)).toEqual(["KOTO-005"])
  })

  it("resolves the target type from a hovered type column or card", () => {
    const tasks = [task("KOTO-001", "pending", "pending", 1000)]
    expect(resolveDropType(tasks, columnDropId("bug"))).toBe("bug")
    expect(resolveDropType(tasks, "uid-KOTO-001")).toBe("task")
    expect(resolveDropType(tasks, null)).toBeNull()
  })
})

describe("column widths", () => {
  it("keeps widths apart per grouping and never goes below the floor", () => {
    expect(columnWidthKey("status", "Review")).toBe("status:review")
    expect(columnWidthKey("type", "review")).toBe("type:review")
    expect(clampColumnWidth(100)).toBe(BOARD_COLUMN_FLOOR)
    expect(clampColumnWidth(640.4)).toBe(640)
  })

  it("sets and resets one column without touching other projects", () => {
    const saved = { "proj-a": { "status:review": 500 }, "proj-b": { "type:bug": 400 } }
    const widened = withColumnWidth(saved, "proj-a", "status:pending", 120)
    expect(widened["proj-a"]).toEqual({ "status:review": 500, "status:pending": BOARD_COLUMN_FLOOR })
    expect(widened["proj-b"]).toBe(saved["proj-b"])

    const reset = withColumnWidth(saved, "proj-a", "status:review", null)
    expect(reset["proj-a"]).toBeUndefined()
    expect(saved["proj-a"]).toEqual({ "status:review": 500 })
  })
})

describe("sub-groups", () => {
  const typed = (id: string, status: string, type: string) => {
    const record = task(id, status, status === "current" ? "active" : "pending", 1000)
    return { ...record, task: { ...record.task, type } }
  }

  it("defaults to open statuses most advanced first on the Type board, types on the Status board", () => {
    expect(defaultSubGroups("type", PROJECT_CONFIG, []).map((def) => def.id)).toEqual([
      "current",
      "pending",
      "triage",
    ])
    const tasks = [typed("KOTO-001", "pending", "Bug")]
    expect(defaultSubGroups("status", PROJECT_CONFIG, tasks).map((def) => def.id)).toEqual([
      "task",
      "Bug",
    ])
  })

  it("orders saved sub-groups first and moves one onto another's place", () => {
    const defs = defaultSubGroups("type", PROJECT_CONFIG, [])
    expect(orderSubGroups(defs, ["triage"]).map((def) => def.id)).toEqual([
      "triage",
      "current",
      "pending",
    ])
    expect(moveSubGroup(["current", "pending", "triage"], "triage", "current")).toEqual([
      "triage",
      "current",
      "pending",
    ])
  })

  it("splits cards and resolves drops on sub-groups, cards, and column headers", () => {
    const bug = typed("KOTO-001", "pending", "bug")
    const feature = typed("KOTO-002", "current", "task")
    const split = splitIntoSubGroups(
      [bug, feature],
      defaultSubGroups("type", PROJECT_CONFIG, []),
      "status",
    )
    expect(split.get("pending")).toEqual([bug])
    expect(split.get("current")).toEqual([feature])

    const dropId = subGroupDropId("bug", "current")
    expect(parseSubGroupDropId(dropId)).toEqual({ columnId: "bug", subGroupId: "current" })

    const placement = new Map([[bug.internal_uid, { columnId: "bug", subGroupId: "pending" }]])
    const bugColumn = { axis: "type" as const, valueId: "bug" }
    const intoSubGroup = resolveBoardDropTarget(dropId, placement)!
    expect(resolveDropFields(feature, bugColumn, intoSubGroup.subGroupId)).toEqual({
      status: "current",
      type: "bug",
    })
    const onCard = resolveBoardDropTarget(bug.internal_uid, placement)!
    expect(resolveDropFields(feature, bugColumn, onCard.subGroupId)).toEqual({
      status: "pending",
      type: "bug",
    })
    const onHeader = resolveBoardDropTarget(columnDropId("bug"), placement)!
    expect(onHeader).toEqual({ columnId: "bug", subGroupId: null })
    expect(resolveDropFields(feature, bugColumn, onHeader.subGroupId)).toEqual({
      status: "current",
      type: "bug",
    })
  })
})

describe("custom board", () => {
  const typed = (id: string, status: string, type: string) => {
    const record = task(id, status, status === "current" ? "active" : "pending", 1000)
    return { ...record, task: { ...record.task, type } }
  }
  const config: ProjectConfig = {
    ...PROJECT_CONFIG,
    types: [
      { id: "task", label: "Task" },
      { id: "bug", label: "Bug" },
    ],
  }

  it("lets status columns claim tasks first and hides what no column shows", () => {
    const triageBug = typed("KOTO-001", "triage", "bug")
    const pendingBug = typed("KOTO-002", "pending", "bug")
    const currentTask = typed("KOTO-003", "current", "task")
    const pendingTask = typed("KOTO-004", "pending", "task")
    const { columns, hiddenTasks } = buildCustomBoard(
      [
        { kind: "status", id: "triage", statuses: [] },
        { kind: "type", id: "bug", statuses: ["pending", "current"] },
        { kind: "type", id: "task", statuses: ["current"] },
        { kind: "type", id: "gone", statuses: [] },
      ],
      config,
      [triageBug, pendingBug, currentTask, pendingTask],
    )
    expect(columns.map((column) => `${column.axis}:${column.valueId}`)).toEqual([
      "status:triage",
      "type:bug",
      "type:task",
    ])
    expect(columns[0].tasks).toEqual([triageBug])
    expect(columns[1].tasks).toEqual([pendingBug])
    expect(columns[1].subGroups?.map((def) => def.id)).toEqual(["pending", "current"])
    expect(columns[2].tasks).toEqual([currentTask])
    expect(hiddenTasks).toEqual([pendingTask])
  })

  it("preserves custom sub-group order when toggling statuses and appends new ones", () => {
    expect(toggleCustomColumnStatus(["pending", "review"], "triage")).toEqual([
      "pending",
      "review",
      "triage",
    ])
    expect(toggleCustomColumnStatus(["pending", "review", "triage"], "REVIEW")).toEqual([
      "pending",
      "triage",
    ])
  })

  it("reorders sub-groups per type column while preserving hidden or claimed statuses", () => {
    const layout = [
      { kind: "status" as const, id: "triage", statuses: [] },
      { kind: "type" as const, id: "bug", statuses: ["triage", "pending", "current"] },
      { kind: "type" as const, id: "task", statuses: ["pending", "current"] },
    ]
    const updated = reorderCustomColumnSubGroups(layout, "bug", "current", "pending")
    expect(updated).not.toBeNull()
    expect(updated?.[1].statuses).toEqual(["triage", "current", "pending"])
    expect(updated?.[2].statuses).toEqual(["pending", "current"])
    expect(reorderCustomColumnSubGroups(layout, "bug", "current", "current")).toBeNull()
    expect(reorderCustomColumnSubGroups(layout, "missing", "current", "pending")).toBeNull()
    expect(reorderCustomColumnSubGroups(layout, "bug", "done", "pending")).toBeNull()
  })

  it("controls empty column visibility separately during drag for custom vs status triage", () => {
    expect(isBoardColumnVisible({ hideWhenEmpty: false, totalCount: 0 }, false)).toBe(true)
    expect(
      isBoardColumnVisible({ hideWhenEmpty: true, revealOnDrag: true, totalCount: 0 }, false),
    ).toBe(false)
    expect(
      isBoardColumnVisible({ hideWhenEmpty: true, revealOnDrag: true, totalCount: 0 }, true),
    ).toBe(true)
    expect(
      isBoardColumnVisible({ hideWhenEmpty: true, revealOnDrag: false, totalCount: 0 }, false),
    ).toBe(false)
    expect(
      isBoardColumnVisible({ hideWhenEmpty: true, revealOnDrag: false, totalCount: 0 }, true),
    ).toBe(false)
    expect(
      isBoardColumnVisible({ hideWhenEmpty: true, revealOnDrag: false, totalCount: 1 }, false),
    ).toBe(true)
  })

  it("supports Type sub-groups and type filters with fallthrough on Status columns", () => {
    const richConfig: ProjectConfig = {
      ...config,
      types: [
        { id: "task", label: "Task" },
        { id: "bug", label: "Bug" },
        { id: "feature", label: "Feature" },
      ],
    }
    const pendingTask = typed("KOTO-001", "pending", "task")
    const pendingBug = typed("KOTO-002", "pending", "bug")
    const pendingFeature = typed("KOTO-003", "pending", "feature")

    // All-types sub-groups honor savedStatusSubGroupOrder.
    const allTypes = buildCustomBoard(
      [{ kind: "status", id: "pending", statuses: [], sub_group_by_type: true }],
      richConfig,
      [pendingTask, pendingBug, pendingFeature],
      ["feature", "bug"],
    )
    expect(allTypes.columns[0].subGroups?.map((sg) => sg.id)).toEqual(["feature", "bug", "task"])
    expect(allTypes.hiddenTasks).toEqual([])

    // Filtered Status column claims only listed types; remaining task falls through to Type column.
    const filtered = buildCustomBoard(
      [
        {
          kind: "status",
          id: "pending",
          statuses: [],
          sub_group_by_type: true,
          types: ["bug", "feature"],
        },
        { kind: "type", id: "task", statuses: ["pending", "current"] },
      ],
      richConfig,
      [pendingTask, pendingBug, pendingFeature],
    )
    expect(filtered.columns[0].subGroups?.map((sg) => sg.id)).toEqual(["bug", "feature"])
    expect(filtered.columns[0].tasks.map((t) => t.task.id)).toEqual(["KOTO-002", "KOTO-003"])
    expect(filtered.columns[1].subGroups?.map((sg) => sg.id)).toEqual(["pending", "current"])
    expect(filtered.columns[1].tasks.map((t) => t.task.id)).toEqual(["KOTO-001"])
    expect(filtered.hiddenTasks).toEqual([])
  })

  it("reorders Status column type chips and toggles sub_group_by_type", () => {
    const layout = [
      {
        kind: "status" as const,
        id: "pending",
        statuses: [],
        sub_group_by_type: true,
        types: ["bug", "feature", "task"],
      },
      { kind: "status" as const, id: "triage", statuses: [], sub_group_by_type: true },
    ]
    const reordered = reorderCustomColumnSubGroups(layout, "pending", "task", "bug", "status")
    expect(reordered?.[0].types).toEqual(["task", "bug", "feature"])
    expect(reorderCustomColumnSubGroups(layout, "triage", "bug", "task", "status")).toBeNull()

    const toggled = toggleCustomColumnSubGroupByType(layout, "PENDING")
    expect(toggled[0].sub_group_by_type).toBe(false)
    expect(toggled[1].sub_group_by_type).toBe(true)
  })
})

describe("off-board filter matches", () => {
  it("classifies Done, Parked, unclaimed open, and hidden Concern matches deterministically", () => {
    const shown = task("KOTO-001", "pending", "pending", 1000)
    const doneOld = {
      ...task("KOTO-002", "done", "done", 2000),
      task: {
        ...task("KOTO-002", "done", "done", 2000).task,
        closed_at: "2026-11-20T10:00:00Z",
      },
    }
    const doneNew = {
      ...task("KOTO-003", "done", "done", 3000),
      task: {
        ...task("KOTO-003", "done", "done", 3000).task,
        closed_at: "2026-11-28T10:00:00Z",
      },
    }
    const parked = task("KOTO-004", "parked", "parked", 4000)
    const hiddenOpen = task("KOTO-005", "triage", "triage", 5000)
    const openConcern = {
      ...task("KOTO-006", "pending", "pending", 6000),
      task: { ...task("KOTO-006", "pending", "pending", 6000).task, type: "concern" },
    }
    const doneConcern = {
      ...task("KOTO-007", "done", "done", 7000),
      task: {
        ...task("KOTO-007", "done", "done", 7000).task,
        type: "concern",
        closed_at: "2026-11-25T10:00:00Z",
      },
    }

    const all = [shown, doneOld, doneNew, parked, hiddenOpen, openConcern, doneConcern]
    const shownUids = new Set([shown.internal_uid])

    const summaryHiddenConcerns = collectOffBoardMatches(all, shownUids, false)
    expect(summaryHiddenConcerns.counts).toEqual({
      done: 2,
      parked: 1,
      other: 1,
      concern: 2,
    })
    expect(summaryHiddenConcerns.matches.map((m) => [m.record.task.id, m.bucket])).toEqual([
      ["KOTO-003", "done"],
      ["KOTO-002", "done"],
      ["KOTO-004", "parked"],
      ["KOTO-005", "other"],
      ["KOTO-006", "concern"],
      ["KOTO-007", "concern"],
    ])

    const summaryShownConcerns = collectOffBoardMatches(
      all,
      new Set([shown.internal_uid, openConcern.internal_uid]),
      true,
    )
    expect(summaryShownConcerns.counts).toEqual({
      done: 3,
      parked: 1,
      other: 1,
      concern: 0,
    })
  })

  it("formats breakdown strings omitting zero buckets and handling Concern pluralization", () => {
    const labels = {
      done: "Done",
      parked: "Parked",
      hidden: "Hidden",
      concernSingular: "Concern",
      concernPlural: "Concerns",
    }
    expect(
      formatOffBoardBreakdown({ done: 2, parked: 1, other: 0, concern: 1 }, labels),
    ).toBe("2 Done · 1 Parked · 1 Concern")
    expect(
      formatOffBoardBreakdown({ done: 0, parked: 0, other: 3, concern: 2 }, labels),
    ).toBe("3 Hidden · 2 Concerns")
    expect(
      formatOffBoardBreakdown({ done: 0, parked: 0, other: 0, concern: 0 }, labels),
    ).toBe("")
  })

  it("bypasses Done column recency and count cutoff when filtered", () => {
    expect(resolveBoardDoneCutoff(true, 14, 25)).toEqual({ days: 0, limit: 0 })
    expect(resolveBoardDoneCutoff(false, 14, 25)).toEqual({ days: 14, limit: 25 })
  })
})

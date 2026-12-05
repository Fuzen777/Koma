import { describe, expect, it } from "vitest"
import type { SortPrefs } from "./bindings/SortPrefs"
import type { TaskRecord } from "./bindings/TaskRecord"
import { DEFAULT_SORT_PREFS } from "./boardViewPrefs"
import { lastActivityMs, sortByManualOrder, sortTasks } from "./taskSort"

function record(
  id: string,
  fields: Partial<TaskRecord["task"]> = {},
): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: "proj-a",
    project_name: "Kotodama",
    project_prefix: "KOTO",
    status_group: "pending",
    sync_state: "synced",
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: id,
      description: "",
      type: "task",
      status: "pending",
      priority: 5,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-11-27T10:00:00Z",
      updated_at: "2026-11-27T10:00:00Z",
      closed_at: null,
      ...fields,
    },
  }
}

const ids = (tasks: TaskRecord[]) => tasks.map((t) => t.task.id)
const sortBy = (patch: Partial<SortPrefs>): SortPrefs => ({ ...DEFAULT_SORT_PREFS, ...patch })

describe("sortTasks", () => {
  const low = record("KOTO-001", { priority: 2, effort: "l", title: "Beta" })
  const high = record("KOTO-002", { priority: 9, title: "Alpha" })
  const mid = record("KOTO-003", { priority: 5, effort: "xs", title: "Gamma" })
  const tasks = [low, high, mid]

  it("keeps the given order under Manual, even with Ready First on", () => {
    expect(ids(sortTasks(tasks, sortBy({ ready_first: true }), tasks))).toEqual([
      "KOTO-001",
      "KOTO-002",
      "KOTO-003",
    ])
  })

  it("sorts by one key in either direction, unestimated effort last both ways", () => {
    expect(ids(sortTasks(tasks, sortBy({ key: "priority", descending: true }), tasks))).toEqual([
      "KOTO-002",
      "KOTO-003",
      "KOTO-001",
    ])
    expect(ids(sortTasks(tasks, sortBy({ key: "effort" }), tasks))).toEqual([
      "KOTO-003",
      "KOTO-001",
      "KOTO-002",
    ])
    expect(ids(sortTasks(tasks, sortBy({ key: "effort", descending: true }), tasks))).toEqual([
      "KOTO-001",
      "KOTO-003",
      "KOTO-002",
    ])
  })

  it("applies Custom rules in order and puts ready tasks first", () => {
    const blocked = record("KOTO-004", { priority: 9, blocked_by: ["KOTO-001"] })
    const all = [...tasks, blocked]
    const custom = sortBy({
      key: "custom",
      ready_first: true,
      custom_rules: [
        { key: "priority", descending: true },
        { key: "title", descending: false },
      ],
    })
    expect(ids(sortTasks(all, custom, all))).toEqual(["KOTO-002", "KOTO-003", "KOTO-001", "KOTO-004"])
  })

  it("counts comments as activity", () => {
    const commented = record("KOTO-005", {
      comments: [
        {
          id: "c1",
          author: "Fuzen",
          author_type: "human",
          body: "",
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
    })
    expect(lastActivityMs(commented)).toBe(Date.parse("2026-12-01T10:00:00Z"))
  })

  it("orders manually by status, then place in the column", () => {
    const current = record("KOTO-006", { status: "current", order: 500 })
    const pendingLate = record("KOTO-007", { order: 3000 })
    const pendingEarly = record("KOTO-008", { order: 100 })
    expect(
      ids(sortByManualOrder([current, pendingLate, pendingEarly], ["pending", "current"])),
    ).toEqual(["KOTO-008", "KOTO-007", "KOTO-006"])
  })
})

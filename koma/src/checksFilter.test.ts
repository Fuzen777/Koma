import { describe, expect, it } from "vitest"
import type { CheckResult } from "./bindings/CheckResult"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  buildTaskIndex,
  checkStatusBucket,
  checkTasksBucket,
  createDefaultChecksFilter,
  filterAndGroupChecks,
  hasActiveChecksFilter,
  loadChecksFilter,
  matchesChecksFilter,
  saveChecksFilter,
} from "./checksFilter"

function makeTask(
  id: string,
  statusGroup: StatusGroup,
  title = `Task ${id}`,
  aliases: string[] = [],
): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: "proj-1",
    project_name: "Koma",
    project_prefix: "KOMA",
    status_group: statusGroup,
    sync_state: "synced",
    task: {
      schema_version: 1,
      id,
      aliases,
      title,
      description: "",
      type: "feature",
      status: statusGroup,
      priority: 5,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      related: [],
      comments: [],
      files: [],
      created_at: "2026-12-08T10:00:00Z",
      updated_at: "2026-12-08T10:00:00Z",
      closed_at: null,
    },
  }
}

function makeCheck(
  id: string,
  options: {
    title?: string
    steps?: string
    expected?: string
    tasks?: string[]
    outstandingFor?: string[]
    lastResult?: CheckResult | null
  } = {},
): CheckSummary {
  const {
    title = `Check ${id}`,
    steps = "",
    expected = "",
    tasks = [],
    outstandingFor = [],
    lastResult = null,
  } = options
  const run = lastResult
    ? {
        id: `run-${id}`,
        result: lastResult,
        evidence: "",
        author: "Fuzen",
        author_type: "human" as const,
        ran_at: "2026-12-08T11:00:00Z",
      }
    : null
  return {
    check: {
      schema_version: 1,
      id,
      title,
      steps,
      expected,
      tasks,
      runs: run ? [run] : [],
      created_at: "2026-12-08T10:00:00Z",
      updated_at: "2026-12-08T11:00:00Z",
    },
    last_run: run,
    outstanding_for: outstandingFor,
  }
}

describe("checksFilter", () => {
  const tasks = [
    makeTask("KOMA-001", "review", "Login dialog"),
    makeTask("KOMA-002", "active", "Board drag and drop", ["KOTO-002"]),
    makeTask("KOMA-003", "done", "Shipped header"),
    makeTask("KOMA-004", "parked", "Deferred polish"),
  ]
  const taskIndex = buildTaskIndex(tasks)

  it("maps last run results and missing runs to status buckets", () => {
    expect(checkStatusBucket(makeCheck("c1", { lastResult: "failed" }))).toBe("failed")
    expect(checkStatusBucket(makeCheck("c2", { lastResult: "partial" }))).toBe("partial")
    expect(checkStatusBucket(makeCheck("c3", { lastResult: "passed" }))).toBe("passed")
    expect(checkStatusBucket(makeCheck("c4", { lastResult: null }))).toBe("none")
  })

  it("classifies linked tasks across needs_review, active, done, and unlinked", () => {
    // Needs Review wins even when also linked to a done task.
    expect(
      checkTasksBucket(
        makeCheck("c-review", {
          tasks: ["KOMA-001", "KOMA-003"],
          outstandingFor: ["KOMA-001"],
        }),
        taskIndex,
      ),
    ).toBe("needs_review")

    // Active if any linked task is open (even mixed with done, or via alias).
    expect(
      checkTasksBucket(makeCheck("c-active", { tasks: ["KOTO-002", "KOMA-003"] }), taskIndex),
    ).toBe("active")
    expect(
      checkTasksBucket(makeCheck("c-review-cleared", { tasks: ["KOMA-001"] }), taskIndex),
    ).toBe("active")

    // Done if all resolved linked tasks are done or parked.
    expect(
      checkTasksBucket(makeCheck("c-done", { tasks: ["KOMA-003", "KOMA-004"] }), taskIndex),
    ).toBe("done")

    // Unlinked if no tasks or none resolve.
    expect(checkTasksBucket(makeCheck("c-none", { tasks: [] }), taskIndex)).toBe("unlinked")
    expect(checkTasksBucket(makeCheck("c-missing", { tasks: ["KOMA-999"] }), taskIndex)).toBe(
      "unlinked",
    )
  })

  it("filters independently by status, linked task state, and search text", () => {
    const checks = [
      makeCheck("c-review-fail", {
        title: "Verify Login Flow",
        tasks: ["KOMA-001"],
        outstandingFor: ["KOMA-001"],
        lastResult: "failed",
      }),
      makeCheck("c-active-none", {
        title: "Drag Card Between Columns",
        steps: "Drag onto Done column",
        tasks: ["KOMA-002"],
        lastResult: null,
      }),
      makeCheck("c-done-pass", {
        title: "Header Layout",
        expected: "Crisp alignment",
        tasks: ["KOMA-003"],
        lastResult: "passed",
      }),
      makeCheck("c-unlinked-partial", {
        title: "Manual Installer Smoke",
        lastResult: "partial",
      }),
    ]
    const base = createDefaultChecksFilter()

    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, status: "not_passed" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-review-fail", "c-active-none", "c-unlinked-partial"])

    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, status: "failed" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-review-fail"])

    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, tasks: "needs_review" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-review-fail"])

    // Active Tasks includes both Needs Review and Active checks, while excluding Done and Unlinked.
    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, tasks: "active" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-review-fail", "c-active-none"])

    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, tasks: "done" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-done-pass"])

    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, tasks: "unlinked" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-unlinked-partial"])

    // Search matches title, steps, expected, linked task ID, and linked task title.
    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, search: "done column" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-active-none"])
    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, search: "crisp" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-done-pass"])
    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, search: "koma-001" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-review-fail"])
    expect(
      checks
        .filter((c) => matchesChecksFilter(c, { ...base, search: "shipped header" }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-done-pass"])
  })

  it("groups by none, status, or tasks while omitting empty groups and putting waiting checks first", () => {
    const checks = [
      makeCheck("c-pass", { tasks: ["KOMA-003"], lastResult: "passed" }),
      makeCheck("c-none-wait", {
        tasks: ["KOMA-001"],
        outstandingFor: ["KOMA-001"],
        lastResult: null,
      }),
      makeCheck("c-none-idle", { tasks: ["KOMA-002"], lastResult: null }),
      makeCheck("c-fail", { tasks: ["KOMA-002"], lastResult: "failed" }),
    ]
    const base = createDefaultChecksFilter()

    const flat = filterAndGroupChecks(checks, tasks, base)
    expect(flat).toHaveLength(1)
    expect(flat[0].items.map((c) => c.check.id)).toEqual([
      "c-none-wait",
      "c-pass",
      "c-none-idle",
      "c-fail",
    ])

    const byStatus = filterAndGroupChecks(checks, tasks, { ...base, groupBy: "status" })
    expect(byStatus.map((g) => g.key)).toEqual(["failed", "none", "passed"])
    expect(byStatus[1].items.map((c) => c.check.id)).toEqual(["c-none-wait", "c-none-idle"])

    const byTasks = filterAndGroupChecks(checks, tasks, { ...base, groupBy: "tasks" })
    expect(byTasks.map((g) => g.key)).toEqual(["needs_review", "active", "done"])
    expect(byTasks[1].items.map((c) => c.check.id)).toEqual(["c-none-idle", "c-fail"])
  })

  it("treats grouping as layout rather than an active filter and stores state per project", () => {
    const base = createDefaultChecksFilter()
    expect(hasActiveChecksFilter(base)).toBe(false)
    expect(hasActiveChecksFilter({ ...base, groupBy: "status" })).toBe(false)
    expect(hasActiveChecksFilter({ ...base, search: "login" })).toBe(true)
    expect(hasActiveChecksFilter({ ...base, status: "not_passed" })).toBe(true)
    expect(hasActiveChecksFilter({ ...base, tasks: "needs_review" })).toBe(true)

    saveChecksFilter("proj-a", { ...base, status: "failed", groupBy: "tasks" })
    expect(loadChecksFilter("proj-a")).toEqual({
      search: "",
      status: "failed",
      tasks: "all",
      groupBy: "tasks",
      hasUntestedOnly: false,
    })
    expect(loadChecksFilter("proj-b")).toEqual(base)
  })

  it("filters by Has Untested Items and searches inside structured sections", () => {
    const base = createDefaultChecksFilter()
    const withUntested = makeCheck("c-untested", { title: "Skills Suite", lastResult: "passed" })
    withUntested.check.sections = {
      main: [{ header: "Target Rows", items: [{ id: "m-1", text: "Expand row", expected: "Shows 3 skills" }] }],
      sub: [{ header: "Edge", items: [{ id: "s-1", text: "Narrow width" }] }],
    }
    withUntested.check.runs = [
      {
        id: "r1",
        result: "passed",
        evidence: "",
        author: "Fuzen",
        author_type: "human",
        ran_at: "2026-12-25T10:00:00Z",
        item_results: [
          { item_id: "m-1", tier: "main", header: "Target Rows", text: "Expand row", status: "passed" },
          { item_id: "s-1", tier: "sub", header: "Edge", text: "Narrow width", status: "untested" },
        ],
      },
    ]

    const fullyCovered = makeCheck("c-full", { title: "Mentions", lastResult: "passed" })
    fullyCovered.check.runs = [
      {
        id: "r2",
        result: "passed",
        evidence: "",
        author: "Fuzen",
        author_type: "human",
        ran_at: "2026-12-25T10:00:00Z",
        item_results: [{ item_id: "m-1", tier: "main", text: "Sort matches", status: "passed" }],
      },
    ]

    expect(hasActiveChecksFilter({ ...base, hasUntestedOnly: true })).toBe(true)
    expect(
      [withUntested, fullyCovered]
        .filter((c) => matchesChecksFilter(c, { ...base, hasUntestedOnly: true }, taskIndex))
        .map((c) => c.check.id),
    ).toEqual(["c-untested"])
    expect(matchesChecksFilter(withUntested, { ...base, search: "shows 3 skills" }, taskIndex)).toBe(true)
    expect(matchesChecksFilter(withUntested, { ...base, search: "narrow width" }, taskIndex)).toBe(true)
  })
})

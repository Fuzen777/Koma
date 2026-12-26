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
  toggleCollapsedCheckGroup,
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

    const byStatus = filterAndGroupChecks(checks, tasks, base, "status")
    expect(byStatus.map((g) => g.key)).toEqual(["failed", "none", "passed"])
    expect(byStatus[1].items.map((c) => c.check.id)).toEqual(["c-none-wait", "c-none-idle"])

    const byTasks = filterAndGroupChecks(checks, tasks, base, "tasks")
    expect(byTasks.map((g) => g.key)).toEqual(["needs_review", "active", "done"])
    expect(byTasks[1].items.map((c) => c.check.id)).toEqual(["c-none-idle", "c-fail"])
  })

  it("stores session filters per project and toggles collapsed global group keys cleanly", () => {
    const base = createDefaultChecksFilter()
    expect(hasActiveChecksFilter(base)).toBe(false)
    expect(hasActiveChecksFilter({ ...base, search: "login" })).toBe(true)
    expect(hasActiveChecksFilter({ ...base, status: "not_passed" })).toBe(true)

    saveChecksFilter("proj-a", { ...base, status: "failed" })
    expect(loadChecksFilter("proj-a")).toEqual({
      search: "",
      status: "failed",
      untested: "off",
    })
    expect(loadChecksFilter("proj-b")).toEqual(base)

    expect(toggleCollapsedCheckGroup([], "none:waiting")).toEqual(["none:waiting"])
    expect(toggleCollapsedCheckGroup(["none:waiting"], "status:passed")).toEqual([
      "none:waiting",
      "status:passed",
    ])
    expect(toggleCollapsedCheckGroup(["none:waiting", "status:passed"], "none:waiting")).toEqual([
      "status:passed",
    ])
  })

  it("filters by tri-state Has Untested Items (Off / Main / All) and searches inside structured sections", () => {
    const base = createDefaultChecksFilter()
    const subOnlyUntested = makeCheck("c-sub-untested", { title: "Skills Suite", lastResult: "passed" })
    subOnlyUntested.check.sections = {
      main: [{ header: "Target Rows", items: [{ id: "m-1", text: "Expand row", expected: "Shows 3 skills" }] }],
      sub: [{ header: "Edge", items: [{ id: "s-1", text: "Narrow width" }] }],
    }
    subOnlyUntested.check.runs = [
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

    const mainUntested = makeCheck("c-main-untested", { title: "Main Partial", lastResult: "partial" })
    mainUntested.check.runs = [
      {
        id: "r-mp",
        result: "partial",
        evidence: "",
        author: "Fuzen",
        author_type: "human",
        ran_at: "2026-12-25T10:00:00Z",
        item_results: [
          { item_id: "m-1", tier: "main", text: "Core flow", status: "untested" },
          { item_id: "s-1", tier: "sub", text: "Edge", status: "passed" },
        ],
      },
    ]

    const failedOnly = makeCheck("c-failed-only", { title: "Failed Tested", lastResult: "failed" })
    failedOnly.check.runs = [
      {
        id: "r-fail",
        result: "failed",
        evidence: "",
        author: "Fuzen",
        author_type: "human",
        ran_at: "2026-12-25T10:00:00Z",
        item_results: [
          { item_id: "m-1", tier: "main", text: "Core flow", status: "failed" },
          { item_id: "s-1", tier: "sub", text: "Edge", status: "passed" },
        ],
      },
    ]

    const neverRunAgentOnly = makeCheck("c-agent-only", { title: "Agent Only", lastResult: "passed" })
    neverRunAgentOnly.check.runs = [
      {
        id: "r-agent",
        result: "passed",
        evidence: "Automated",
        author: "Gemini",
        author_type: "agent",
        ran_at: "2026-12-25T10:00:00Z",
      },
    ]

    const waiting = makeCheck("c-waiting", {
      title: "Waiting Re-Verify",
      tasks: ["KOMA-001"],
      outstandingFor: ["KOMA-001"],
      lastResult: "passed",
    })
    waiting.check.runs = [
      {
        id: "r-old-human",
        result: "passed",
        evidence: "",
        author: "Fuzen",
        author_type: "human",
        ran_at: "2026-12-24T10:00:00Z",
        item_results: [{ item_id: "m-1", tier: "main", text: "Core", status: "passed" }],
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

    const all = [
      subOnlyUntested,
      mainUntested,
      failedOnly,
      neverRunAgentOnly,
      waiting,
      fullyCovered,
    ]

    expect(hasActiveChecksFilter({ ...base, untested: "off" })).toBe(false)
    expect(hasActiveChecksFilter({ ...base, untested: "main" })).toBe(true)
    expect(hasActiveChecksFilter({ ...base, untested: "all" })).toBe(true)

    expect(
      all.filter((c) => matchesChecksFilter(c, { ...base, untested: "off" }, taskIndex)).map((c) => c.check.id),
    ).toEqual([
      "c-sub-untested",
      "c-main-untested",
      "c-failed-only",
      "c-agent-only",
      "c-waiting",
      "c-full",
    ])
    expect(
      all.filter((c) => matchesChecksFilter(c, { ...base, untested: "main" }, taskIndex)).map((c) => c.check.id),
    ).toEqual(["c-main-untested", "c-agent-only", "c-waiting"])
    expect(
      all.filter((c) => matchesChecksFilter(c, { ...base, untested: "all" }, taskIndex)).map((c) => c.check.id),
    ).toEqual(["c-sub-untested", "c-main-untested", "c-agent-only", "c-waiting"])

    expect(matchesChecksFilter(subOnlyUntested, { ...base, search: "shows 3 skills" }, taskIndex)).toBe(true)
    expect(matchesChecksFilter(subOnlyUntested, { ...base, search: "narrow width" }, taskIndex)).toBe(true)
  })
})

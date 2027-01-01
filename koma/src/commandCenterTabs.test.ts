import { describe, expect, it } from "vitest"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  buildTaskLookup,
  countCatchUp,
  countWaiting,
  markCatchUpSeen,
  parseCommandCenterViewState,
  selectCatchUp,
  selectStartWork,
  selectWaiting,
} from "./commandCenterTabs"

function makeTask(
  id: string,
  group: StatusGroup,
  overrides: Partial<TaskRecord["task"]> = {},
  projectUid = "proj-1",
): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: projectUid,
    project_name: projectUid,
    project_prefix: "ALPH",
    status_group: group,
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: `Task ${id}`,
      description: "",
      type: "feature",
      status: group,
      priority: 5,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-11T10:00:00Z",
      closed_at: null,
      ...overrides,
    },
  }
}

function makeCheck(id: string, taskIds: string[], projectUid = "proj-1"): OutstandingCheck {
  return {
    project_uid: projectUid,
    project_name: projectUid,
    check_id: id,
    title: `Check ${id}`,
    task_ids: taskIds,
    last_run: null,
  }
}

function makeComment(body: string, createdAt: string) {
  return {
    id: createdAt,
    author: "Claude",
    author_type: "agent" as const,
    body,
    created_at: createdAt,
    updated_at: createdAt,
  }
}

const EVERYTHING = { projectUids: new Set<string>(), search: "" }
const ids = (records: TaskRecord[]) => records.map((record) => record.task.id)

describe("Waiting on You", () => {
  it("lists the check of an ongoing task by its last pass", () => {
    const reviewed = makeTask("ALPH-1", "review", { review_since: "2026-12-10T10:00:00Z" })
    const ongoing = makeTask("ALPH-2", "active", {
      labels: ["ongoing"],
      comments: [makeComment("**Pass**", "2026-12-20T10:00:00Z")],
    })
    const tasks = [reviewed, ongoing]
    const { checks } = selectWaiting(
      [makeCheck("a", ["ALPH-1"]), makeCheck("b", ["ALPH-2"])],
      tasks,
      buildTaskLookup(tasks),
      EVERYTHING,
    )
    expect(checks.map((check) => check.item.check_id)).toEqual(["b", "a"])
  })

  const tasks = [
    makeTask("A-1", "review", { review_since: "2026-12-10T10:00:00Z", aliases: ["OLD-1"] }),
    makeTask("A-2", "review", { review_since: "2026-12-11T10:00:00Z" }),
    makeTask("A-3", "review", { review_since: "2026-12-12T10:00:00Z" }),
    makeTask("A-4", "triage", { priority: 3 }),
    makeTask("A-5", "pending", { priority: 9 }),
    makeTask("A-6", "pending", { labels: ["agent-ready"] }),
    makeTask("A-7", "pending", { priority: 9, blocked_by: ["A-5"] }),
    makeTask("A-8", "pending", { priority: 1, blocked_by: ["a-2", "A-9"], labels: ["agent-ready"] }),
    makeTask("A-9", "done"),
    makeTask("A-10", "pending", { type: "concern" }),
    makeTask("A-11", "pending", { labels: ["ongoing"] }),
    makeTask("A-12", "pending", { blocked_by: ["A-9"] }, "proj-2"),
  ]
  const lookup = buildTaskLookup(tasks)
  const outstanding = [makeCheck("c1", ["OLD-1"]), makeCheck("c2", ["A-3"])]

  it("puts each task in one group, in the order that helps most", () => {
    const groups = selectWaiting(outstanding, tasks, lookup, EVERYTHING)
    expect(groups.checks.map((check) => check.item.check_id)).toEqual(["c2", "c1"])
    expect(ids(groups.checks[1].records)).toEqual(["A-1"])
    expect(ids(groups.reviews)).toEqual(["A-2"])
    expect(ids(groups.grills)).toEqual(["A-5", "A-12", "A-4"])
    // Waiting on a review comes before a higher priority waiting on unstarted work.
    expect(groups.blocked.map((entry) => entry.record.task.id)).toEqual(["A-8", "A-7"])
    expect(ids(groups.blocked[0].blockers)).toEqual(["A-2"])
    expect(countWaiting(groups)).toBe(8)
  })

  it("lists a check of a task that isn't in Review when the core says it waits", () => {
    const groups = selectWaiting([makeCheck("pass", ["A-11"])], tasks, lookup, EVERYTHING)
    expect(groups.checks.map((check) => ids(check.records))).toEqual([["A-11"]])
  })

  it("follows the project filter and the search, without moving a held task to the reviews", () => {
    const other = selectWaiting(outstanding, tasks, lookup, {
      projectUids: new Set(["proj-2"]),
      search: "",
    })
    expect(countWaiting(other)).toBe(1)
    expect(ids(other.grills)).toEqual(["A-12"])

    const byCheckTitle = selectWaiting(outstanding, tasks, lookup, { ...EVERYTHING, search: "check c1" })
    expect(byCheckTitle.checks).toHaveLength(1)
    const byTask = selectWaiting(outstanding, tasks, lookup, { ...EVERYTHING, search: "a-3" })
    expect(byTask.checks.map((check) => check.item.check_id)).toEqual(["c2"])
    expect(byTask.reviews).toEqual([])
  })
})

describe("Start Work", () => {
  it("leaves out projects with nothing to do and starts with the most ready tasks", () => {
    const project = (name: string, ready: number, unready: number) =>
      ({
        uid: name,
        name,
        prefix: name.slice(0, 4),
        agent_ready_count: ready,
        agent_unready_count: unready,
      }) as ProjectSummary
    const projects = [project("Apps", 0, 14), project("Empty", 0, 0), project("Koma", 4, 1)]
    const names = (scope: typeof EVERYTHING) =>
      selectStartWork(projects, scope).map((found) => found.name)
    expect(names(EVERYTHING)).toEqual(["Koma", "Apps"])
    expect(names({ ...EVERYTHING, search: "app" })).toEqual(["Apps"])
    expect(names({ ...EVERYTHING, projectUids: new Set(["Koma"]) })).toEqual(["Koma"])
  })
})

describe("Catch Up", () => {
  const tasks = [
    makeTask("A-1", "done", { closed_at: "2026-12-10T10:00:00Z" }),
    makeTask("A-2", "done", { closed_at: "2026-12-01T10:00:00Z" }),
    makeTask("A-3", "review", { review_since: "2026-12-12T10:00:00Z" }, "proj-2"),
    makeTask("A-4", "parked", {
      comments: [
        makeComment("**Deferred**\n\n- **Why Deferred:** Later", "2026-12-11T10:00:00Z"),
        makeComment("Just a note", "2026-12-13T10:00:00Z"),
      ],
    }),
    makeTask("A-5", "parked"),
  ]
  const seen = { command_center_seen_at: "2026-12-05T00:00:00Z" }

  it("lists what happened since the last look", () => {
    const groups = selectCatchUp(tasks, seen, EVERYTHING)
    expect(groups.finished.map((entry) => entry.record.task.id)).toEqual(["A-1"])
    expect(groups.sentToReview.map((entry) => entry.record.task.id)).toEqual(["A-3"])
    expect(groups.deferred.map((entry) => entry.at)).toEqual(["2026-12-11T10:00:00Z"])
    expect(countCatchUp(selectCatchUp(tasks, {}, EVERYTHING))).toBe(0)
  })

  it("clears everything listed, and nothing that came after it", () => {
    const groups = selectCatchUp(tasks, seen, EVERYTHING)
    const marked = markCatchUpSeen(groups, seen, new Set())
    expect(marked.command_center_seen_at).toBe("2026-12-12T10:00:00Z")
    expect(countCatchUp(selectCatchUp(tasks, marked, EVERYTHING))).toBe(0)
    const later = makeTask("A-6", "done", { closed_at: "2026-12-12T10:00:01Z" })
    expect(countCatchUp(selectCatchUp([...tasks, later], marked, EVERYTHING))).toBe(1)
  })

  it("clears only the filtered projects", () => {
    const scope = { projectUids: new Set(["proj-1"]), search: "" }
    const marked = markCatchUpSeen(selectCatchUp(tasks, seen, scope), seen, scope.projectUids)
    const left = selectCatchUp(tasks, marked, EVERYTHING)
    expect(countCatchUp(left)).toBe(1)
    expect(left.sentToReview).toHaveLength(1)
  })
})

describe("saved view", () => {
  it("falls back to the first tab when nothing valid was saved", () => {
    const fallback = { tab: "waiting", foldedGroups: [] }
    expect(parseCommandCenterViewState(null)).toEqual(fallback)
    expect(parseCommandCenterViewState("{broken")).toEqual(fallback)
    expect(parseCommandCenterViewState('{"tab":"gone","foldedGroups":[1,"checks"]}')).toEqual({
      tab: "waiting",
      foldedGroups: ["checks"],
    })
  })
})

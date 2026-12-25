import type { CheckResult } from "./bindings/CheckResult"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { flattenSectionItems, hasUntestedItemsInLatestHumanRun } from "./checkStructure"

export type CheckStatusBucket = CheckResult | "none"
export type CheckStatusFilter = "all" | "not_passed" | CheckStatusBucket

export type CheckTasksBucket = "needs_review" | "active" | "done" | "unlinked"
export type CheckTasksFilter = "all" | CheckTasksBucket

export type ChecksGroupBy = "none" | "status" | "tasks"

export interface ChecksFilterState {
  search: string
  status: CheckStatusFilter
  tasks: CheckTasksFilter
  groupBy: ChecksGroupBy
  hasUntestedOnly: boolean
}

export type ChecksGroup =
  | { kind: "all"; key: "all"; items: CheckSummary[] }
  | { kind: "status"; key: CheckStatusBucket; items: CheckSummary[] }
  | { kind: "tasks"; key: CheckTasksBucket; items: CheckSummary[] }

export const CHECK_STATUS_ORDER: readonly CheckStatusBucket[] = [
  "failed",
  "partial",
  "none",
  "passed",
]

export const CHECK_TASKS_ORDER: readonly CheckTasksBucket[] = [
  "needs_review",
  "active",
  "done",
  "unlinked",
]

const sessionFiltersByProject = new Map<string, ChecksFilterState>()

export function createDefaultChecksFilter(): ChecksFilterState {
  return {
    search: "",
    status: "all",
    tasks: "all",
    groupBy: "none",
    hasUntestedOnly: false,
  }
}

export function loadChecksFilter(projectUid: string): ChecksFilterState {
  const saved = sessionFiltersByProject.get(projectUid)
  return saved ? { ...saved } : createDefaultChecksFilter()
}

export function saveChecksFilter(projectUid: string, state: ChecksFilterState): void {
  sessionFiltersByProject.set(projectUid, { ...state })
}

export function hasActiveChecksFilter(state: ChecksFilterState): boolean {
  return (
    state.search.trim().length > 0 ||
    state.status !== "all" ||
    state.tasks !== "all" ||
    state.hasUntestedOnly
  )
}

export function checkStatusBucket(summary: CheckSummary): CheckStatusBucket {
  return summary.last_run?.result ?? "none"
}

/** Indexes tasks by canonical ID and historical aliases (case-insensitive). */
export function buildTaskIndex(tasks: ReadonlyArray<TaskRecord>): Map<string, TaskRecord> {
  const index = new Map<string, TaskRecord>()
  for (const record of tasks) {
    index.set(record.task.id.toLowerCase(), record)
    for (const alias of record.task.aliases) {
      index.set(alias.toLowerCase(), record)
    }
  }
  return index
}

export function checkTasksBucket(
  summary: CheckSummary,
  taskIndex: ReadonlyMap<string, TaskRecord>,
): CheckTasksBucket {
  if (summary.outstanding_for.length > 0) {
    return "needs_review"
  }
  const resolved = summary.check.tasks
    .map((id) => taskIndex.get(id.toLowerCase()))
    .filter((record): record is TaskRecord => record !== undefined)

  if (resolved.some((record) => record.status_group !== "done" && record.status_group !== "parked")) {
    return "active"
  }
  if (resolved.length > 0) {
    return "done"
  }
  return "unlinked"
}

export function matchesChecksFilter(
  summary: CheckSummary,
  filter: ChecksFilterState,
  taskIndex: ReadonlyMap<string, TaskRecord>,
): boolean {
  const statusBucket = checkStatusBucket(summary)
  if (filter.status === "not_passed") {
    if (statusBucket === "passed") {
      return false
    }
  } else if (filter.status !== "all" && statusBucket !== filter.status) {
    return false
  }

  if (filter.tasks !== "all") {
    const tasksBucket = checkTasksBucket(summary, taskIndex)
    if (filter.tasks === "active") {
      if (tasksBucket !== "needs_review" && tasksBucket !== "active") {
        return false
      }
    } else if (tasksBucket !== filter.tasks) {
      return false
    }
  }

  if (filter.hasUntestedOnly && !hasUntestedItemsInLatestHumanRun(summary)) {
    return false
  }

  const query = filter.search.trim().toLowerCase()
  if (!query) {
    return true
  }
  const { check } = summary
  const haystacks = [check.title, check.id, check.steps, check.expected]
  if (check.sections) {
    for (const { header, item } of flattenSectionItems(check.sections)) {
      if (header) {
        haystacks.push(header)
      }
      haystacks.push(item.text)
      if (item.expected) {
        haystacks.push(item.expected)
      }
    }
  }
  for (const taskId of check.tasks) {
    haystacks.push(taskId)
    const linked = taskIndex.get(taskId.toLowerCase())
    if (linked) {
      haystacks.push(linked.task.title)
    }
  }
  return haystacks.some((text) => text.toLowerCase().includes(query))
}

function groupByBuckets<Key extends string>(
  items: ReadonlyArray<CheckSummary>,
  order: readonly Key[],
  keyOf: (item: CheckSummary) => Key,
): Array<{ key: Key; items: CheckSummary[] }> {
  const buckets = new Map<Key, CheckSummary[]>()
  for (const item of items) {
    const key = keyOf(item)
    const list = buckets.get(key)
    if (list) {
      list.push(item)
    } else {
      buckets.set(key, [item])
    }
  }
  const groups: Array<{ key: Key; items: CheckSummary[] }> = []
  for (const key of order) {
    const grouped = buckets.get(key)
    if (grouped && grouped.length > 0) {
      groups.push({ key, items: grouped })
    }
  }
  return groups
}

export function filterAndGroupChecks(
  checks: ReadonlyArray<CheckSummary>,
  tasks: ReadonlyArray<TaskRecord>,
  filter: ChecksFilterState,
): ChecksGroup[] {
  const taskIndex = buildTaskIndex(tasks)
  const filtered = checks
    .filter((summary) => matchesChecksFilter(summary, filter, taskIndex))
    .sort((a, b) => Number(b.outstanding_for.length > 0) - Number(a.outstanding_for.length > 0))

  if (filtered.length === 0) {
    return []
  }
  if (filter.groupBy === "status") {
    return groupByBuckets(filtered, CHECK_STATUS_ORDER, checkStatusBucket).map((group) => ({
      kind: "status",
      ...group,
    }))
  }
  if (filter.groupBy === "tasks") {
    return groupByBuckets(filtered, CHECK_TASKS_ORDER, (item) =>
      checkTasksBucket(item, taskIndex),
    ).map((group) => ({
      kind: "tasks",
      ...group,
    }))
  }
  return [{ kind: "all", key: "all", items: filtered }]
}

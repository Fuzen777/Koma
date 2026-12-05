import type { SortKey } from "./bindings/SortKey"
import type { SortPrefs } from "./bindings/SortPrefs"
import type { SortRule } from "./bindings/SortRule"
import type { TaskRecord } from "./bindings/TaskRecord"
import { effortRank } from "./effort"
import { compareTaskIds, isTaskBlocked, parseTimestampMs } from "./taskUtils"

/**
 * Manual order outside the board: by status in the project's order, then by each card's place
 * within its column.
 */
export function sortByManualOrder(
  tasks: ReadonlyArray<TaskRecord>,
  statusOrder: ReadonlyArray<string>,
): TaskRecord[] {
  const rank = new Map(statusOrder.map((id, index) => [id.toLowerCase(), index]))
  const unranked = statusOrder.length
  return [...tasks].sort(
    (a, b) =>
      (rank.get(a.task.status.toLowerCase()) ?? unranked) -
        (rank.get(b.task.status.toLowerCase()) ?? unranked) ||
      a.task.order - b.task.order ||
      compareTaskIds(a.task.id, b.task.id),
  )
}

/** Sort keys offered in Sort By, in menu order. */
export const SORT_KEYS: ReadonlyArray<SortKey> = [
  "manual",
  "activity",
  "priority",
  "id",
  "effort",
  "created",
  "title",
  "custom",
]

/** Keys a Custom rule can use: every key that sorts by a task's own value. */
export const RULE_KEYS: ReadonlyArray<SortKey> = SORT_KEYS.filter(
  (key) => key !== "manual" && key !== "custom",
)

/** The direction a key starts in: newest, highest and largest first, otherwise A to Z. */
export function defaultDescending(key: SortKey): boolean {
  return key === "activity" || key === "priority" || key === "created"
}

/** Latest of created, edited, or commented. */
export function lastActivityMs(record: TaskRecord): number {
  return Math.max(
    parseTimestampMs(record.task.created_at),
    parseTimestampMs(record.task.updated_at),
    ...record.task.comments.map((comment) =>
      Math.max(parseTimestampMs(comment.created_at), parseTimestampMs(comment.updated_at)),
    ),
  )
}

/**
 * Compares two tasks by one rule. Unestimated effort sorts last in both directions. Returns 0
 * for Manual and Custom, which are not values of a task.
 */
function compareByRule(a: TaskRecord, b: TaskRecord, rule: SortRule): number {
  const factor = rule.descending ? -1 : 1
  switch (rule.key) {
    case "activity":
      return (lastActivityMs(a) - lastActivityMs(b)) * factor
    case "priority":
      return (a.task.priority - b.task.priority) * factor
    case "id":
      return compareTaskIds(a.task.id, b.task.id) * factor
    case "effort": {
      const rankA = effortRank(a.task.effort)
      const rankB = effortRank(b.task.effort)
      if (rankA === null || rankB === null) {
        return rankA === rankB ? 0 : rankA === null ? 1 : -1
      }
      return (rankA - rankB) * factor
    }
    case "created":
      return (parseTimestampMs(a.task.created_at) - parseTimestampMs(b.task.created_at)) * factor
    case "title":
      return a.task.title.localeCompare(b.task.title) * factor
    default:
      return 0
  }
}

/** The rules a Sort By choice applies, in order. */
export function sortRulesOf(sort: SortPrefs): SortRule[] {
  if (sort.key === "manual") {
    return []
  }
  if (sort.key === "custom") {
    return sort.custom_rules.filter((rule) => RULE_KEYS.includes(rule.key))
  }
  return [{ key: sort.key, descending: sort.descending }]
}

/** Under Manual, cards keep their dragged order and can be reordered within a column. */
export function isManualSort(sort: SortPrefs): boolean {
  return sort.key === "manual"
}

/**
 * Sorts tasks by a Sort By choice: Ready First (when on, and not under Manual), then each rule,
 * then the input order (manual order), then ID. Manual keeps the input order.
 */
export function sortTasks(
  tasks: ReadonlyArray<TaskRecord>,
  sort: SortPrefs,
  allTasks: ReadonlyArray<TaskRecord>,
): TaskRecord[] {
  const rules = sortRulesOf(sort)
  const readyFirst = sort.ready_first && sort.key !== "manual"
  if (rules.length === 0 && !readyFirst) {
    return [...tasks]
  }
  const blocked = readyFirst
    ? new Map(tasks.map((record) => [record.internal_uid, isTaskBlocked(record, allTasks)]))
    : null
  const position = new Map(tasks.map((record, index) => [record.internal_uid, index]))
  return [...tasks].sort((a, b) => {
    if (blocked) {
      const blockedDiff =
        Number(blocked.get(a.internal_uid)) - Number(blocked.get(b.internal_uid))
      if (blockedDiff !== 0) {
        return blockedDiff
      }
    }
    for (const rule of rules) {
      const cmp = compareByRule(a, b, rule)
      if (cmp !== 0) {
        return cmp
      }
    }
    return (
      (position.get(a.internal_uid) ?? 0) - (position.get(b.internal_uid) ?? 0) ||
      compareTaskIds(a.task.id, b.task.id)
    )
  })
}

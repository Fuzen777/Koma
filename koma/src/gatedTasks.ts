import type { TaskRecord } from "./bindings/TaskRecord"
import { isOngoing, lastPassAt } from "./ongoing"
import { strings } from "./strings"
import { formatShortDate } from "./taskUtils"

/** A task that asks for a check now, as the run dialog shows it. */
export interface RunCheckGatedTask {
  id: string
  /** An ongoing task is never marked Done or sent back by a run: it only gets passes. */
  isOngoing: boolean
  reviewSince?: string | null
  passedAt?: string | null
}

export function gatedTaskOf(id: string, record: TaskRecord | undefined): RunCheckGatedTask {
  const ongoing = isOngoing(record?.task.labels ?? [])
  return {
    id: record?.task.id ?? id,
    isOngoing: ongoing,
    reviewSince: record?.task.review_since,
    passedAt: ongoing && record ? lastPassAt(record.task.comments) : null,
  }
}

/** Since when a task asks for a check. */
export function gatedSinceLabel(task: RunCheckGatedTask): string | null {
  if (task.passedAt) {
    return `${strings.checks.passLogged} ${formatShortDate(task.passedAt)}`
  }
  return task.reviewSince
    ? `${strings.checks.inReviewSince} ${formatShortDate(task.reviewSince)}`
    : null
}

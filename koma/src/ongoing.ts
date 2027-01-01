import type { Comment } from "./bindings/Comment"
import type { TaskRecord } from "./bindings/TaskRecord"
import { parseTimestampMs } from "./taskUtils"

/** Built-in label for tasks whose goal keeps moving (`LABEL_ONGOING` in the core). */
const ONGOING_LABEL = "ongoing"

/** First line of a comment that records one round of work on an ongoing task. */
const PASS_HEADING = "**Pass**"

/** True for a task that isn't meant to be finished. */
export function isOngoing(labels: ReadonlyArray<string>): boolean {
  return labels.some((label) => label.toLowerCase() === ONGOING_LABEL)
}

/** True while passes can be logged: an ongoing task that was not closed after all. */
export function acceptsPasses(record: TaskRecord): boolean {
  return record.status_group !== "done" && isOngoing(record.task.labels)
}

export function buildPassComment(note: string): string {
  const trimmed = note.trim()
  return trimmed ? `${PASS_HEADING}\n\n${trimmed}` : PASS_HEADING
}

function isPassComment(body: string): boolean {
  return body.trimStart().split(/\r?\n/, 1)[0].trim() === PASS_HEADING
}

/** When the latest pass was logged, or null when there is none. */
export function lastPassAt(comments: ReadonlyArray<Comment>): string | null {
  return comments
    .filter((comment) => isPassComment(comment.body))
    .reduce<string | null>(
      (latest, { created_at }) =>
        latest === null || parseTimestampMs(created_at) > parseTimestampMs(latest)
          ? created_at
          : latest,
      null,
    )
}

/** `lastPassAt` as a time in milliseconds. */
export function lastPassMs(comments: ReadonlyArray<Comment>): number | null {
  const passedAt = lastPassAt(comments)
  return passedAt === null ? null : parseTimestampMs(passedAt)
}

/** Those of `ids` whose task can be marked Done or sent back: an ongoing one only gets passes. */
export function finishableTaskIds(
  ids: ReadonlyArray<string>,
  find: (id: string) => TaskRecord | undefined,
): string[] {
  return ids.filter((id) => !isOngoing(find(id)?.task.labels ?? []))
}

/** Whole calendar days between two moments, in local time. */
export function calendarDaysBetween(fromMs: number, toMs: number): number {
  const dayNumber = (ms: number) => {
    const date = new Date(ms)
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  }
  return Math.max(0, dayNumber(toMs) - dayNumber(fromMs))
}

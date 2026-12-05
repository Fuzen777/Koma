import type { Comment } from "./bindings/Comment"
import type { TaskRecord } from "./bindings/TaskRecord"

/** First line of a deferral comment, as written by `deferral_comment_body` in the core. */
const DEFERRAL_HEADING = "**Deferred**"
const WHY_PREFIX = "- **Why Deferred:** "
const TRIGGER_PREFIX = "- **Trigger:** "

export interface DeferralNote {
  whyDeferred: string | null
  trigger: string | null
}

/**
 * Mirrors the core's `deferral_comment_body` for the browser stand-ins; the app itself never
 * writes the comment, the core does.
 */
export function buildDeferralComment(
  whyDeferred: string | null | undefined,
  trigger: string | null | undefined,
): string | null {
  const clean = (value: string | null | undefined) => value?.split(/\s+/).filter(Boolean).join(" ") || null
  const why = clean(whyDeferred)
  const evidence = clean(trigger)
  if (!why && !evidence) {
    return null
  }
  let body = `${DEFERRAL_HEADING}\n`
  if (why) {
    body += `\n${WHY_PREFIX}${why}`
  }
  if (evidence) {
    body += `\n${TRIGGER_PREFIX}${evidence}`
  }
  return body
}

/** Reads one deferral comment back, or null when the comment is not one. */
export function parseDeferralComment(body: string): DeferralNote | null {
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  if (lines[0]?.trim() !== DEFERRAL_HEADING) {
    return null
  }
  const valueAfter = (prefix: string) =>
    lines.find((line) => line.startsWith(prefix))?.slice(prefix.length).trim() || null
  const note = { whyDeferred: valueAfter(WHY_PREFIX), trigger: valueAfter(TRIGGER_PREFIX) }
  return note.whyDeferred || note.trigger ? note : null
}

/** The most recent deferral note on a task, shown on the Parked view. */
export function latestDeferral(comments: ReadonlyArray<Comment>): DeferralNote | null {
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    const note = parseDeferralComment(comments[index].body)
    if (note) {
      return note
    }
  }
  return null
}

type ParkedListener = (record: TaskRecord) => void
const parkedListeners = new Set<ParkedListener>()

/** Lets the deferral prompt hear about tasks the user just parked from anywhere in the app. */
export function onTaskParked(listener: ParkedListener): () => void {
  parkedListeners.add(listener)
  return () => {
    parkedListeners.delete(listener)
  }
}

export function announceTaskParked(record: TaskRecord): void {
  for (const listener of parkedListeners) {
    listener(record)
  }
}

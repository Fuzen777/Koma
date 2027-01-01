import type { Comment } from "./bindings/Comment"
import type { TaskRecord } from "./bindings/TaskRecord"

/** First line of a deferral comment, as written by `deferral_comment_body` in the core. */
const DEFERRAL_HEADING = "**Deferred**"
const WHY_PREFIX = "- **Why Deferred:**"
const TRIGGER_PREFIX = "- **Trigger:**"
/** Markdown that only works at the start of a line: lists, quotes, headings, tables and fences. */
const BLOCK_START_RE = /^(?:[-*+] |\d+[.)] |#{1,6} |>|\||```|~~~)/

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
  const item = (prefix: string, value: string | null | undefined) => {
    const text = value?.replace(/\r\n?/g, "\n").trim()
    if (!text) {
      return ""
    }
    const lines = text.split("\n").map((line) => line.trimEnd())
    if (BLOCK_START_RE.test(text)) {
      lines.unshift("")
    }
    const [first, ...rest] = lines
    return [`\n${prefix}${first && ` ${first}`}`, ...rest.map((line) => line && `  ${line}`)].join("\n")
  }
  const items = item(WHY_PREFIX, whyDeferred) + item(TRIGGER_PREFIX, trigger)
  return items ? `${DEFERRAL_HEADING}\n${items}` : null
}

/** Reads one deferral comment back, or null when the comment is not one. */
export function parseDeferralComment(body: string): DeferralNote | null {
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  if (lines[0]?.trim() !== DEFERRAL_HEADING) {
    return null
  }
  const valueAfter = (prefix: string) => {
    const start = lines.findIndex((line) => line.startsWith(prefix))
    if (start < 0) {
      return null
    }
    const rest = lines.slice(start + 1)
    const end = rest.findIndex((line) => /^\S/.test(line))
    const continued = (end < 0 ? rest : rest.slice(0, end)).map((line) => line.replace(/^ {2}/, ""))
    return [lines[start].slice(prefix.length), ...continued].join("\n").trim() || null
  }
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

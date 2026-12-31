import type { TaskRecord } from "./bindings/TaskRecord"
import { lastActivityMs } from "./taskSort"
import { compareTaskIds } from "./taskUtils"

export interface ActiveMentionMatch {
  query: string
  startIndex: number
  endIndex: number
}

const MAX_DEFAULT_CANDIDATES = 8

/**
 * Detects an active `@query` mention token ending at `caretIndex` when `@` starts a word.
 */
export function detectActiveMentionQuery(
  text: string,
  caretIndex: number,
): ActiveMentionMatch | null {
  if (caretIndex < 0 || caretIndex > text.length) {
    return null
  }
  const beforeCaret = text.slice(0, caretIndex)
  const atIndex = beforeCaret.lastIndexOf("@")
  if (atIndex === -1) {
    return null
  }
  if (atIndex > 0) {
    const prev = beforeCaret[atIndex - 1]
    if (!/[\s([{"'.,;:]/.test(prev)) {
      return null
    }
  }
  const query = beforeCaret.slice(atIndex + 1)
  if (/[\s\n\r]/.test(query) || !/^[A-Za-z0-9_-]*$/.test(query)) {
    return null
  }
  return {
    query,
    startIndex: atIndex,
    endIndex: caretIndex,
  }
}

/** The subproject a task link is made from. Without one, nothing changes in the ranking. */
export interface LinkOrigin {
  projectUid: string | null
  subproject: string | null
}

function isSameSubproject(record: TaskRecord, origin: LinkOrigin | undefined): boolean {
  return Boolean(
    origin?.projectUid &&
      origin.subproject &&
      record.project_uid === origin.projectUid &&
      record.task.subproject === origin.subproject,
  )
}

/**
 * Filters and ranks tasks across all projects by ID, aliases, prefix, project name, and title.
 * With an `origin`, its subproject decides between equally good matches, before priority does.
 */
export function filterMentionCandidates(
  tasks: ReadonlyArray<TaskRecord>,
  query: string,
  limit: number = MAX_DEFAULT_CANDIDATES,
  origin?: LinkOrigin,
): TaskRecord[] {
  const needle = query.trim().toLowerCase()
  const scored: Array<{ rank: number; record: TaskRecord }> = []

  for (const record of tasks) {
    if (!needle) {
      scored.push({ rank: 10, record })
      continue
    }
    const idLower = record.task.id.toLowerCase()
    const titleLower = record.task.title.toLowerCase()
    const projLower = record.project_name.toLowerCase()
    const prefixLower = record.project_prefix.toLowerCase()
    const aliasExactOrPrefix = record.task.aliases.some((alias) =>
      alias.toLowerCase().startsWith(needle),
    )
    const aliasContains = record.task.aliases.some((alias) =>
      alias.toLowerCase().includes(needle),
    )

    let rank: number | null = null
    if (idLower.startsWith(needle) || aliasExactOrPrefix) {
      rank = 0
    } else if (idLower.includes(needle) || aliasContains) {
      rank = 1
    } else if (prefixLower.startsWith(needle)) {
      rank = 2
    } else if (titleLower.includes(needle) || projLower.includes(needle)) {
      rank = 3
    }

    if (rank !== null) {
      scored.push({ rank, record })
    }
  }

  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(isSameSubproject(b.record, origin)) - Number(isSameSubproject(a.record, origin)) ||
      b.record.task.priority - a.record.task.priority ||
      a.record.task.id.localeCompare(b.record.task.id),
  )

  return scored.slice(0, limit).map((item) => item.record)
}

/**
 * Task picker matches. With nothing typed, the most recently changed tasks come first: those of the
 * origin's subproject, then of its project, then the others. A search keeps the `@` mention ranking.
 */
export function filterPickerCandidates(
  tasks: ReadonlyArray<TaskRecord>,
  query: string,
  limit: number,
  origin: LinkOrigin = { projectUid: null, subproject: null },
): TaskRecord[] {
  if (query.trim()) {
    return filterMentionCandidates(tasks, query, limit, origin)
  }
  const distance = (record: TaskRecord) => {
    if (isSameSubproject(record, origin)) {
      return 0
    }
    return origin.projectUid === null || record.project_uid === origin.projectUid ? 1 : 2
  }
  return tasks
    .map((record) => ({
      record,
      distance: distance(record),
      activity: lastActivityMs(record),
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        b.activity - a.activity ||
        compareTaskIds(a.record.task.id, b.record.task.id),
    )
    .slice(0, limit)
    .map((item) => item.record)
}

export const MAX_CURRENT_PROJECT_MENTIONS = 7
export const MAX_OTHER_PROJECT_MENTIONS = 5

export interface PartitionedMentionCandidates {
  currentProject: TaskRecord[]
  otherProjects: TaskRecord[]
  /** Combined keyboard-navigation order: current project matches followed by other projects. */
  all: TaskRecord[]
}

/**
 * Partitions matching `@` mention candidates so current-project tasks appear first
 * (up to `currentLimit`), followed by other projects (up to `otherLimit`).
 * When `currentProjectUid` is unset, returns a single flat ranked list with no separator.
 */
export function partitionMentionCandidates(
  tasks: ReadonlyArray<TaskRecord>,
  query: string,
  currentProjectUid?: string | null,
  currentLimit: number = MAX_CURRENT_PROJECT_MENTIONS,
  otherLimit: number = MAX_OTHER_PROJECT_MENTIONS,
): PartitionedMentionCandidates {
  if (!currentProjectUid) {
    const all = filterMentionCandidates(tasks, query, currentLimit)
    return { currentProject: [], otherProjects: all, all }
  }
  const inCurrent: TaskRecord[] = []
  const inOther: TaskRecord[] = []
  for (const record of tasks) {
    if (record.project_uid === currentProjectUid) {
      inCurrent.push(record)
    } else {
      inOther.push(record)
    }
  }
  const currentProject = filterMentionCandidates(inCurrent, query, currentLimit)
  const otherProjects = filterMentionCandidates(inOther, query, otherLimit)
  return {
    currentProject,
    otherProjects,
    all: [...currentProject, ...otherProjects],
  }
}

/**
 * Replaces the active `@query` slice with `@ID-### ` and returns the updated text and cursor offset.
 */
export function insertMentionAtRange(
  text: string,
  startIndex: number,
  endIndex: number,
  taskId: string,
): { text: string; nextCaret: number } {
  const after = text.slice(endIndex)
  const needsTrailingSpace = after.length === 0 || !/^[\s.,;:!?)\]]/.test(after[0])
  const replacement = `@${taskId}${needsTrailingSpace ? " " : ""}`
  const nextText = `${text.slice(0, startIndex)}${replacement}${after}`
  return {
    text: nextText,
    nextCaret: startIndex + replacement.length,
  }
}

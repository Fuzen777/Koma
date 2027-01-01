import type { AppSettings } from "./bindings/AppSettings"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { isConcern } from "./concerns"
import { parseDeferralComment } from "./deferral"
import { isOngoing, lastPassAt } from "./ongoing"
import {
  comparePriorityOrderCreated,
  hasAgentReady,
  matchesTaskTextQuery,
  parseTimestampMs,
} from "./taskUtils"

export const COMMAND_CENTER_TABS = ["waiting", "start", "catchUp"] as const
export type CommandCenterTab = (typeof COMMAND_CENTER_TABS)[number]

/** Rows a group shows before Show More. */
export const TAB_GROUP_LIMIT = 5

/** What the tabs are narrowed to: no project means all of them. */
export interface CommandCenterScope {
  projectUids: ReadonlySet<string>
  search: string
}

/** Finds tasks by ID or former ID, in one project first when its UID is given. */
export interface TaskLookup {
  find: (id: string, projectUid?: string) => TaskRecord | undefined
}

export function buildTaskLookup(tasks: ReadonlyArray<TaskRecord>): TaskLookup {
  const everywhere = new Map<string, TaskRecord>()
  const byProject = new Map<string, TaskRecord>()
  const add = (id: string, record: TaskRecord) => {
    const key = id.trim().toLowerCase()
    const projectKey = `${record.project_uid}:${key}`
    if (!everywhere.has(key)) {
      everywhere.set(key, record)
    }
    if (!byProject.has(projectKey)) {
      byProject.set(projectKey, record)
    }
  }
  // Current IDs first, so that another task's former ID never hides them.
  for (const record of tasks) {
    add(record.task.id, record)
  }
  for (const record of tasks) {
    record.task.aliases.forEach((alias) => add(alias, record))
  }
  return {
    find: (id, projectUid) => {
      const key = id.trim().toLowerCase()
      return (projectUid ? byProject.get(`${projectUid}:${key}`) : undefined) ?? everywhere.get(key)
    },
  }
}

function isInScope(projectUid: string, scope: CommandCenterScope): boolean {
  return scope.projectUids.size === 0 || scope.projectUids.has(projectUid)
}

export interface WaitingCheck {
  item: OutstandingCheck
  /** The tasks it holds, as far as they are known. */
  records: TaskRecord[]
}

export interface BlockedTask {
  record: TaskRecord
  blockers: TaskRecord[]
}

export interface WaitingGroups {
  checks: WaitingCheck[]
  reviews: TaskRecord[]
  grills: TaskRecord[]
  blocked: BlockedTask[]
}

function reviewEntryMs(record: TaskRecord): number {
  return parseTimestampMs(record.task.review_since ?? record.task.updated_at)
}

/** Since when a task asks for its checks: its latest pass when ongoing, else its entry in Review. */
function askedSinceMs(record: TaskRecord): number {
  const passedAt = isOngoing(record.task.labels) ? lastPassAt(record.task.comments) : null
  return passedAt ? parseTimestampMs(passedAt) : reviewEntryMs(record)
}

function openBlockers(record: TaskRecord, lookup: TaskLookup): TaskRecord[] {
  return record.task.blocked_by.flatMap((id) => {
    const blocker = lookup.find(id)
    return blocker && blocker.status_group !== "done" && blocker.status_group !== "parked"
      ? [blocker]
      : []
  })
}

/**
 * Everything that waits on a person, each task in one group only: a task in Review that still has a
 * check to run is listed through its check.
 */
export function selectWaiting(
  outstanding: ReadonlyArray<OutstandingCheck>,
  visibleTasks: ReadonlyArray<TaskRecord>,
  lookup: TaskLookup,
  scope: CommandCenterScope,
): WaitingGroups {
  const query = scope.search.trim().toLowerCase()
  const inScope = visibleTasks.filter(
    (record) => isInScope(record.project_uid, scope) && !isConcern(record),
  )
  const matching = inScope.filter((record) => matchesTaskTextQuery(record, scope.search))

  const heldByCheck = new Set<string>()
  const checks: WaitingCheck[] = []
  for (const item of outstanding) {
    const records = item.task_ids.flatMap((id) => lookup.find(id, item.project_uid) ?? [])
    records.forEach((record) => heldByCheck.add(record.internal_uid))
    if (
      isInScope(item.project_uid, scope) &&
      (item.title.toLowerCase().includes(query) ||
        records.some((record) => matchesTaskTextQuery(record, scope.search)))
    ) {
      checks.push({ item, records })
    }
  }
  const newestMs = (check: WaitingCheck) => Math.max(0, ...check.records.map(askedSinceMs))
  checks.sort((a, b) => newestMs(b) - newestMs(a) || a.item.title.localeCompare(b.item.title))

  const reviews = matching
    .filter((record) => record.status_group === "review" && !heldByCheck.has(record.internal_uid))
    .sort((a, b) => reviewEntryMs(b) - reviewEntryMs(a))

  const grills: TaskRecord[] = []
  const blocked: BlockedTask[] = []
  for (const record of matching) {
    const notStarted = record.status_group === "triage" || record.status_group === "pending"
    if ((!notStarted && record.status_group !== "active") || isOngoing(record.task.labels)) {
      continue
    }
    const blockers = openBlockers(record, lookup)
    if (blockers.length > 0) {
      blocked.push({ record, blockers })
    } else if (notStarted && !hasAgentReady(record.task.labels)) {
      grills.push(record)
    }
  }
  grills.sort(comparePriorityOrderCreated)
  // Those a review would unblock come first: that is what the person can act on.
  const waitsOnReview = (entry: BlockedTask) =>
    entry.blockers.some((blocker) => blocker.status_group === "review") ? 0 : 1
  blocked.sort(
    (a, b) =>
      waitsOnReview(a) - waitsOnReview(b) || comparePriorityOrderCreated(a.record, b.record),
  )

  return { checks, reviews, grills, blocked }
}

export function countWaiting(groups: WaitingGroups): number {
  return (
    groups.checks.length + groups.reviews.length + groups.grills.length + groups.blocked.length
  )
}

/** Projects with something to work on or to grill, those with the most ready tasks first. */
export function selectStartWork(
  projects: ReadonlyArray<ProjectSummary>,
  scope: CommandCenterScope,
): ProjectSummary[] {
  const query = scope.search.trim().toLowerCase()
  return projects
    .filter(
      (project) =>
        isInScope(project.uid, scope) &&
        project.agent_ready_count + project.agent_unready_count > 0 &&
        (project.name.toLowerCase().includes(query) ||
          project.prefix.toLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        b.agent_ready_count - a.agent_ready_count ||
        b.agent_unready_count - a.agent_unready_count ||
        a.name.localeCompare(b.name),
    )
}

export type CommandCenterSeen = Pick<
  AppSettings,
  "command_center_seen_at" | "command_center_seen_projects"
>

export interface CatchUpEntry {
  record: TaskRecord
  /** When it happened, as Koma recorded it. */
  at: string
}

export interface CatchUpGroups {
  finished: CatchUpEntry[]
  sentToReview: CatchUpEntry[]
  deferred: CatchUpEntry[]
}

function seenMs(projectUid: string, seen: CommandCenterSeen): number {
  return Math.max(
    parseTimestampMs(seen.command_center_seen_at ?? null),
    parseTimestampMs(seen.command_center_seen_projects?.[projectUid] ?? null),
  )
}

/** What was finished, sent to Review or deferred since the last Mark as Seen, newest first. */
export function selectCatchUp(
  visibleTasks: ReadonlyArray<TaskRecord>,
  seen: CommandCenterSeen,
  scope: CommandCenterScope,
): CatchUpGroups {
  const groups: CatchUpGroups = { finished: [], sentToReview: [], deferred: [] }
  // Until the first launch has stored where to start from, everything would look new.
  if (!seen.command_center_seen_at) {
    return groups
  }
  const addIfNew = (entries: CatchUpEntry[], record: TaskRecord, at: string | null | undefined) => {
    if (at && parseTimestampMs(at) > seenMs(record.project_uid, seen)) {
      entries.push({ record, at })
    }
  }
  for (const record of visibleTasks) {
    if (
      !isInScope(record.project_uid, scope) ||
      !matchesTaskTextQuery(record, scope.search)
    ) {
      continue
    }
    if (record.status_group === "done") {
      addIfNew(groups.finished, record, record.task.closed_at)
    } else if (record.status_group === "review") {
      addIfNew(groups.sentToReview, record, record.task.review_since)
    } else if (record.status_group === "parked") {
      const note = record.task.comments.findLast(
        (comment) => parseDeferralComment(comment.body) !== null,
      )
      addIfNew(groups.deferred, record, note?.created_at)
    }
  }
  const newestFirst = (a: CatchUpEntry, b: CatchUpEntry) =>
    parseTimestampMs(b.at) - parseTimestampMs(a.at)
  groups.finished.sort(newestFirst)
  groups.sentToReview.sort(newestFirst)
  groups.deferred.sort(newestFirst)
  return groups
}

export function countCatchUp(groups: CatchUpGroups): number {
  return groups.finished.length + groups.sentToReview.length + groups.deferred.length
}

/**
 * The settings that clear the listed entries. They stop at the newest one listed rather than at the
 * present moment, so that something recorded meanwhile still shows up. With a project filter, only
 * those projects are cleared.
 */
export function markCatchUpSeen(
  groups: CatchUpGroups,
  seen: CommandCenterSeen,
  projectUids: ReadonlySet<string>,
): CommandCenterSeen {
  const entries = [...groups.finished, ...groups.sentToReview, ...groups.deferred]
  if (entries.length === 0) {
    return seen
  }
  const newest = entries.reduce((a, b) =>
    parseTimestampMs(b.at) > parseTimestampMs(a.at) ? b : a,
  ).at
  if (projectUids.size === 0) {
    return { command_center_seen_at: newest, command_center_seen_projects: undefined }
  }
  return {
    command_center_seen_at: seen.command_center_seen_at,
    command_center_seen_projects: {
      ...seen.command_center_seen_projects,
      ...Object.fromEntries(Array.from(projectUids, (uid) => [uid, newest])),
    },
  }
}

const VIEW_STORAGE_KEY = "koma.commandCenter"

/** The last tab used and the folded groups, kept on this PC. */
export interface CommandCenterViewState {
  tab: CommandCenterTab
  foldedGroups: string[]
}

export function parseCommandCenterViewState(raw: string | null): CommandCenterViewState {
  const fallback: CommandCenterViewState = { tab: "waiting", foldedGroups: [] }
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<CommandCenterViewState> | null
    return {
      tab: COMMAND_CENTER_TABS.find((tab) => tab === saved?.tab) ?? fallback.tab,
      foldedGroups: Array.isArray(saved?.foldedGroups)
        ? saved.foldedGroups.filter((group) => typeof group === "string")
        : fallback.foldedGroups,
    }
  } catch {
    return fallback
  }
}

export function loadCommandCenterViewState(): CommandCenterViewState {
  return parseCommandCenterViewState(localStorage.getItem(VIEW_STORAGE_KEY))
}

export function saveCommandCenterViewState(state: CommandCenterViewState): void {
  localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(state))
}

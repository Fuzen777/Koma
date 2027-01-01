import { isConcern } from "./concerns"
import { effortRank, matchesEffortFilter, type EffortFilterValue } from "./effort"
import type { BundledSkillId } from "./bindings/BundledSkillId"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { StatusDef } from "./bindings/StatusDef"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskPreview } from "./bindings/TaskPreview"
import type { TaskRecord } from "./bindings/TaskRecord"

export const QUICK_WIN_LABEL = "quick-win"

export const MIN_CARD_TITLE_LINES = 1
export const MAX_CARD_TITLE_LINES = 10
export const DEFAULT_CARD_TITLE_LINES = 4

/** Keeps the Board card title line limit within 1–10, falling back to the default. */
export function clampCardTitleLines(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return DEFAULT_CARD_TITLE_LINES
  }
  return Math.min(MAX_CARD_TITLE_LINES, Math.max(MIN_CARD_TITLE_LINES, Math.round(value)))
}
const MS_PER_DAY = 86_400_000

export type ListSortField =
  | "priority"
  | "id"
  | "title"
  | "status"
  | "type"
  | "effort"
  | "updated"
export type SortDirection = "asc" | "desc"

export interface ListFilterState {
  search: string
  status: string | null
  type: string | null
  label: string | null
  minPriority: number | null
  effort: EffortFilterValue
  quickWinOnly: boolean
  includeDone: boolean
}

export interface ListSortState {
  field: ListSortField
  direction: SortDirection
}

export interface CommandCenterBuckets {
  review: TaskRecord[]
  active: TaskRecord[]
  triage: TaskRecord[]
}

export interface RelatedLink {
  id: string
  /** The task that stores the link: removing it edits that task. */
  owner: TaskRecord
  record: TaskRecord | undefined
}

/**
 * Related links are stored on one task but shown on both: the IDs this task lists, then the
 * tasks that list it. Matching is case-insensitive and also accepts historical aliases.
 */
export function collectRelatedLinks(
  record: TaskRecord,
  allTasks: ReadonlyArray<TaskRecord>,
): RelatedLink[] {
  const matches = (candidate: TaskRecord, id: string) => {
    const needle = id.toLowerCase()
    return (
      candidate.task.id.toLowerCase() === needle ||
      candidate.task.aliases.some((alias) => alias.toLowerCase() === needle)
    )
  }
  const links: RelatedLink[] = (record.task.related ?? []).map((id) => ({
    id,
    owner: record,
    record: allTasks.find((candidate) => matches(candidate, id)),
  }))
  for (const candidate of allTasks) {
    if (candidate.internal_uid === record.internal_uid) {
      continue
    }
    const pointsHere = (candidate.task.related ?? []).some((id) => matches(record, id))
    const alreadyListed = links.some((link) => link.record?.internal_uid === candidate.internal_uid)
    if (pointsHere && !alreadyListed) {
      links.push({ id: candidate.task.id, owner: candidate, record: candidate })
    }
  }
  return links
}

export function createDefaultListFilter(): ListFilterState {
  return {
    search: "",
    status: null,
    type: null,
    label: null,
    minPriority: null,
    effort: null,
    quickWinOnly: false,
    includeDone: false,
  }
}

/**
 * When the List view is explicitly scoped via `onlyTaskUids` (for example from Board
 * Off-Board Matches or Tasks Not Shown), ensure Done tasks are included even if the
 * user's default `includeDone` toggle is off.
 */
export function resolveListFiltersForOnlyUids(
  filters: ListFilterState,
  onlyTaskUids: ReadonlyArray<string> | null | undefined,
): ListFilterState {
  if (onlyTaskUids && onlyTaskUids.length > 0) {
    return filters.includeDone ? filters : { ...filters, includeDone: true }
  }
  return filters
}

export function hasAgentReady(labels: ReadonlyArray<string>): boolean {
  return labels.some((label) => label.toLowerCase() === "agent-ready")
}

export function hasActiveQuickWin(labels: ReadonlyArray<string>): boolean {
  return labels.some((label) => label.toLowerCase() === QUICK_WIN_LABEL)
}

export function toggleQuickWinLabels(labels: ReadonlyArray<string>): string[] {
  if (hasActiveQuickWin(labels)) {
    return labels.filter((label) => label.toLowerCase() !== QUICK_WIN_LABEL)
  }
  return [...labels, QUICK_WIN_LABEL]
}

export function isTaskBlocked(
  record: TaskRecord,
  knownTasks: ReadonlyArray<TaskRecord>,
): boolean {
  if (record.task.blocked_by.length === 0) {
    return false
  }
  for (const blockerId of record.task.blocked_by) {
    const needle = blockerId.trim().toLowerCase()
    if (!needle) {
      continue
    }
    const match = knownTasks.find(
      (candidate) =>
        candidate.task.id.toLowerCase() === needle ||
        candidate.task.aliases.some((alias) => alias.toLowerCase() === needle),
    )
    if (match && match.status_group !== "done" && match.status_group !== "parked") {
      return true
    }
  }
  return false
}

export function toTaskPreview(
  record: TaskRecord,
  knownTasks: ReadonlyArray<TaskRecord>,
): TaskPreview {
  const excerpt = record.task.description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(" ")
    .slice(0, 200)

  return {
    id: record.task.id,
    project_uid: record.project_uid,
    project_name: record.project_name,
    title: record.task.title,
    type: record.task.type,
    status: record.task.status,
    status_group: record.status_group,
    priority: record.task.priority,
    labels: [...record.task.labels],
    is_blocked: isTaskBlocked(record, knownTasks),
    description_excerpt: excerpt,
  }
}

export function getBoardColumns(config: ProjectConfig): StatusDef[] {
  return [...config.statuses]
    .filter((status) => status.visible_on_board)
    .sort((a, b) => a.order - b.order)
}

export function getParkedStatuses(config: ProjectConfig): StatusDef[] {
  return [...config.statuses]
    .filter((status) => status.group === "parked")
    .sort((a, b) => a.order - b.order)
}

export function findStatusIdByGroup(
  config: ProjectConfig,
  group: StatusGroup,
): string | null {
  const sorted = [...config.statuses].sort((a, b) => a.order - b.order)
  return sorted.find((status) => status.group === group)?.id ?? null
}

export function formatStatusLabel(
  config: ProjectConfig | undefined,
  statusId: string,
): string {
  const match = config?.statuses.find(
    (s) => s.id.toLowerCase() === statusId.toLowerCase(),
  )
  return match?.label ?? statusId
}

export function formatTypeLabel(
  config: ProjectConfig | undefined,
  typeId: string,
): string {
  const match = config?.types.find(
    (t) => t.id.toLowerCase() === typeId.toLowerCase(),
  )
  return match?.label ?? typeId
}

export function formatLabelName(
  config: ProjectConfig | undefined,
  labelId: string,
): string {
  const match = config?.labels.find(
    (l) => l.id.toLowerCase() === labelId.toLowerCase(),
  )
  if (match) {
    return match.label
  }
  return labelId
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ")
}

/** Formats a task ID and title for clipboard copy (`ID - Title`, or `ID` when the title is blank). */
export function formatTaskIdAndTitle(id: string, title: string): string {
  const trimmedTitle = title.trim()
  return trimmedTitle ? `${id} - ${trimmedTitle}` : id
}

export function comparePriorityOrderCreated(a: TaskRecord, b: TaskRecord): number {
  return (
    b.task.priority - a.task.priority ||
    a.task.order - b.task.order ||
    a.task.created_at.localeCompare(b.task.created_at)
  )
}

export function parseTimestampMs(iso: string | null): number {
  if (!iso) {
    return 0
  }
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

export function filterBoardDoneTasks(
  doneTasks: ReadonlyArray<TaskRecord>,
  doneBoardDays: number,
  doneBoardLimit: number,
  nowMs: number = Date.now(),
): { visible: TaskRecord[]; hiddenCount: number } {
  const sorted = [...doneTasks].sort(
    (a, b) =>
      parseTimestampMs(b.task.closed_at ?? b.task.updated_at) -
      parseTimestampMs(a.task.closed_at ?? a.task.updated_at),
  )

  const maxAgeMs = doneBoardDays > 0 ? doneBoardDays * MS_PER_DAY : null
  const recent =
    maxAgeMs === null
      ? sorted
      : sorted.filter((rec) => {
          const closedMs = parseTimestampMs(rec.task.closed_at ?? rec.task.updated_at)
          return closedMs > 0 && nowMs - closedMs <= maxAgeMs
        })

  const visible = doneBoardLimit > 0 ? recent.slice(0, doneBoardLimit) : recent
  return {
    visible,
    hiddenCount: Math.max(0, doneTasks.length - visible.length),
  }
}

export function selectArchiveTasks(tasks: ReadonlyArray<TaskRecord>): TaskRecord[] {
  return tasks
    .filter((rec) => rec.status_group === "done")
    .sort(
      (a, b) =>
        parseTimestampMs(b.task.closed_at ?? b.task.updated_at) -
        parseTimestampMs(a.task.closed_at ?? a.task.updated_at),
    )
}

export interface ProjectTabCounts {
  concerns: number
  parked: number
  archive: number
}

/** Project-wide tab badge counts matching Concerns (open), Parked, and Archive tabs. */
export function computeProjectTabCounts(tasks: ReadonlyArray<TaskRecord>): ProjectTabCounts {
  return {
    concerns: tasks.filter((rec) => isConcern(rec) && rec.status_group !== "done").length,
    parked: tasks.filter((rec) => rec.status_group === "parked").length,
    archive: selectArchiveTasks(tasks).length,
  }
}

export function groupCommandCenterTasks(
  tasks: ReadonlyArray<TaskRecord>,
): CommandCenterBuckets {
  const review: TaskRecord[] = []
  const active: TaskRecord[] = []
  const triage: TaskRecord[] = []

  for (const rec of tasks) {
    if (rec.status_group === "review") {
      review.push(rec)
    } else if (rec.status_group === "active") {
      active.push(rec)
    } else if (rec.status_group === "triage") {
      triage.push(rec)
    }
  }

  review.sort(comparePriorityOrderCreated)
  active.sort(comparePriorityOrderCreated)
  triage.sort(comparePriorityOrderCreated)

  return { review, active, triage }
}

export function matchesTaskTextQuery(record: TaskRecord, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) {
    return true
  }
  return (
    record.task.id.toLowerCase().includes(q) ||
    record.task.aliases.some((alias) => alias.toLowerCase().includes(q)) ||
    record.task.title.toLowerCase().includes(q) ||
    record.task.description.toLowerCase().includes(q) ||
    record.task.labels.some((label) => label.toLowerCase().includes(q))
  )
}

export function compareTaskIds(aId: string, bId: string): number {
  const matchA = /^([A-Za-z0-9]+)-(\d+)$/.exec(aId)
  const matchB = /^([A-Za-z0-9]+)-(\d+)$/.exec(bId)
  if (matchA && matchB && matchA[1].toLowerCase() === matchB[1].toLowerCase()) {
    return Number(matchA[2]) - Number(matchB[2])
  }
  return aId.localeCompare(bId)
}

export function filterAndSortListTasks(
  tasks: ReadonlyArray<TaskRecord>,
  filters: ListFilterState,
  sort: ListSortState,
): TaskRecord[] {
  const filtered = tasks.filter((rec) => {
    if (!filters.includeDone && rec.status_group === "done") {
      return false
    }
    if (filters.status && rec.task.status.toLowerCase() !== filters.status.toLowerCase()) {
      return false
    }
    if (filters.type && rec.task.type.toLowerCase() !== filters.type.toLowerCase()) {
      return false
    }
    if (
      filters.label &&
      !rec.task.labels.some((label) => label.toLowerCase() === filters.label?.toLowerCase())
    ) {
      return false
    }
    if (filters.quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
      return false
    }
    if (filters.minPriority !== null && rec.task.priority < filters.minPriority) {
      return false
    }
    if (!matchesEffortFilter(rec.task.effort, filters.effort)) {
      return false
    }
    return matchesTaskTextQuery(rec, filters.search)
  })

  const factor = sort.direction === "asc" ? 1 : -1
  return [...filtered].sort((a, b) => {
    let cmp = 0
    if (sort.field === "effort") {
      // Unestimated tasks sort last in both directions.
      const rankA = effortRank(a.task.effort)
      const rankB = effortRank(b.task.effort)
      if (rankA === null || rankB === null) {
        if (rankA !== rankB) {
          return rankA === null ? 1 : -1
        }
      } else {
        cmp = rankA - rankB
      }
    }
    switch (sort.field) {
      case "priority":
        cmp = a.task.priority - b.task.priority
        break
      case "id":
        cmp = compareTaskIds(a.task.id, b.task.id)
        break
      case "title":
        cmp = a.task.title.localeCompare(b.task.title)
        break
      case "status":
        cmp = a.task.status.localeCompare(b.task.status)
        break
      case "type":
        cmp = a.task.type.localeCompare(b.task.type)
        break
      case "updated":
        cmp =
          parseTimestampMs(a.task.updated_at) - parseTimestampMs(b.task.updated_at)
        break
    }
    if (cmp !== 0) {
      return cmp * factor
    }
    return compareTaskIds(a.task.id, b.task.id)
  })
}

export function formatShortDate(iso: string | null): string {
  if (!iso) {
    return "—"
  }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso.slice(0, 10)
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(ms)
}

export const AGENT_SKILL_COMMANDS: readonly BundledSkillId[] = [
  "koma-grill",
  "koma-work",
  "koma-cycle",
]

export function canCopySkillTaskCommand(record: TaskRecord, skill: BundledSkillId): boolean {
  if (record.status_group === "done" || isConcern(record)) {
    return false
  }
  if (skill === "koma-work") {
    return hasAgentReady(record.task.labels)
  }
  return true
}

export function formatSkillTaskCommand(
  skill: BundledSkillId,
  taskId: string,
  title: string,
): string {
  return `/${skill} ${formatTaskIdAndTitle(taskId, title)}`
}

export function formatSkillProjectCommand(skill: BundledSkillId, prefix: string): string {
  return `/${skill} ${prefix.trim()}`
}

export function formatSkillSubprojectCommand(
  skill: BundledSkillId,
  prefix: string,
  subprojectName: string,
): string {
  return `/${skill} ${prefix.trim()} ${subprojectName.trim()}`
}

export function canCopyGrillTaskCommand(record: TaskRecord): boolean {
  return canCopySkillTaskCommand(record, "koma-grill")
}

export function formatGrillTaskCommand(taskId: string, title: string): string {
  return formatSkillTaskCommand("koma-grill", taskId, title)
}

export function formatGrillProjectCommand(prefix: string): string {
  return formatSkillProjectCommand("koma-grill", prefix)
}

export function formatGrillSubprojectCommand(prefix: string, subprojectName: string): string {
  return formatSkillSubprojectCommand("koma-grill", prefix, subprojectName)
}

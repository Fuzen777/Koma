import type { CommandCenterSection } from "./bindings/CommandCenterSection"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SortKey } from "./bindings/SortKey"
import type { SortPrefs } from "./bindings/SortPrefs"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import { isConcern } from "./concerns"
import { strings } from "./strings"
import { isOngoing } from "./ongoing"
import { lastActivityMs, sortTasks } from "./taskSort"
import { QUICK_WIN_LABEL, isTaskBlocked, parseTimestampMs } from "./taskUtils"

const MS_PER_DAY = 86_400_000

export const DEFAULT_SECTION_LIMIT = 10
export const DEFAULT_STALE_DAYS = 30
export const DEFAULT_RECENT_DONE_DAYS = 7

export const DEFAULT_SECTION_SORT: SortPrefs = {
  key: "priority",
  descending: true,
  ready_first: false,
  custom_rules: [],
}

export const OPEN_STATUS_GROUPS: ReadonlyArray<StatusGroup> = [
  "triage",
  "pending",
  "active",
  "review",
]

export const ALL_STATUS_GROUPS: ReadonlyArray<StatusGroup> = [
  "triage",
  "pending",
  "active",
  "review",
  "done",
  "parked",
]

export const COMMAND_CENTER_SORT_KEYS: ReadonlyArray<SortKey> = [
  "priority",
  "activity",
  "created",
  "effort",
  "id",
  "title",
  "manual",
]

export type CommandCenterPresetId =
  | "needs-review"
  | "active"
  | "needs-triage"
  | "ready-to-start"
  | "quick-wins"
  | "recently-done"
  | "stale"
  | "needs-testing"

export interface CommandCenterPreset {
  presetId: CommandCenterPresetId
  title: string
  description: string
  build: (id: string) => CommandCenterSection
}

export const COMMAND_CENTER_PRESETS: ReadonlyArray<CommandCenterPreset> = [
  {
    presetId: "needs-review",
    title: strings.commandCenter.presets.needsReview.title,
    description: strings.commandCenter.presets.needsReview.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.needsReview.title,
      kind: "tasks",
      status_groups: ["review"],
      sort: { ...DEFAULT_SECTION_SORT },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "active",
    title: strings.commandCenter.presets.active.title,
    description: strings.commandCenter.presets.active.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.active.title,
      kind: "tasks",
      status_groups: ["active"],
      sort: { ...DEFAULT_SECTION_SORT },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "needs-triage",
    title: strings.commandCenter.presets.needsTriage.title,
    description: strings.commandCenter.presets.needsTriage.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.needsTriage.title,
      kind: "tasks",
      status_groups: ["triage"],
      sort: { ...DEFAULT_SECTION_SORT },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "ready-to-start",
    title: strings.commandCenter.presets.readyToStart.title,
    description: strings.commandCenter.presets.readyToStart.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.readyToStart.title,
      kind: "tasks",
      status_groups: ["pending"],
      unblocked_only: true,
      sort: { ...DEFAULT_SECTION_SORT },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "quick-wins",
    title: strings.commandCenter.presets.quickWins.title,
    description: strings.commandCenter.presets.quickWins.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.quickWins.title,
      kind: "tasks",
      status_groups: [...OPEN_STATUS_GROUPS],
      label: QUICK_WIN_LABEL,
      sort: { ...DEFAULT_SECTION_SORT },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "recently-done",
    title: strings.commandCenter.presets.recentlyDone.title,
    description: strings.commandCenter.presets.recentlyDone.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.recentlyDone.title,
      kind: "tasks",
      status_groups: ["done"],
      recent_done_days: DEFAULT_RECENT_DONE_DAYS,
      sort: { key: "activity", descending: true, ready_first: false, custom_rules: [] },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "stale",
    title: strings.commandCenter.presets.stale.title,
    description: strings.commandCenter.presets.stale.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.stale.title,
      kind: "tasks",
      status_groups: [...OPEN_STATUS_GROUPS],
      stale_days: DEFAULT_STALE_DAYS,
      sort: { key: "activity", descending: false, ready_first: false, custom_rules: [] },
      limit: DEFAULT_SECTION_LIMIT,
    }),
  },
  {
    presetId: "needs-testing",
    title: strings.commandCenter.presets.needsTesting.title,
    description: strings.commandCenter.presets.needsTesting.description,
    build: (id) => ({
      id,
      title: strings.commandCenter.presets.needsTesting.title,
      kind: "needs_testing",
    }),
  },
]

const DEFAULT_PRESET_ORDER: ReadonlyArray<CommandCenterPresetId> = [
  "needs-review",
  "active",
  "needs-triage",
  "needs-testing",
]

function uniqueSectionId(base: string, existingIds: Iterable<string>): string {
  const taken = new Set(Array.from(existingIds, (id) => id.toLowerCase()))
  if (!taken.has(base.toLowerCase())) {
    return base
  }
  let suffix = 2
  while (taken.has(`${base}-${suffix}`.toLowerCase())) {
    suffix += 1
  }
  return `${base}-${suffix}`
}

export function defaultCommandCenterSections(): CommandCenterSection[] {
  return DEFAULT_PRESET_ORDER.map((presetId) => {
    const preset = COMMAND_CENTER_PRESETS.find((candidate) => candidate.presetId === presetId)!
    return preset.build(presetId)
  })
}

export function resolveCommandCenterSections(
  saved: ReadonlyArray<CommandCenterSection> | undefined,
): CommandCenterSection[] {
  if (saved === undefined) {
    return defaultCommandCenterSections()
  }
  return saved.map((section) => ({
    ...section,
    kind: section.kind ?? "tasks",
    status_groups: section.status_groups ? [...section.status_groups] : undefined,
    sort: section.sort
      ? { ...section.sort, custom_rules: [...section.sort.custom_rules] }
      : undefined,
  }))
}

export function createSectionFromPreset(
  presetId: CommandCenterPresetId,
  existingIds: Iterable<string>,
): CommandCenterSection {
  const preset = COMMAND_CENTER_PRESETS.find((candidate) => candidate.presetId === presetId)!
  return preset.build(uniqueSectionId(presetId, existingIds))
}

export function createCustomSection(existingIds: Iterable<string>): CommandCenterSection {
  return {
    id: uniqueSectionId("custom", existingIds),
    title: strings.commandCenter.customSectionDefaultTitle,
    kind: "tasks",
    status_groups: [...OPEN_STATUS_GROUPS],
    sort: { ...DEFAULT_SECTION_SORT },
    limit: DEFAULT_SECTION_LIMIT,
  }
}

export function reorderSections(
  sections: ReadonlyArray<CommandCenterSection>,
  activeId: string,
  overId: string,
): CommandCenterSection[] {
  const from = sections.findIndex((section) => section.id === activeId)
  const to = sections.findIndex((section) => section.id === overId)
  if (from === -1 || to === -1 || from === to) {
    return [...sections]
  }
  const next = [...sections]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function sanitizeSelectedProjects(
  saved: ReadonlyArray<string> | undefined,
  visibleProjects: ReadonlyArray<ProjectSummary>,
): string[] {
  if (!saved || saved.length === 0) {
    return []
  }
  const valid = new Set(visibleProjects.map((proj) => proj.uid))
  return saved.filter((uid) => valid.has(uid))
}

export function toggleSelectedProject(
  selected: ReadonlyArray<string>,
  projectUid: string,
): string[] {
  return selected.includes(projectUid)
    ? selected.filter((uid) => uid !== projectUid)
    : [...selected, projectUid]
}

export interface CommandCenterSummaryCounts {
  triage: number
  pending: number
  active: number
  review: number
  doneThisWeek: number
}

export function computeCommandCenterSummary(
  visibleTasks: ReadonlyArray<TaskRecord>,
  selectedProjectUids: ReadonlyArray<string>,
  nowMs: number = Date.now(),
): CommandCenterSummaryCounts {
  const projectSet = selectedProjectUids.length > 0 ? new Set(selectedProjectUids) : null
  const weekCutoffMs = DEFAULT_RECENT_DONE_DAYS * MS_PER_DAY
  const counts: CommandCenterSummaryCounts = {
    triage: 0,
    pending: 0,
    active: 0,
    review: 0,
    doneThisWeek: 0,
  }

  for (const rec of visibleTasks) {
    if (projectSet && !projectSet.has(rec.project_uid)) {
      continue
    }
    // An ongoing task is never finished, so only closing it counts.
    if (rec.status_group !== "done" && isOngoing(rec.task.labels)) {
      continue
    }
    switch (rec.status_group) {
      case "triage":
        counts.triage += 1
        break
      case "pending":
        counts.pending += 1
        break
      case "active":
        counts.active += 1
        break
      case "review":
        counts.review += 1
        break
      case "done": {
        const closedMs = parseTimestampMs(rec.task.closed_at ?? rec.task.updated_at)
        if (closedMs > 0 && nowMs - closedMs <= weekCutoffMs) {
          counts.doneThisWeek += 1
        }
        break
      }
      case "parked":
        break
    }
  }
  return counts
}

export function selectSectionTasks(
  section: CommandCenterSection,
  baseTasks: ReadonlyArray<TaskRecord>,
  allTasks: ReadonlyArray<TaskRecord>,
  nowMs: number = Date.now(),
): TaskRecord[] {
  if (section.kind === "needs_testing") {
    return []
  }
  const allowedGroups = new Set(
    section.status_groups && section.status_groups.length > 0
      ? section.status_groups
      : OPEN_STATUS_GROUPS,
  )
  const typeFilter = section.task_type?.trim().toLowerCase() ?? null
  const labelFilter = section.label?.trim().toLowerCase() ?? null
  const projectFilter = section.project_uid?.trim() ?? null
  const minPriority = section.min_priority ?? null
  const staleDays = section.stale_days ?? null
  const recentDoneDays = section.recent_done_days ?? null

  const matched = baseTasks.filter((rec) => {
    if (!allowedGroups.has(rec.status_group)) {
      return false
    }
    if (typeFilter) {
      if (rec.task.type.toLowerCase() !== typeFilter) {
        return false
      }
    } else if (isConcern(rec)) {
      return false
    }
    if (labelFilter && !rec.task.labels.some((label) => label.toLowerCase() === labelFilter)) {
      return false
    }
    if (projectFilter && rec.project_uid !== projectFilter) {
      return false
    }
    if (minPriority !== null && rec.task.priority < minPriority) {
      return false
    }
    if (section.unblocked_only && (isTaskBlocked(rec, allTasks) || isConcern(rec))) {
      return false
    }
    if (staleDays !== null && staleDays > 0) {
      // Ongoing tasks are meant to wait between passes, unless the section asks for them.
      if (isOngoing(rec.task.labels) && !labelFilter) {
        return false
      }
      const activityMs = lastActivityMs(rec)
      if (activityMs <= 0 || nowMs - activityMs < staleDays * MS_PER_DAY) {
        return false
      }
    }
    if (recentDoneDays !== null && recentDoneDays > 0) {
      const closedMs = parseTimestampMs(rec.task.closed_at ?? rec.task.updated_at)
      if (closedMs <= 0 || nowMs - closedMs > recentDoneDays * MS_PER_DAY) {
        return false
      }
    }
    return true
  })

  return sortTasks(matched, section.sort ?? DEFAULT_SECTION_SORT, allTasks)
}

export function collectDistinctTaxonomyOptions(projects: ReadonlyArray<ProjectSummary>): {
  types: Array<{ id: string; label: string }>
  labels: Array<{ id: string; label: string }>
} {
  const typeMap = new Map<string, { id: string; label: string }>()
  const labelMap = new Map<string, { id: string; label: string }>()

  for (const project of projects) {
    for (const t of project.config.types) {
      const key = t.id.toLowerCase()
      if (!typeMap.has(key)) {
        typeMap.set(key, { id: t.id, label: t.label })
      }
    }
    for (const l of project.config.labels) {
      const key = l.id.toLowerCase()
      if (!labelMap.has(key)) {
        labelMap.set(key, { id: l.id, label: l.label })
      }
    }
  }

  return {
    types: Array.from(typeMap.values()),
    labels: Array.from(labelMap.values()),
  }
}

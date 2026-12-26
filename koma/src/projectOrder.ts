import type { ProjectSort } from "./bindings/ProjectSort"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SidebarActivityScope } from "./bindings/SidebarActivityScope"
import type { SubprojectDef } from "./bindings/SubprojectDef"
import { activeSubprojects, projectSubprojects } from "./subprojects"

export const SIDEBAR_ACTIVITY_SCOPES: ReadonlyArray<SidebarActivityScope> = [
  "all",
  "open",
  "triage",
  "pending",
  "active",
  "review",
]

/** Task count for a project within the selected sidebar activity scope. */
export function getScopeTaskCount(project: ProjectSummary, scope: SidebarActivityScope): number {
  switch (scope) {
    case "all":
    case "open":
      return project.open_count
    case "triage":
      return project.triage_count
    case "pending":
      return project.pending_count
    case "active":
      return project.active_count
    case "review":
      return project.review_count
  }
}

/** Most recent `updated_at` timestamp for a project within the selected activity scope. */
export function getScopeLastActivity(
  project: ProjectSummary,
  scope: SidebarActivityScope,
): string | null {
  switch (scope) {
    case "all":
      return project.last_activity
    case "open":
      return project.open_last_activity
    case "triage":
      return project.triage_last_activity
    case "pending":
      return project.pending_last_activity
    case "active":
      return project.active_last_activity
    case "review":
      return project.review_last_activity
  }
}

/** True when sidebar sorting or status-group filtering differs from its default view. */
export function isSidebarSortFilterActive(
  sort: ProjectSort,
  scope: SidebarActivityScope,
): boolean {
  return sort !== "manual" || scope !== "all"
}

/** Drag-to-reorder only applies in Manual order with no active status-group filter. */
export function canDragReorderSidebarProjects(
  sort: ProjectSort,
  scope: SidebarActivityScope,
): boolean {
  return sort === "manual" && scope === "all"
}

/** True when a single project can be dragged under the current sort/filter settings. */
export function canDragReorderProject(
  projectUid: string,
  options: {
    sort: ProjectSort
    scope?: SidebarActivityScope
    pinned: ReadonlyArray<string>
    excludePinned: boolean
  },
): boolean {
  if ((options.scope ?? "all") !== "all") {
    return false
  }
  if (options.sort === "manual") {
    return true
  }
  return options.excludePinned && options.pinned.includes(projectUid)
}

/** True when dropping `activeUid` onto `overUid` is permitted under the current sort/filter settings. */
export function canMoveProjectPair(
  activeUid: string,
  overUid: string,
  options: {
    sort: ProjectSort
    scope?: SidebarActivityScope
    pinned: ReadonlyArray<string>
    excludePinned: boolean
  },
): boolean {
  if ((options.scope ?? "all") !== "all") {
    return false
  }
  if (options.sort === "manual") {
    return true
  }
  return (
    options.excludePinned &&
    options.pinned.includes(activeUid) &&
    options.pinned.includes(overUid)
  )
}

/**
 * Applies a saved order of IDs. Items missing from it (newly added) keep their incoming order
 * after the ordered ones; stale IDs in the saved order are ignored.
 */
function orderByIds<Item>(
  items: ReadonlyArray<Item>,
  idOf: (item: Item) => string,
  savedOrder: ReadonlyArray<string> | undefined,
): Item[] {
  const rank = new Map((savedOrder ?? []).map((id, index) => [id, index]))
  return items
    .map((item, incomingIndex) => ({ item, incomingIndex }))
    .sort((a, b) => {
      const rankA = rank.get(idOf(a.item)) ?? Number.MAX_SAFE_INTEGER
      const rankB = rank.get(idOf(b.item)) ?? Number.MAX_SAFE_INTEGER
      return rankA - rankB || a.incomingIndex - b.incomingIndex
    })
    .map((entry) => entry.item)
}

/** Applies the user's saved project order. */
export function orderProjects(
  projects: ReadonlyArray<ProjectSummary>,
  savedOrder: ReadonlyArray<string> | undefined,
): ProjectSummary[] {
  return orderByIds(projects, (project) => project.uid, savedOrder)
}

/** Sorts items already in manual order, which breaks ties; items without activity go last. */
function sortByProjectSort<Item extends { name: string }>(
  items: ReadonlyArray<Item>,
  sort: ProjectSort,
  activityOf: (item: Item) => string | null,
): Item[] {
  switch (sort) {
    case "manual":
      return [...items]
    case "alphabetical":
      return [...items].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      )
    case "last_activity":
      return [...items].sort((a, b) =>
        (activityOf(b) ?? "").localeCompare(activityOf(a) ?? ""),
      )
  }
}

/**
 * Orders (and optionally filters) projects for the sidebar or Projects page, keeping pinned
 * projects first inside their own sorted section.
 */
export function arrangeProjects(
  projects: ReadonlyArray<ProjectSummary>,
  options: {
    savedOrder: ReadonlyArray<string> | undefined
    sort: ProjectSort | undefined
    pinned: ReadonlyArray<string> | undefined
    scope?: SidebarActivityScope
    hideEmpty?: boolean
    excludePinned?: boolean
  },
): ProjectSummary[] {
  const sort: ProjectSort = options.sort ?? "manual"
  const scope: SidebarActivityScope = options.scope ?? "all"
  const hideEmpty = options.hideEmpty ?? false
  const excludePinned = options.excludePinned ?? false
  const manual = orderProjects(projects, options.savedOrder)
  const sortItems = (items: ProjectSummary[]) =>
    sortByProjectSort(items, sort, (project) => getScopeLastActivity(project, scope))

  const sortBucket = (bucket: ProjectSummary[], keepManualOrder: boolean): ProjectSummary[] => {
    if (scope === "all") {
      return keepManualOrder ? [...bucket] : sortItems(bucket)
    }
    const matching = bucket.filter((project) => getScopeTaskCount(project, scope) > 0)
    const empty = bucket.filter((project) => getScopeTaskCount(project, scope) === 0)
    const sortedMatching = keepManualOrder ? [...matching] : sortItems(matching)
    if (hideEmpty) {
      return sortedMatching
    }
    return [
      ...sortedMatching,
      // Without matching tasks there is no activity to sort by, so those keep the manual order.
      ...(keepManualOrder ? empty : sortByProjectSort(empty, sort, () => null)),
    ]
  }

  const pinned = new Set(options.pinned ?? [])
  const pinnedProjects = manual.filter((project) => pinned.has(project.uid))
  const unpinnedProjects = manual.filter((project) => !pinned.has(project.uid))
  return [...sortBucket(pinnedProjects, excludePinned), ...sortBucket(unpinnedProjects, false)]
}

/**
 * Orders a project's active subprojects for the sidebar by the project sort, pinned ones first.
 * The status-group filter doesn't apply to them.
 */
export function arrangeSubprojects(
  project: ProjectSummary,
  options: {
    savedOrder: ReadonlyArray<string> | undefined
    sort: ProjectSort
    pinned: ReadonlyArray<string>
    excludePinned: boolean
  },
): SubprojectDef[] {
  const manual = orderByIds(activeSubprojects(project.config), (sub) => sub.id, options.savedOrder)
  const activity = new Map(
    project.subproject_counts.map((counts) => [
      counts.subproject.toLowerCase(),
      counts.last_activity,
    ]),
  )
  const sortItems = (subprojects: SubprojectDef[]) =>
    sortByProjectSort(
      subprojects,
      options.sort,
      (sub) => activity.get(sub.id.toLowerCase()) ?? null,
    )
  const pinned = manual.filter((sub) => options.pinned.includes(sub.id))
  const unpinned = manual.filter((sub) => !options.pinned.includes(sub.id))
  return [...(options.excludePinned ? pinned : sortItems(pinned)), ...sortItems(unpinned)]
}

/** The full saved order after dropping one subproject on another; null when nothing moves. */
export function moveSubproject(
  project: ProjectSummary,
  savedOrder: ReadonlyArray<string> | undefined,
  activeId: string,
  overId: string,
): string[] | null {
  const manualIds = orderByIds(
    projectSubprojects(project.config),
    (sub) => sub.id,
    savedOrder,
  ).map((sub) => sub.id)
  return moveProjectUid(manualIds, activeId, overId)
}

/** Pins or unpins a subproject, leaving out projects with none pinned. */
export function togglePinnedSubproject(
  pinnedByProject: Readonly<Record<string, string[] | undefined>>,
  projectUid: string,
  subprojectId: string,
): Record<string, string[]> {
  const pinned = pinnedByProject[projectUid] ?? []
  const nextPinned = pinned.includes(subprojectId)
    ? pinned.filter((id) => id !== subprojectId)
    : [...pinned, subprojectId]
  const next: Record<string, string[]> = {}
  for (const [uid, ids] of Object.entries({ ...pinnedByProject, [projectUid]: nextPinned })) {
    if (ids && ids.length > 0) {
      next[uid] = ids
    }
  }
  return next
}

/** Moves `activeUid` to the position of `overUid` and returns the full new UID order. */
export function moveProjectUid(
  orderedUids: ReadonlyArray<string>,
  activeUid: string,
  overUid: string,
): string[] | null {
  const from = orderedUids.indexOf(activeUid)
  const to = orderedUids.indexOf(overUid)
  if (from === -1 || to === -1 || from === to) {
    return null
  }
  const next = [...orderedUids]
  next.splice(from, 1)
  next.splice(to, 0, activeUid)
  return next
}

import type { ProjectSort } from "./bindings/ProjectSort"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SidebarActivityScope } from "./bindings/SidebarActivityScope"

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
 * Applies the user's saved project order. Projects missing from it (newly added) keep their
 * incoming order after the ordered ones; stale IDs in the saved order are ignored.
 */
export function orderProjects(
  projects: ReadonlyArray<ProjectSummary>,
  savedOrder: ReadonlyArray<string> | undefined,
): ProjectSummary[] {
  if (!savedOrder || savedOrder.length === 0) {
    return [...projects]
  }
  const rank = new Map(savedOrder.map((uid, index) => [uid, index]))
  return projects
    .map((project, incomingIndex) => ({ project, incomingIndex }))
    .sort((a, b) => {
      const rankA = rank.get(a.project.uid) ?? Number.POSITIVE_INFINITY
      const rankB = rank.get(b.project.uid) ?? Number.POSITIVE_INFINITY
      return rankA - rankB || a.incomingIndex - b.incomingIndex
    })
    .map((entry) => entry.project)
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
  const manualRank = new Map(manual.map((project, index) => [project.uid, index]))

  const compareFallback = (a: ProjectSummary, b: ProjectSummary): number => {
    const rankA = manualRank.get(a.uid) ?? 0
    const rankB = manualRank.get(b.uid) ?? 0
    if (sort === "alphabetical") {
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || rankA - rankB
    }
    return rankA - rankB
  }

  const compareItems = (a: ProjectSummary, b: ProjectSummary): number => {
    const rankA = manualRank.get(a.uid) ?? 0
    const rankB = manualRank.get(b.uid) ?? 0
    if (sort === "alphabetical") {
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || rankA - rankB
    }
    if (sort === "last_activity") {
      const tsA = getScopeLastActivity(a, scope) ?? ""
      const tsB = getScopeLastActivity(b, scope) ?? ""
      if (tsA !== tsB) {
        if (!tsA) return 1
        if (!tsB) return -1
        return tsB.localeCompare(tsA)
      }
      return rankA - rankB
    }
    return rankA - rankB
  }

  const sortBucket = (bucket: ProjectSummary[], keepManualOrder: boolean): ProjectSummary[] => {
    if (scope === "all") {
      return keepManualOrder ? [...bucket] : [...bucket].sort(compareItems)
    }
    const matching = bucket.filter((project) => getScopeTaskCount(project, scope) > 0)
    const empty = bucket.filter((project) => getScopeTaskCount(project, scope) === 0)
    const sortedMatching = keepManualOrder ? [...matching] : [...matching].sort(compareItems)
    if (hideEmpty) {
      return sortedMatching
    }
    return [
      ...sortedMatching,
      ...(keepManualOrder ? [...empty] : [...empty].sort(compareFallback)),
    ]
  }

  const pinned = new Set(options.pinned ?? [])
  const pinnedProjects = manual.filter((project) => pinned.has(project.uid))
  const unpinnedProjects = manual.filter((project) => !pinned.has(project.uid))
  return [...sortBucket(pinnedProjects, excludePinned), ...sortBucket(unpinnedProjects, false)]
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

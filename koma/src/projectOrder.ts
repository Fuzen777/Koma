import type { ProjectSort } from "./bindings/ProjectSort"
import type { ProjectSummary } from "./bindings/ProjectSummary"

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
 * The order the sidebar and the Projects page show: the saved manual order, or most recent
 * activity first (projects without tasks last), with pinned projects always on top.
 */
export function arrangeProjects(
  projects: ReadonlyArray<ProjectSummary>,
  options: {
    savedOrder: ReadonlyArray<string> | undefined
    sort: ProjectSort | undefined
    pinned: ReadonlyArray<string> | undefined
  },
): ProjectSummary[] {
  const manual = orderProjects(projects, options.savedOrder)
  const sorted =
    options.sort === "last_activity"
      ? manual
          .map((project, index) => ({ project, index }))
          .sort(
            (a, b) =>
              (b.project.last_activity ?? "").localeCompare(a.project.last_activity ?? "") ||
              a.index - b.index,
          )
          .map((entry) => entry.project)
      : manual
  const pinned = new Set(options.pinned ?? [])
  return [
    ...sorted.filter((project) => pinned.has(project.uid)),
    ...sorted.filter((project) => !pinned.has(project.uid)),
  ]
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

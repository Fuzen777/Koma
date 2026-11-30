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

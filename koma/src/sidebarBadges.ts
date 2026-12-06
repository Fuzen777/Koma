import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { StatusGroup } from "./bindings/StatusGroup"
import { getProjectGroupCounts, type ProjectGroupCounts } from "./projectStats"

/** Groups that can get a sidebar badge, in the order the badges appear. */
export const SIDEBAR_BADGE_GROUPS = ["triage", "pending", "active", "review"] as const

export type SidebarBadgeGroup = (typeof SIDEBAR_BADGE_GROUPS)[number]

export type SidebarBadge = { group: SidebarBadgeGroup; count: number }

/** Badges for the chosen groups, in a fixed order, leaving out zero counts. */
export function badgesFromCounts(
  counts: ProjectGroupCounts,
  chosenGroups: ReadonlyArray<StatusGroup>,
): SidebarBadge[] {
  return SIDEBAR_BADGE_GROUPS.filter((group) => chosenGroups.includes(group))
    .map((group) => ({ group, count: counts[group] }))
    .filter((badge) => badge.count > 0)
}

/** The project's badges for the chosen groups. */
export function getSidebarBadges(
  project: ProjectSummary,
  chosenGroups: ReadonlyArray<StatusGroup>,
): SidebarBadge[] {
  return badgesFromCounts(getProjectGroupCounts(project), chosenGroups)
}

/** One subproject's badges for the chosen groups; none when it has no counts. */
export function getSubprojectBadges(
  project: ProjectSummary,
  subprojectId: string,
  chosenGroups: ReadonlyArray<StatusGroup>,
): SidebarBadge[] {
  const counts = project.subproject_counts.find(
    (entry) => entry.subproject.toLowerCase() === subprojectId.toLowerCase(),
  )
  return counts ? badgesFromCounts(counts, chosenGroups) : []
}

import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { StatusGroup } from "./bindings/StatusGroup"
import { getProjectGroupCounts } from "./projectStats"

/** Groups that can get a sidebar badge, in the order the badges appear. */
export const SIDEBAR_BADGE_GROUPS = ["triage", "pending", "active", "review"] as const

export type SidebarBadgeGroup = (typeof SIDEBAR_BADGE_GROUPS)[number]

/** The project's badges for the chosen groups, in a fixed order, leaving out zero counts. */
export function getSidebarBadges(
  project: ProjectSummary,
  chosenGroups: ReadonlyArray<StatusGroup>,
): Array<{ group: SidebarBadgeGroup; count: number }> {
  const counts = getProjectGroupCounts(project)
  return SIDEBAR_BADGE_GROUPS.filter((group) => chosenGroups.includes(group))
    .map((group) => ({ group, count: counts[group] }))
    .filter((badge) => badge.count > 0)
}

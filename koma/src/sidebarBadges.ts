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

export type AgentReadyBadgeState =
  | { kind: "all-ready"; ready: number }
  | { kind: "partial"; ready: number; unready: number }
  | { kind: "all-unready"; ready: 0; unready: number }

/** Resolves the 4-state Agent Ready split pill; returns null when both counts are zero. */
export function resolveAgentReadyBadgeState(
  ready: number,
  unready: number,
): AgentReadyBadgeState | null {
  const safeReady = Math.max(0, Math.floor(ready))
  const safeUnready = Math.max(0, Math.floor(unready))
  if (safeReady === 0 && safeUnready === 0) {
    return null
  }
  if (safeReady > 0 && safeUnready === 0) {
    return { kind: "all-ready", ready: safeReady }
  }
  if (safeReady > 0 && safeUnready > 0) {
    return { kind: "partial", ready: safeReady, unready: safeUnready }
  }
  return { kind: "all-unready", ready: 0, unready: safeUnready }
}

/** One subproject's actionable Agent Ready and unready counts. */
export function getSubprojectAgentReadyCounts(
  project: ProjectSummary,
  subprojectId: string,
): { ready: number; unready: number } {
  const counts = project.subproject_counts.find(
    (entry) => entry.subproject.toLowerCase() === subprojectId.toLowerCase(),
  )
  return counts
    ? { ready: counts.agent_ready, unready: counts.agent_unready }
    : { ready: 0, unready: 0 }
}

import type { ProjectSummary } from "./bindings/ProjectSummary"

export interface ProjectGroupCounts {
  triage: number
  pending: number
  active: number
  review: number
}

/** Open-task counts per status group, derived from the summary the backend already computes. */
export function getProjectGroupCounts(project: ProjectSummary): ProjectGroupCounts {
  const pending =
    project.pending_count ??
    Math.max(
      0,
      project.open_count - project.triage_count - project.active_count - project.review_count,
    )
  return {
    triage: project.triage_count,
    pending,
    active: project.active_count,
    review: project.review_count,
  }
}

export type ProjectGroupKey = keyof ProjectGroupCounts

/** Pipeline order shared by the tile pills and the segmented bar. */
export const PROJECT_GROUP_KEYS: ReadonlyArray<ProjectGroupKey> = ["triage", "pending", "active", "review"]

export interface ProjectGroupEntry {
  key: ProjectGroupKey
  count: number
}

/** Only the groups that hold tasks, in pipeline order; empty groups carry no information. */
export function getNonEmptyGroups(counts: ProjectGroupCounts): ProjectGroupEntry[] {
  return PROJECT_GROUP_KEYS.filter((key) => counts[key] > 0).map((key) => ({
    key,
    count: counts[key],
  }))
}

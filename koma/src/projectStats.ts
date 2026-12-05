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
    project.open_count - project.triage_count - project.active_count - project.review_count
  return {
    triage: project.triage_count,
    pending: Math.max(0, pending),
    active: project.active_count,
    review: project.review_count,
  }
}

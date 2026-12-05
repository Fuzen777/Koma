import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"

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

/** Latest task change per project (ISO timestamp), for the "last activity" line on project tiles. */
export function getLastActivityByProject(
  tasks: ReadonlyArray<TaskRecord>,
): Map<string, string> {
  const latest = new Map<string, string>()
  for (const record of tasks) {
    const candidate = record.task.updated_at
    const current = latest.get(record.project_uid)
    if (!current || Date.parse(candidate) > Date.parse(current)) {
      latest.set(record.project_uid, candidate)
    }
  }
  return latest
}

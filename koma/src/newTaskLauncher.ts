import { createContext, useContext } from "react"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { TaskRecord } from "./bindings/TaskRecord"
import { findActiveSubproject } from "./subprojects"

/** Ways to open New Task from deep in the views without threading callbacks through each one. */
export interface NewTaskLauncher {
  /** Opens New Task in the task's project, with it as Parent Task and the Follow-Up template. */
  openFollowUp: (record: TaskRecord) => void
  /** Opens New Task in the task's project, pre-linked in Related with the project default template. */
  openRelated: (record: TaskRecord) => void
  /** Opens New Task for what a check run found, reporting whether the follow-up was created. */
  openCheckFollowUp: (request: CheckFollowUpRequest) => void
}

export interface CheckFollowUpRequest {
  projectUid: string
  /** Tasks the check is about: one becomes the parent, several are related. */
  taskIds: ReadonlyArray<string>
  /** Text the description starts with. */
  intro: string
  onCreated: () => void
  /** New Task was closed without creating anything. */
  onCancelled: () => void
}

export const NewTaskLauncherContext = createContext<NewTaskLauncher | null>(null)

export function useNewTaskLauncher(): NewTaskLauncher | null {
  return useContext(NewTaskLauncherContext)
}

/** Follow-up template for a project: the project's own, then the global one, else the regular default. */
export function resolveFollowUpTemplateId(
  projectFollowUpTemplate: string | null | undefined,
  globalFollowUpTemplate: string | null | undefined,
): string | null {
  return projectFollowUpTemplate || globalFollowUpTemplate || null
}

/**
 * Resolves which active subproject a task launched from a context menu should inherit:
 * prefers the clicked task's active subproject, falling back to the open route subproject
 * when viewing the same project.
 */
export function resolveInheritedSubproject(
  projectConfig: ProjectConfig | undefined,
  taskSubproject: string | null | undefined,
  routeProjectUid: string | null,
  recordProjectUid: string,
  currentRouteSubproject: string | null,
): string | null {
  return (
    findActiveSubproject(projectConfig, taskSubproject)?.id ??
    (routeProjectUid === recordProjectUid ? currentRouteSubproject : null)
  )
}

/** Trims, drops blanks, and deduplicates initial Related task IDs while preserving order. */
export function normalizeInitialRelated(
  initialRelated: ReadonlyArray<string> | null | undefined,
): string[] {
  if (!initialRelated || initialRelated.length === 0) {
    return []
  }
  const seen = new Set<string>()
  const result: string[] = []
  for (const rawId of initialRelated) {
    const trimmed = rawId.trim()
    if (!trimmed) {
      continue
    }
    const key = trimmed.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

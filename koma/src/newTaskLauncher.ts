import { createContext, useContext } from "react"
import type { TaskRecord } from "./bindings/TaskRecord"

/** Ways to open New Task from deep in the views without threading callbacks through each one. */
export interface NewTaskLauncher {
  /** Opens New Task in the done task's project, with it as Parent Task and the Follow-Up template. */
  openFollowUp: (record: TaskRecord) => void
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

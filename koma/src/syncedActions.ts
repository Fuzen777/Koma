import { createContext, useContext } from "react"
import type { TaskRecord } from "./bindings/TaskRecord"

/** What any view can open about synced tasks, provided by `App`. */
export interface SyncedActions {
  /** Opens a synced template in the Templates tab. */
  editTemplate: (templateId: string) => void
  /** Starts a synced template from a task, in the Templates tab. */
  shareTask: (record: TaskRecord) => void
}

export const SyncedActionsContext = createContext<SyncedActions | null>(null)

export function useSyncedActions(): SyncedActions | null {
  return useContext(SyncedActionsContext)
}

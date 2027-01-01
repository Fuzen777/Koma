import { createContext, useContext } from "react"

/** What any view can open about a check, provided by `App`. */
export interface CheckActions {
  /** Opens the check over the current page. */
  runCheck: (projectUid: string, checkId: string) => void
  /** Opens a check template in the Templates tab. */
  editCheckTemplate: (templateId: string) => void
}

export const CheckActionsContext = createContext<CheckActions | null>(null)

export function useCheckActions(): CheckActions | null {
  return useContext(CheckActionsContext)
}

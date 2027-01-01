import { useRef } from "react"
import { formatApiError } from "./api"
import type { SyncedTemplate } from "./bindings/SyncedTemplate"
import { useEditSyncedTemplate } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"

/** How long Undo stays after a change to shared fields. */
const UNDO_MS = 15_000
/** Within this, another change joins the Undo already shown, which still has time to be read. */
const JOIN_MS = 8_000

interface PendingUndo {
  /** The changed fields as they were before this round of edits. */
  patch: Partial<SyncedTemplate>
  toastId: string
  canJoin: boolean
}

/** Changes shared fields in every linked task, with one Undo for edits made close together. */
export function useSharedFieldEdits() {
  const editSynced = useEditSyncedTemplate()
  const { pushToast, dismissToast } = useToast()
  const undoRef = useRef<PendingUndo | null>(null)

  const undo = async (templateId: string) => {
    const pending = undoRef.current
    undoRef.current = null
    if (!pending) {
      return
    }
    try {
      await editSynced.mutateAsync({ templateId, patch: pending.patch })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.synced.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  return async (template: SyncedTemplate, patch: Partial<SyncedTemplate>, taskCount: number) => {
    const before = await editSynced.mutateAsync({ templateId: template.id, patch })
    const original = Object.fromEntries(
      (Object.keys(patch) as Array<keyof SyncedTemplate>).map((key) => [key, before[key]]),
    )
    const previous = undoRef.current
    const undoPatch = { ...original, ...previous?.patch }
    if (previous?.canJoin) {
      previous.patch = undoPatch
      return
    }
    if (previous) {
      dismissToast(previous.toastId)
    }
    const toastId = pushToast({
      tone: "success",
      title: strings.synced.changedIn(taskCount),
      message: template.name,
      recordHistory: false,
      durationMs: UNDO_MS,
      action: { label: strings.actions.undo, onClick: () => void undo(template.id) },
    })
    const pending: PendingUndo = { patch: undoPatch, toastId, canJoin: true }
    undoRef.current = pending
    window.setTimeout(() => {
      pending.canJoin = false
    }, JOIN_MS)
    // Once its Undo is gone, the next change starts over from what is saved by then.
    window.setTimeout(() => {
      if (undoRef.current === pending) {
        undoRef.current = null
      }
    }, UNDO_MS)
  }
}

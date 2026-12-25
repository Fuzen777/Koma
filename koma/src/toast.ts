import { useCallback, useMemo } from "react"
import type {
  NotificationCoalesceScope,
  NotificationInput,
  NotificationTarget,
} from "@fuzen/ui/core"
import { useToast as useFuzenToast } from "@fuzen/ui/react"

export type ToastTone = "info" | "success" | "warning" | "error"

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastInput {
  tone: ToastTone
  title: string
  message?: string
  detail?: string
  coalesceKey?: string
  coalesceScope?: NotificationCoalesceScope
  coalescedCopy?: NotificationInput["coalescedCopy"]
  target?: NotificationTarget
  recordHistory?: boolean
  durationMs?: number
  action?: ToastAction
}

/**
 * Thin adapter over `@fuzen/ui`'s single `ToastProvider` stack so existing
 * `useToast().pushToast(...)` callers stay unchanged.
 */
export function useToast() {
  const fuzen = useFuzenToast()

  const pushToast = useCallback(
    (input: ToastInput): string => {
      const id = fuzen.show({
        tone: input.tone,
        title: input.title,
        message: input.message,
        detail: input.detail,
        coalesceKey: input.coalesceKey,
        coalesceScope: input.coalesceScope,
        coalescedCopy: input.coalescedCopy,
        target: input.target,
        recordHistory: input.recordHistory,
        ttlMs: input.durationMs,
        action: input.action
          ? {
              label: input.action.label,
              onClick: input.action.onClick,
            }
          : undefined,
      })
      return String(id)
    },
    [fuzen],
  )

  const dismissToast = useCallback(
    (id: string) => {
      const numeric = Number(id)
      if (Number.isFinite(numeric)) {
        fuzen.dismiss(numeric)
      }
    },
    [fuzen],
  )

  return useMemo(
    () => ({
      pushToast,
      dismissToast,
      recordMissed: fuzen.recordMissed,
      history: fuzen.history,
      unreadCount: fuzen.unreadCount,
      markRead: fuzen.markRead,
      markAllRead: fuzen.markAllRead,
      removeHistory: fuzen.removeHistory,
      clearHistory: fuzen.clearHistory,
    }),
    [dismissToast, fuzen, pushToast],
  )
}

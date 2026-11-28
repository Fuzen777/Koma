import { createContext, useContext } from "react"

export type ToastTone = "info" | "success" | "warning" | "error"

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastInput {
  tone: ToastTone
  title: string
  message?: string
  durationMs?: number
  action?: ToastAction
}

export interface ToastItem extends ToastInput {
  id: string
  durationMs: number
}

export interface ToastContextValue {
  toasts: ToastItem[]
  pushToast: (input: ToastInput) => string
  dismissToast: (id: string) => void
  pauseTimers: () => void
  resumeTimers: () => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider")
  }
  return ctx
}

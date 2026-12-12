import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AnimatePresence, motion } from "motion/react"
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react"
import { TOAST_MOTION } from "../motion"
import { strings } from "../strings"
import { ToastContext, type ToastInput, type ToastItem, type ToastTone } from "../toast"

const DEFAULT_DURATION_MS = 5000
const ACTION_DURATION_MS = 9000

function ToneIcon({ tone }: { tone: ToastTone }) {
  switch (tone) {
    case "success":
      return <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
    case "warning":
      return <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
    case "error":
      return <XCircle className="size-4 shrink-0 text-danger" aria-hidden="true" />
    case "info":
      return <Info className="size-4 shrink-0 text-accent" aria-hidden="true" />
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const pausedRef = useRef(false)
  const timersRef = useRef<Map<string, { remaining: number; startedAt: number; handle: number }>>(
    new Map(),
  )

  const clearTimer = useCallback((id: string) => {
    const entry = timersRef.current.get(id)
    if (entry) {
      window.clearTimeout(entry.handle)
      timersRef.current.delete(id)
    }
  }, [])

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id)
      setToasts((prev) => prev.filter((item) => item.id !== id))
    },
    [clearTimer],
  )

  const startTimer = useCallback(
    (id: string, durationMs: number) => {
      clearTimer(id)
      if (pausedRef.current || durationMs <= 0) {
        timersRef.current.set(id, { remaining: durationMs, startedAt: Date.now(), handle: 0 })
        return
      }
      const handle = window.setTimeout(() => {
        dismissToast(id)
      }, durationMs)
      timersRef.current.set(id, { remaining: durationMs, startedAt: Date.now(), handle })
    },
    [clearTimer, dismissToast],
  )

  const pauseTimers = useCallback(() => {
    if (pausedRef.current) {
      return
    }
    pausedRef.current = true
    const now = Date.now()
    for (const [id, entry] of timersRef.current.entries()) {
      if (entry.handle) {
        window.clearTimeout(entry.handle)
      }
      const elapsed = Math.max(0, now - entry.startedAt)
      timersRef.current.set(id, {
        remaining: Math.max(400, entry.remaining - elapsed),
        startedAt: now,
        handle: 0,
      })
    }
  }, [])

  const resumeTimers = useCallback(() => {
    if (!pausedRef.current) {
      return
    }
    pausedRef.current = false
    for (const [id, entry] of timersRef.current.entries()) {
      const handle = window.setTimeout(() => {
        dismissToast(id)
      }, entry.remaining)
      timersRef.current.set(id, {
        remaining: entry.remaining,
        startedAt: Date.now(),
        handle,
      })
    }
  }, [dismissToast])

  const pushToast = useCallback(
    (input: ToastInput) => {
      const id = crypto.randomUUID()
      const durationMs =
        input.durationMs ?? (input.action ? ACTION_DURATION_MS : DEFAULT_DURATION_MS)
      const item: ToastItem = { ...input, id, durationMs }
      setToasts((prev) => [...prev.slice(-4), item])
      startTimer(id, durationMs)
      return id
    },
    [startTimer],
  )

  useEffect(() => {
    const activeTimers = timersRef.current
    return () => {
      for (const entry of activeTimers.values()) {
        if (entry.handle) {
          window.clearTimeout(entry.handle)
        }
      }
      activeTimers.clear()
    }
  }, [])

  const value = useMemo(
    () => ({ toasts, pushToast, dismissToast, pauseTimers, resumeTimers }),
    [toasts, pushToast, dismissToast, pauseTimers, resumeTimers],
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onMouseEnter={pauseTimers}
        onMouseLeave={resumeTimers}
      />
    </ToastContext.Provider>
  )
}

function ToastStack({
  toasts,
  onDismiss,
  onMouseEnter,
  onMouseLeave,
}: {
  toasts: ToastItem[]
  onDismiss: (id: string) => void
  onMouseEnter: () => void
  onMouseLeave: () => void
}) {
  return (
    <div
      aria-live="polite"
      aria-relevant="additions text"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      <AnimatePresence initial={false} mode="popLayout">
        {toasts.map((toast) => {
          const isError = toast.tone === "error"
          return (
            <motion.div
              key={toast.id}
              layout="position"
              {...TOAST_MOTION}
              role={isError ? "alert" : "status"}
              onClick={() => onDismiss(toast.id)}
              className={`pointer-events-auto flex cursor-pointer items-start gap-3 rounded-xl border bg-bg/95 p-3 shadow-xl backdrop-blur-md transition-colors ${
                isError ? "border-danger-border" : "border-line"
              }`}
            >
              <div className="mt-0.5">
                <ToneIcon tone={toast.tone} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-fg">{toast.title}</p>
                {toast.message ? (
                  <p className="mt-0.5 text-xs text-fg-secondary">{toast.message}</p>
                ) : null}
                {toast.action ? (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        toast.action?.onClick()
                        onDismiss(toast.id)
                      }}
                      className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                    >
                      {toast.action.label}
                    </button>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                aria-label={strings.actions.dismiss}
                title={strings.actions.dismiss}
                onClick={(event) => {
                  event.stopPropagation()
                  onDismiss(toast.id)
                }}
                className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}

import { useEffect, useState } from "react"
import { FlaskConical } from "lucide-react"
import { setDoneGateHandler, type DoneGateRequest } from "../doneGate"
import { strings } from "../strings"
import { TaskId, TaskReference } from "./TaskReference"

/** Asks before a task with outstanding manual checks moves to Done. Mounted once in App. */
export function DoneGateHost() {
  const [pending, setPending] = useState<{
    request: DoneGateRequest
    resolve: (go: boolean) => void
  } | null>(null)

  useEffect(() => {
    setDoneGateHandler(
      (request) => new Promise<boolean>((resolve) => setPending({ request, resolve })),
    )
    return () => setDoneGateHandler(null)
  }, [])

  useEffect(() => {
    if (!pending) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        pending.resolve(false)
        setPending(null)
      }
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [pending])

  if (!pending) {
    return null
  }
  const answer = (go: boolean) => {
    pending.resolve(go)
    setPending(null)
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={strings.checks.gateTitle}
      onClick={() => answer(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-line-strong bg-bg p-5 shadow-2xl"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
          <FlaskConical className="size-4 text-warning" aria-hidden="true" />
          {strings.checks.gateTitle}
        </h2>
        <p className="text-sm text-fg-secondary">
          <TaskReference as="span" taskId={pending.request.taskId} className="font-mono text-fg">
            <TaskId id={pending.request.taskId} />
          </TaskReference>{" "}
          — {pending.request.taskTitle}. {strings.checks.gateBody}
        </p>
        <ul className="list-disc pl-5 text-sm text-fg">
          {pending.request.checks.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => answer(false)}
            className="h-8 rounded-lg px-3 text-sm font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => answer(true)}
            className="h-8 rounded-lg bg-accent-fill px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
          >
            {strings.checks.gateConfirm}
          </button>
        </div>
      </div>
    </div>
  )
}

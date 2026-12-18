import type { ReactNode } from "react"
import { X } from "lucide-react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { strings } from "../strings"
import { TaskId, TaskReference } from "./TaskReference"

/**
 * One linked task (a blocker or a related task) in the task drawer: a full-width row with its
 * icon, ID, title truncated to the row, and a remove button. The hover card shows the rest.
 */
export function LinkedTaskRow({
  taskId,
  projectUid,
  record,
  title,
  icon,
  tone = "neutral",
  tintPrefix = false,
  onOpen,
  onRemove,
}: {
  taskId: string
  projectUid?: string | null
  record?: TaskRecord
  title?: string | null
  icon: ReactNode
  tone?: "neutral" | "danger"
  tintPrefix?: boolean
  onOpen: () => void
  onRemove: () => void
}) {
  const toneClass =
    tone === "danger"
      ? "border-danger-border bg-danger-soft text-danger"
      : "border-line bg-input text-fg-secondary"
  return (
    <TaskReference
      taskId={taskId}
      projectUid={projectUid ?? null}
      record={record}
      className={`flex h-7 w-full min-w-0 items-center gap-1.5 rounded border px-2 text-[11px] ${toneClass}`}
    >
      <span className="shrink-0">{icon}</span>
      <button
        type="button"
        onClick={onOpen}
        className={`shrink-0 font-mono font-medium hover:underline ${tone === "danger" ? "" : "text-fg"}`}
      >
        <TaskId id={taskId} projectUid={projectUid ?? undefined} tintPrefix={tintPrefix} />
      </button>
      {title ? <span className="min-w-0 flex-1 truncate text-fg-secondary">{title}</span> : <span className="flex-1" />}
      <button
        type="button"
        tabIndex={-1}
        aria-label={`${strings.actions.dismiss} ${taskId}`}
        onClick={onRemove}
        className="shrink-0 hover:text-fg"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </TaskReference>
  )
}

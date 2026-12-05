import type { TaskRecord } from "../bindings/TaskRecord"
import { PriorityBadge } from "./PriorityBadge"
import { TaskId, TaskReference } from "./TaskReference"

interface TaskCandidateRowProps {
  candidate: TaskRecord
  active: boolean
  onPick: (candidate: TaskRecord) => void
  onHover: () => void
}

/** One task suggestion, shared by `@` mentions and the task pickers so both lists look alike. */
export function TaskCandidateRow({ candidate, active, onPick, onHover }: TaskCandidateRowProps) {
  return (
    <TaskReference
      as="button"
      type="button"
      taskId={candidate.task.id}
      projectUid={candidate.project_uid}
      record={candidate}
      role="option"
      aria-selected={active}
      onMouseDown={(event) => {
        event.preventDefault()
        onPick(candidate)
      }}
      onMouseEnter={onHover}
      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
        active ? "bg-active text-fg" : "text-fg-secondary hover:bg-input"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <TaskId
          id={candidate.task.id}
          className="shrink-0 font-mono text-xs font-medium text-accent"
        />
        <span className="truncate text-xs text-fg">{candidate.task.title}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-fg-muted">
          {candidate.project_name}
        </span>
        <PriorityBadge priority={candidate.task.priority} />
      </div>
    </TaskReference>
  )
}

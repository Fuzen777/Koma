import type { ReactNode } from "react"
import type { SimilarTask } from "../bindings/SimilarTask"
import { TaskId, TaskReference } from "./TaskReference"

/** Rows of look-alike tasks with an optional action each (e.g. Link as Related). */
export function SimilarTasksList({
  items,
  onOpen,
  renderAction,
}: {
  items: ReadonlyArray<SimilarTask>
  onOpen?: (item: SimilarTask) => void
  renderAction?: (item: SimilarTask) => ReactNode
}) {
  return (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
      {items.map((item) => (
        <li key={`${item.task.project_uid}:${item.task.id}`} className="flex items-center gap-2 px-3 py-1.5">
          <TaskReference
            as="button"
            type="button"
            taskId={item.task.id}
            projectUid={item.task.project_uid}
            onClick={() => onOpen?.(item)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <TaskId
              id={item.task.id}
              className="shrink-0 font-mono text-[11px] font-medium text-fg-secondary"
            />
            <span className="truncate text-xs text-fg">{item.task.title}</span>
            <span className="shrink-0 text-[11px] text-fg-muted">{item.task.status}</span>
          </TaskReference>
          {renderAction?.(item)}
        </li>
      ))}
    </ul>
  )
}

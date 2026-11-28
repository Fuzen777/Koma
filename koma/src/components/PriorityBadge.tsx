import { strings } from "../strings"

interface PriorityBadgeProps {
  priority: number
}

function priorityClasses(priority: number): string {
  if (priority >= 9) {
    return "border-danger-border bg-danger-soft text-danger"
  }
  if (priority >= 7) {
    return "border-warning-border bg-warning-soft text-warning"
  }
  if (priority >= 4) {
    return "border-line bg-input text-fg-secondary"
  }
  return "border-line bg-input text-fg-muted"
}

export function PriorityBadge({ priority }: PriorityBadgeProps) {
  return (
    <span
      title={`${strings.list.columns.priority} ${priority}/10`}
      className={`tabular-nums inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] font-medium ${priorityClasses(priority)}`}
    >
      {strings.task.priorityPrefix}
      {priority}
    </span>
  )
}

import { strings } from "../strings"
import { priorityColorToken, tintedBadgeStyle } from "../taxonomyColors"

interface PriorityBadgeProps {
  priority: number
}

export function PriorityBadge({ priority }: PriorityBadgeProps) {
  return (
    <span
      data-tooltip={`${strings.list.columns.priority} ${priority}/10`}
      style={tintedBadgeStyle(priorityColorToken(priority))}
      className="koma-tinted-badge tabular-nums inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] font-medium"
    >
      {priority}
    </span>
  )
}

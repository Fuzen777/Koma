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
      className="fui-badge tabular-nums font-mono!"
    >
      {priority}
    </span>
  )
}

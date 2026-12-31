import { Badge } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { showCutTextAsTooltip } from "../cutText"
import { formatTypeLabel } from "../taskUtils"
import { resolveTypeColor } from "../taxonomyColors"

interface TypeBadgeProps {
  typeId: string
  projectConfig?: ProjectConfig
  label?: string
  className?: string
}

/** Badge for task types across cards, list, drawer, hover preview, and views. */
export function TypeBadge({ typeId, projectConfig, label, className }: TypeBadgeProps) {
  return (
    <Badge
      color={resolveTypeColor(typeId, projectConfig) ?? undefined}
      className={className}
      onMouseOver={showCutTextAsTooltip}
    >
      {label ?? formatTypeLabel(projectConfig, typeId)}
    </Badge>
  )
}

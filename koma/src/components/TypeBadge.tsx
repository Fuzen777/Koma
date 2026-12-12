import type { ProjectConfig } from "../bindings/ProjectConfig"
import { formatTypeLabel } from "../taskUtils"
import { resolveTypeColor, tintedBadgeStyle } from "../taxonomyColors"

interface TypeBadgeProps {
  typeId: string
  projectConfig?: ProjectConfig
  label?: string
  className?: string
}

/** Shared tinted badge for task types across cards, list, drawer, hover preview, and views. */
export function TypeBadge({ typeId, projectConfig, label, className = "" }: TypeBadgeProps) {
  const displayLabel = label ?? formatTypeLabel(projectConfig, typeId)
  const cssColor = resolveTypeColor(typeId, projectConfig)
  return (
    <span
      style={tintedBadgeStyle(cssColor)}
      className={`inline-flex h-5 max-w-full items-center rounded border px-1.5 text-[11px] font-medium ${
        cssColor ? "koma-tinted-badge" : "border-line bg-input text-fg-secondary"
      } ${className}`}
    >
      <span className="truncate">{displayLabel}</span>
    </span>
  )
}

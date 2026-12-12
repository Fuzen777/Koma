import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { StatusGroup } from "../bindings/StatusGroup"
import { resolveStatusColor, tintedBadgeStyle } from "../taxonomyColors"

interface StatusPillProps {
  label: string
  group: StatusGroup
  statusId?: string
  projectConfig?: ProjectConfig
  color?: string | null
}

function neutralClasses(group: StatusGroup): { container: string; dot: string } {
  if (group === "pending") {
    return {
      container: "border-group-pending-border bg-group-pending-soft text-group-pending",
      dot: "bg-group-pending",
    }
  }
  return {
    container: "border-line bg-input text-fg-muted",
    dot: "bg-fg-muted",
  }
}

export function StatusPill({ label, group, statusId, projectConfig, color }: StatusPillProps) {
  const cssColor = resolveStatusColor(statusId, group, projectConfig, color)
  if (cssColor) {
    return (
      <span
        style={tintedBadgeStyle(cssColor)}
        className="koma-tinted-badge inline-flex h-5 items-center gap-1.5 rounded border px-1.5 text-[11px] font-medium"
      >
        <span className="koma-tinted-dot size-1.5 rounded-full" aria-hidden="true" />
        <span>{label}</span>
      </span>
    )
  }

  const styles = neutralClasses(group)
  return (
    <span
      className={`inline-flex h-5 items-center gap-1.5 rounded border px-1.5 text-[11px] font-medium ${styles.container}`}
    >
      <span className={`size-1.5 rounded-full ${styles.dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

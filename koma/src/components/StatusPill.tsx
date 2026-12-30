import { Badge } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { StatusGroup } from "../bindings/StatusGroup"
import { resolveStatusColor } from "../taxonomyColors"

interface StatusPillProps {
  label: string
  group: StatusGroup
  statusId?: string
  projectConfig?: ProjectConfig
  color?: string | null
}

export function StatusPill({ label, group, statusId, projectConfig, color }: StatusPillProps) {
  const cssColor =
    resolveStatusColor(statusId, group, projectConfig, color) ??
    (group === "pending" ? "var(--color-group-pending)" : undefined)
  return <Badge color={cssColor}>{label}</Badge>
}

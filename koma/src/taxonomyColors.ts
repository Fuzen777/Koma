import type { CSSProperties } from "react"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { StatusGroup } from "./bindings/StatusGroup"
import { resolveProjectColor } from "./projectColor"

/** Fixed hues for built-in task types (locked; not user-recolorable). */
const BUILTIN_TYPE_COLORS: Record<string, string | null> = {
  bug: "var(--color-hue-red)",
  feature: "var(--color-hue-blue)",
  improvement: "var(--color-hue-teal)",
  docs: "var(--color-hue-indigo)",
  idea: "var(--color-hue-violet)",
  concern: "var(--color-hue-amber)",
  task: null,
  chore: null,
}

/** Fixed hues for built-in labels (locked; not user-recolorable). */
const BUILTIN_LABEL_COLORS: Record<string, string | null> = {
  "quick-win": "var(--color-accent)",
  "breaking-change": "var(--color-hue-red)",
  design: "var(--color-hue-violet)",
  "agent-ready": "var(--color-hue-green)",
  epic: "var(--color-hue-indigo)",
  milestone: "var(--color-hue-amber)",
  ongoing: "var(--color-hue-teal)",
  "sent-back": "var(--color-hue-orange)",
  conditional: null,
  maybe: null,
  later: null,
}

/** Built-in status IDs shipped by Koma (locked to their semantic group's tone). */
const BUILTIN_STATUS_IDS = new Set(["triage", "pending", "current", "review", "done", "parked"])

export function isBuiltinTypeId(typeId: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILTIN_TYPE_COLORS, typeId.toLowerCase())
}

export function isBuiltinLabelId(labelId: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILTIN_LABEL_COLORS, labelId.toLowerCase())
}

export function isBuiltinStatusId(statusId: string): boolean {
  return BUILTIN_STATUS_IDS.has(statusId.toLowerCase())
}

export function statusGroupColor(group: StatusGroup): string | null {
  switch (group) {
    case "triage":
      return "var(--color-group-triage)"
    case "active":
      return "var(--color-group-active)"
    case "review":
      return "var(--color-group-review)"
    case "done":
      return "var(--color-success)"
    case "pending":
    case "parked":
      return null
  }
}

export function resolveTypeColor(
  typeId: string,
  projectConfig?: ProjectConfig,
  explicitColor?: string | null,
): string | null {
  const key = typeId.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(BUILTIN_TYPE_COLORS, key)) {
    return BUILTIN_TYPE_COLORS[key]
  }
  const stored =
    explicitColor !== undefined
      ? explicitColor
      : projectConfig?.types.find((t) => t.id.toLowerCase() === key)?.color
  return resolveProjectColor(stored)
}

export function resolveLabelColor(
  labelId: string,
  projectConfig?: ProjectConfig,
  explicitColor?: string | null,
): string | null {
  const key = labelId.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(BUILTIN_LABEL_COLORS, key)) {
    return BUILTIN_LABEL_COLORS[key]
  }
  const stored =
    explicitColor !== undefined
      ? explicitColor
      : projectConfig?.labels.find((l) => l.id.toLowerCase() === key)?.color
  return resolveProjectColor(stored)
}

export function resolveStatusColor(
  statusId: string | undefined,
  group: StatusGroup,
  projectConfig?: ProjectConfig,
  explicitColor?: string | null,
): string | null {
  if (statusId && isBuiltinStatusId(statusId)) {
    return statusGroupColor(group)
  }
  const stored =
    explicitColor !== undefined
      ? explicitColor
      : statusId
        ? projectConfig?.statuses.find((s) => s.id.toLowerCase() === statusId.toLowerCase())?.color
        : undefined
  return resolveProjectColor(stored) ?? statusGroupColor(group)
}

export function priorityColorToken(priority: number): string {
  const clamped = Math.min(10, Math.max(1, Math.round(priority)))
  return `var(--color-priority-${clamped})`
}

export function tintedBadgeStyle(cssColor: string | null): CSSProperties | undefined {
  return cssColor ? ({ "--fui-badge-color": cssColor } as CSSProperties) : undefined
}

/** Resolves a board column's accent color from its status or type taxonomy. */
export function resolveBoardColumnColor(
  column: { axis: "status" | "type"; valueId: string; statusGroup?: StatusGroup },
  projectConfig?: ProjectConfig,
): string | null {
  return column.axis === "status"
    ? resolveStatusColor(column.valueId, column.statusGroup ?? "pending", projectConfig)
    : resolveTypeColor(column.valueId, projectConfig)
}

export function tintedColumnStyle(cssColor: string | null): CSSProperties | undefined {
  return cssColor ? ({ "--column-color": cssColor } as CSSProperties) : undefined
}

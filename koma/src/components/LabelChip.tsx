import type { ProjectConfig } from "../bindings/ProjectConfig"
import { QUICK_WIN_LABEL } from "../taskUtils"
import { resolveLabelColor, tintedBadgeStyle } from "../taxonomyColors"
import { LabelIcon } from "./LabelIcon"

interface LabelChipProps {
  labelId: string
  labelText: string
  projectConfig?: ProjectConfig
  color?: string | null
}

export function LabelChip({ labelId, labelText, projectConfig, color }: LabelChipProps) {
  const isQuickWin = labelId.toLowerCase() === QUICK_WIN_LABEL
  const cssColor = isQuickWin ? null : resolveLabelColor(labelId, projectConfig, color)
  return (
    <span
      data-tone={isQuickWin ? "signature" : cssColor ? undefined : "neutral"}
      style={tintedBadgeStyle(cssColor)}
      className="fui-badge"
    >
      <LabelIcon labelId={labelId} className="size-2.5" />
      <span className="fui-badge-label max-w-32">{labelText}</span>
    </span>
  )
}

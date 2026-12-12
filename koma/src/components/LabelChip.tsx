import { Zap } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { QUICK_WIN_LABEL } from "../taskUtils"
import { resolveLabelColor, tintedBadgeStyle } from "../taxonomyColors"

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
      style={tintedBadgeStyle(cssColor)}
      className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[11px] font-medium ${
        isQuickWin
          ? "border-accent-border bg-accent-soft text-accent"
          : cssColor
            ? "koma-tinted-badge"
            : "border-line bg-input text-fg-secondary"
      }`}
    >
      {isQuickWin ? <Zap className="size-2.5 shrink-0" aria-hidden="true" /> : null}
      <span className="truncate max-w-32">{labelText}</span>
    </span>
  )
}

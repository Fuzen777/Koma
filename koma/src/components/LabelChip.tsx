import { Zap } from "lucide-react"
import { QUICK_WIN_LABEL } from "../taskUtils"

interface LabelChipProps {
  labelId: string
  labelText: string
}

export function LabelChip({ labelId, labelText }: LabelChipProps) {
  const isQuickWin = labelId.toLowerCase() === QUICK_WIN_LABEL
  return (
    <span
      className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[11px] font-medium ${
        isQuickWin
          ? "border-accent-border bg-accent-soft text-accent"
          : "border-line bg-input text-fg-secondary"
      }`}
    >
      {isQuickWin ? <Zap className="size-2.5 shrink-0" aria-hidden="true" /> : null}
      <span className="truncate max-w-32">{labelText}</span>
    </span>
  )
}

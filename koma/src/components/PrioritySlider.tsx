import type { KeyboardEvent } from "react"
import { PRIORITY_STEPS, clampPriority } from "../draftState"
import { strings } from "../strings"
import { PriorityBadge } from "./PriorityBadge"

interface PrioritySliderProps {
  value: number
  onChange: (nextPriority: number) => void
  onBlur?: () => void
  disabled?: boolean
}

function activeSegmentClass(step: number, selectedValue: number): string {
  if (step > selectedValue) {
    return "bg-input border-line text-fg-muted hover:bg-input-hover hover:text-fg"
  }
  if (selectedValue >= 9) {
    return "bg-danger-fill border-danger-border text-on-danger"
  }
  if (selectedValue >= 7) {
    return "bg-warning-soft border-warning-border text-warning"
  }
  return "bg-active border-line-strong text-fg"
}

export function PrioritySlider({
  value,
  onChange,
  onBlur,
  disabled = false,
}: PrioritySliderProps) {
  const safeValue = clampPriority(value)

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault()
      onChange(clampPriority(safeValue - 1))
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault()
      onChange(clampPriority(safeValue + 1))
    }
  }

  return (
    <div
      role="group"
      aria-label={strings.prioritySlider.groupLabel}
      onKeyDown={handleKeyDown}
      onBlur={onBlur}
      className="flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-10 gap-1">
          {PRIORITY_STEPS.map((step) => {
            const isExact = step === safeValue
            return (
              <button
                key={step}
                type="button"
                disabled={disabled}
                aria-pressed={isExact}
                aria-label={`${strings.prioritySlider.stepPrefix} ${step}`}
                title={`${strings.prioritySlider.stepPrefix} ${step} / 10`}
                onClick={() => onChange(step)}
                className={`tabular-nums flex h-7 items-center justify-center rounded border text-xs font-medium transition-colors disabled:opacity-50 ${activeSegmentClass(
                  step,
                  safeValue,
                )} ${isExact ? "ring-1 ring-fg-secondary" : ""}`}
              >
                {step}
              </button>
            )
          })}
        </div>
        <PriorityBadge priority={safeValue} />
      </div>

      <div className="flex items-center justify-between text-[11px] text-fg-muted">
        <span>{strings.prioritySlider.lowest}</span>
        <span>{strings.prioritySlider.highest}</span>
      </div>
    </div>
  )
}

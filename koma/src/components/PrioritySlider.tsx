import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react"
import {
  PRIORITY_STEPS,
  clampPriority,
  nextPriorityFromKey,
  stepTabIndex,
} from "../draftState"
import { strings } from "../strings"
import { PriorityBadge } from "./PriorityBadge"

interface PrioritySliderProps {
  value: number
  onChange: (nextPriority: number) => void
  onBlur?: () => void
  disabled?: boolean
}

type PulsePhase = "a" | "b"

/** Long enough for the last step's staggered fill to finish. */
const PULSE_DURATION_MS = 450

/** Ramp token for a priority step; the single priority color shared across the app. */
function priorityColorVariable(step: number): string {
  return `var(--color-priority-${clampPriority(step)})`
}

export function PrioritySlider({
  value,
  onChange,
  onBlur,
  disabled = false,
}: PrioritySliderProps) {
  const safeValue = clampPriority(value)
  const [hoveredStep, setHoveredStep] = useState<number | null>(null)
  const [pulsePhase, setPulsePhase] = useState<PulsePhase | null>(null)
  const previewStep = disabled || hoveredStep === safeValue ? null : hoveredStep

  const pulseTimerRef = useRef<number | null>(null)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(
    () => () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current)
      }
    },
    [],
  )

  const selectStep = (step: number) => {
    setPulsePhase((current) => (current === "a" ? "b" : "a"))
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current)
    }
    // Clearing the phase afterwards keeps hover previews from replaying the fill.
    pulseTimerRef.current = window.setTimeout(() => setPulsePhase(null), PULSE_DURATION_MS)
    setHoveredStep(null)
    onChange(step)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return
    }
    const next = nextPriorityFromKey(event.key, safeValue)
    if (next === null) {
      return
    }
    event.preventDefault()
    onChange(next)
    buttonRefs.current[next - 1]?.focus()
  }

  return (
    <div
      role="group"
      aria-label={strings.prioritySlider.groupLabel}
      onKeyDown={handleKeyDown}
      onBlur={(event) => {
        if (onBlur && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
          onBlur()
        }
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-2">
        <div
          className="grid flex-1 grid-cols-10 gap-1"
          onPointerLeave={() => setHoveredStep(null)}
        >
          {PRIORITY_STEPS.map((step) => {
            const isExact = step === safeValue
            const isPreview = previewStep !== null && step <= previewStep
            const isFilled = previewStep === null && step <= safeValue
            const stepStyle = {
              "--step-color": priorityColorVariable(step),
              "--step-index": step - 1,
            } as CSSProperties
            return (
              <button
                key={step}
                type="button"
                ref={(el) => {
                  buttonRefs.current[step - 1] = el
                }}
                tabIndex={stepTabIndex(step, safeValue)}
                disabled={disabled}
                aria-pressed={isExact}
                aria-label={`${strings.prioritySlider.stepPrefix} ${step}`}
                data-tooltip={`${strings.prioritySlider.stepPrefix} ${step} / 10`}
                onClick={() => selectStep(step)}
                onPointerEnter={() => setHoveredStep(step)}
                data-filled={isFilled}
                data-preview={isPreview}
                data-selected={previewStep === null && isExact}
                data-pulse={pulsePhase ?? undefined}
                style={stepStyle}
                className="koma-priority-step tabular-nums flex h-[26px] items-center justify-center rounded border border-line bg-input text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
              >
                {step}
              </button>
            )
          })}
        </div>
        <PriorityBadge priority={safeValue} />
      </div>

      <div className="flex items-center justify-between text-xs text-fg-muted">
        <span>{strings.prioritySlider.lowest}</span>
        <span>{strings.prioritySlider.highest}</span>
      </div>
    </div>
  )
}

import { useId } from "react"
import { motion } from "motion/react"
import { MOTION_SPRING } from "../motion"

interface SegmentedControlProps<Value extends string> {
  /** Visible label rendered before the segments; also names the group for screen readers. */
  label: string
  /** Hides the visible label while keeping it as the group's accessible name. */
  hideLabel?: boolean
  options: ReadonlyArray<{
    value: Value
    label: string
    activePillClass?: string
    activeTextClass?: string
  }>
  value: Value
  disabled?: boolean
  onChange: (value: Value) => void
  className?: string
}

/**
 * Joined segments built on native radios, so arrow keys move the selection. The selected
 * segment takes the Active state.
 */
export function SegmentedControl<Value extends string>({
  label,
  hideLabel = false,
  options,
  value,
  disabled = false,
  onChange,
  className = "",
}: SegmentedControlProps<Value>) {
  const groupId = useId()
  const labelId = `${groupId}-label`

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span id={labelId} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="inline-flex rounded-lg border border-line bg-input p-0.5"
      >
        {options.map((option) => {
          const selected = value === option.value
          const activePill = option.activePillClass ?? "bg-active"
          const activeText = option.activeTextClass ?? "peer-checked:text-fg"
          return (
            <label key={option.value} className="relative cursor-pointer">
              <input
                type="radio"
                name={groupId}
                value={option.value}
                checked={selected}
                disabled={disabled}
                className="peer sr-only"
                onChange={() => onChange(option.value)}
              />
              {selected ? (
                <motion.span
                  layoutId={groupId}
                  transition={MOTION_SPRING.settle}
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-md ${activePill}`}
                />
              ) : null}
              <span
                className={`relative z-10 block rounded-md px-3 py-1.5 text-xs font-medium text-fg-secondary transition-colors hover:text-fg peer-focus-visible:outline-2 peer-focus-visible:outline-accent ${activeText}`}
              >
                {option.label}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

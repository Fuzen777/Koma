import { useId, type CSSProperties } from "react"
import { SegmentedControl as SharedSegmentedControl } from "@fuzen/ui/react"

type SegmentTone = "success" | "warning" | "error"

interface SegmentedControlProps<Value extends string> {
  /** Visible label rendered before the segments; also names the group for screen readers. */
  label: string
  /** Hides the visible label while keeping it as the group's accessible name. */
  hideLabel?: boolean
  /** A `tone` colors a segment by its meaning while it is selected, instead of the signature blue. */
  options: ReadonlyArray<{ value: Value; label: string; tone?: SegmentTone }>
  value: Value
  disabled?: boolean
  size?: "md" | "sm"
  onChange: (value: Value) => void
  className?: string
}

function toneStyle(tone: SegmentTone | undefined): CSSProperties | undefined {
  return tone
    ? ({
        "--fui-sig-fill": `var(--fui-${tone})`,
        "--fui-sig-text": `var(--fui-${tone})`,
      } as CSSProperties)
    : undefined
}

/** Fuzen-Kit's segmented control, with an optional visible label in front. */
export function SegmentedControl<Value extends string>({
  label,
  hideLabel = false,
  options,
  value,
  disabled = false,
  size = "md",
  onChange,
  className = "",
}: SegmentedControlProps<Value>) {
  const labelId = useId()
  const tone = options.find((option) => option.value === value)?.tone

  return (
    <div
      className={`flex items-center gap-3 ${tone ? "fui-scope" : ""} ${className}`}
      style={toneStyle(tone)}
    >
      <span id={labelId} className={hideLabel ? "sr-only" : "text-[13px] font-medium whitespace-nowrap text-fg"}>
        {label}
      </span>
      <SharedSegmentedControl
        ariaLabelledBy={labelId}
        options={options.map((option) => ({ value: option.value, label: option.label }))}
        value={value}
        size={size}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  )
}

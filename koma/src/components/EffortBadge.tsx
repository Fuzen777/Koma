import { Select } from "@fuzen/ui/react"
import type { Effort } from "../bindings/Effort"
import {
  EFFORT_NOT_ESTIMATED,
  EFFORT_VALUES,
  formatEffort,
  parseEffortFilter,
  type EffortFilterValue,
} from "../effort"
import { strings } from "../strings"

/** Small size badge shown beside the priority; renders nothing for unestimated tasks. */
export function EffortBadge({ effort }: { effort: Effort | null | undefined }) {
  if (!effort) {
    return null
  }
  return (
    <span
      data-tooltip={`${strings.effort.label} ${formatEffort(effort)}`}
      className="inline-flex h-5 items-center rounded border border-line bg-input px-1.5 font-mono text-[11px] font-medium text-fg-secondary"
    >
      {formatEffort(effort)}
    </span>
  )
}

interface EffortFilterSelectProps {
  value: EffortFilterValue
  onChange: (value: EffortFilterValue) => void
}

/** Board and List filter: any effort, one size, or tasks not estimated yet. */
export function EffortFilterSelect({ value, onChange }: EffortFilterSelectProps) {
  return (
    <Select
      className="w-auto!"
      ariaLabel={strings.effort.label}
      value={value ?? ""}
      options={[
        { value: "", label: strings.effort.anyEffort },
        ...EFFORT_VALUES.map((effort) => ({ value: effort, label: `${strings.effort.label} ${formatEffort(effort)}` })),
        { value: EFFORT_NOT_ESTIMATED, label: strings.effort.notEstimated },
      ]}
      onChange={(next) => onChange(parseEffortFilter(next))}
    />
  )
}

interface EffortSelectProps {
  value: Effort | null | undefined
  onChange: (value: Effort | null) => void
  ariaLabel: string
  size?: "md" | "sm"
}

/** Sets or clears a task's estimate (agents set it; this corrects a wrong one). */
export function EffortSelect({ value, onChange, ariaLabel, size = "md" }: EffortSelectProps) {
  return (
    <Select
      ariaLabel={ariaLabel}
      value={value ?? ""}
      size={size}
      options={[
        { value: "", label: strings.effort.notEstimated },
        ...EFFORT_VALUES.map((effort) => ({ value: effort, label: formatEffort(effort) })),
      ]}
      onChange={(next) => {
        const effort = parseEffortFilter(next)
        onChange(effort === null || effort === EFFORT_NOT_ESTIMATED ? null : effort)
      }}
    />
  )
}

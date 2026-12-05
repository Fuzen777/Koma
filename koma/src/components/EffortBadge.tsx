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
      title={`${strings.effort.label} ${formatEffort(effort)}`}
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
    <select
      aria-label={strings.effort.label}
      value={value ?? ""}
      onChange={(event) => onChange(parseEffortFilter(event.target.value))}
      className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
    >
      <option value="">{strings.effort.anyEffort}</option>
      {EFFORT_VALUES.map((effort) => (
        <option key={effort} value={effort}>
          {strings.effort.label} {formatEffort(effort)}
        </option>
      ))}
      <option value={EFFORT_NOT_ESTIMATED}>{strings.effort.notEstimated}</option>
    </select>
  )
}

interface EffortSelectProps {
  value: Effort | null | undefined
  onChange: (value: Effort | null) => void
  ariaLabel: string
  className?: string
}

/** Sets or clears a task's estimate (agents set it; this corrects a wrong one). */
export function EffortSelect({ value, onChange, ariaLabel, className }: EffortSelectProps) {
  return (
    <select
      aria-label={ariaLabel}
      value={value ?? ""}
      onChange={(event) => {
        const next = parseEffortFilter(event.target.value)
        onChange(next === null || next === EFFORT_NOT_ESTIMATED ? null : next)
      }}
      className={className}
    >
      <option value="">{strings.effort.notEstimated}</option>
      {EFFORT_VALUES.map((effort) => (
        <option key={effort} value={effort}>
          {formatEffort(effort)}
        </option>
      ))}
    </select>
  )
}

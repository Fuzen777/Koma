import { REASONING_EFFORT_BARS, describeReasoningEffort } from "../reasoningEffort"
import { strings } from "../strings"

const BAR_STEP_PX = 2

/** Rising bars and the level's name, beside an agent's name; nothing when it wasn't recorded. */
export function ReasoningEffortMeter({ effort }: { effort: string | null | undefined }) {
  const display = describeReasoningEffort(effort)
  if (!display) {
    return null
  }
  const { label, filledBars } = display
  const description = `${strings.reasoningEffort.label}: ${label}`
  return (
    <span
      role="img"
      aria-label={description}
      data-tooltip={description}
      className="ml-1.5 inline-flex items-center gap-1.5 text-[11px] text-fg-muted"
    >
      {filledBars === null ? null : (
        <span className="flex items-end gap-0.5" aria-hidden="true">
          {Array.from({ length: REASONING_EFFORT_BARS }, (_, index) => (
            <span
              key={index}
              style={{ height: (index + 2) * BAR_STEP_PX }}
              className={`w-[3px] rounded-[1px] ${index < filledBars ? "bg-fg-secondary" : "bg-line"}`}
            />
          ))}
        </span>
      )}
      <span aria-hidden="true">{label}</span>
    </span>
  )
}

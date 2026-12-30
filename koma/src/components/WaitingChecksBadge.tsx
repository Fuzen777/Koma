import { FlaskConical } from "lucide-react"
import { strings } from "../strings"
import { AnimatedCount } from "./AnimatedCount"

/** Amber flask and count of checks waiting on the user; nothing when none are. */
export function WaitingChecksBadge({ count }: { count: number }) {
  if (count <= 0) {
    return null
  }
  return (
    <span
      data-tooltip={`${count} ${strings.checks.waitingBadgeTitle}`}
      className="tabular-nums inline-flex items-center gap-0.5 rounded border border-warning-border bg-warning-soft px-1 py-0.5 text-[11px] leading-none font-medium text-warning"
    >
      <FlaskConical className="size-2.5" aria-hidden="true" />
      <AnimatedCount value={count} />
    </span>
  )
}

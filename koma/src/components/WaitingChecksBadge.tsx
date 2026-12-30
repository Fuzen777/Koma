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
      data-tone="warning" className="fui-badge tabular-nums gap-0.5 px-1"
    >
      <FlaskConical className="size-2.5" aria-hidden="true" />
      <AnimatedCount value={count} />
    </span>
  )
}

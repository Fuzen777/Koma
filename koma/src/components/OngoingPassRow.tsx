import { RefreshCw } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { calendarDaysBetween, lastPassMs } from "../ongoing"
import { strings } from "../strings"
import { useLogPass } from "../useLogPass"

function lastPassLabel(record: TaskRecord): string {
  const passedAt = lastPassMs(record.task.comments)
  if (passedAt === null) {
    return strings.ongoing.noPassYet
  }
  const days = calendarDaysBetween(passedAt, Date.now())
  if (days === 0) {
    return strings.ongoing.lastPassToday
  }
  return `${strings.ongoing.lastPassPrefix} ${days} ${
    days === 1 ? strings.ongoing.dayAgoSuffix : strings.ongoing.daysAgoSuffix
  }`
}

/** When an ongoing task last had a pass, and the button that logs one. */
export function OngoingPassRow({ record }: { record: TaskRecord }) {
  const { logPass, isLogging } = useLogPass(record)
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <span className="tabular-nums text-xs text-fg-muted">{lastPassLabel(record)}</span>
      <Button
        tooltip={strings.ongoing.logPassHint}
        disabled={isLogging}
        onClick={(event) => {
          event.stopPropagation()
          void logPass()
        }}
        onKeyDown={(event) => event.stopPropagation()}
        size="sm"
      >
        <RefreshCw className="size-3" aria-hidden="true" />
        <span>{strings.ongoing.logPass}</span>
      </Button>
    </div>
  )
}

import { otherOutstandingChecksFromSummaries } from "../checkRunActions"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { TaskLookup, WaitingCheck } from "../commandCenterTabs"
import { useChecks } from "../queries"
import { RunCheckModal } from "./RunCheckModal"

/** Runs a check picked from the Command Center, for every task it holds. */
export function CommandCenterCheckRunner({
  check,
  lookup,
  onOpenTask,
  onClose,
}: {
  check: WaitingCheck
  lookup: TaskLookup
  onOpenTask: (record: TaskRecord) => void
  onClose: () => void
}) {
  const projectUid = check.item.project_uid
  const { data: library = [] } = useChecks(projectUid)
  const summary = library.find((candidate) => candidate.check.id === check.item.check_id)
  if (!summary) {
    return null
  }
  const find = (id: string) => lookup.find(id, projectUid)
  return (
    <RunCheckModal
      projectUid={projectUid}
      summary={summary}
      gatedTaskIds={summary.outstanding_for}
      gatedTasks={summary.outstanding_for.map((id) => {
        const task = find(id)?.task
        return { id: task?.id ?? id, title: task?.title, reviewSince: task?.review_since }
      })}
      otherOutstanding={otherOutstandingChecksFromSummaries(
        summary.check.id,
        summary.outstanding_for,
        library,
        (id) => find(id)?.task.id ?? id,
      )}
      onOpenTask={(id) => {
        const record = find(id)
        if (record) {
          onOpenTask(record)
        }
      }}
      onClose={onClose}
    />
  )
}

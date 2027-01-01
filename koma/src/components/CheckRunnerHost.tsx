import { useMemo } from "react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { otherOutstandingChecksFromSummaries } from "../checkRunActions"
import { buildTaskLookup } from "../commandCenterTabs"
import { gatedTaskOf } from "../gatedTasks"
import { finishableTaskIds } from "../ongoing"
import { useChecks } from "../queries"
import { RunCheckModal } from "./RunCheckModal"

/** Runs a check picked outside its project's library, for every task that asks for it. */
export function CheckRunnerHost({
  projectUid,
  checkId,
  tasks,
  onOpenTask,
  onClose,
}: {
  projectUid: string
  checkId: string
  tasks: ReadonlyArray<TaskRecord>
  onOpenTask: (record: TaskRecord) => void
  onClose: () => void
}) {
  const lookup = useMemo(() => buildTaskLookup(tasks), [tasks])
  const { data: library = [] } = useChecks(projectUid)
  const summary = library.find((candidate) => candidate.check.id === checkId)
  if (!summary) {
    return null
  }
  const find = (id: string) => lookup.find(id, projectUid)
  return (
    <RunCheckModal
      projectUid={projectUid}
      summary={summary}
      gatedTasks={summary.outstanding_for.map((id) => gatedTaskOf(id, find(id)))}
      otherOutstanding={otherOutstandingChecksFromSummaries(
        summary.check.id,
        finishableTaskIds(summary.outstanding_for, find),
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

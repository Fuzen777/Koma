import { useEffect } from "react"
import { CopyCheck, Link2 } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { DuplicatePair } from "../bindings/DuplicatePair"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { TaskId, TaskReference } from "../components/TaskReference"
import { useDismissDuplicate, useDuplicates, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { Dialog } from "../components/Dialog"
import { EmptyState } from "../components/EmptyState"

/** On-demand scan of a project's open tasks for suspected duplicate pairs. */
export function DuplicatesAuditModal({
  project,
  tasks,
  onClose,
}: {
  project: ProjectSummary
  tasks: ReadonlyArray<TaskRecord>
  onClose: () => void
}) {
  const { data: pairs = [], isFetching } = useDuplicates(project.uid)
  const updateTask = useUpdateTask()
  const dismiss = useDismissDuplicate()
  const { pushToast } = useToast()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const fail = (error: unknown) =>
    pushToast({
      tone: "error",
      title: strings.similarTasks.failedTitle,
      message: formatApiError(error),
    })

  const linkAsRelated = (pair: DuplicatePair) => {
    const owner = tasks.find((t) => t.task.id === pair.first.id)
    void updateTask
      .mutateAsync({
        idOrAlias: pair.first.id,
        projectUid: project.uid,
        input: { related: [...(owner?.task.related ?? []), pair.second.id] },
      })
      .catch(fail)
  }

  const markNotDuplicate = (pair: DuplicatePair) => {
    void dismiss
      .mutateAsync({ idOrAlias: pair.first.id, otherId: pair.second.id, projectUid: project.uid })
      .catch(fail)
  }

  const renderSide = (side: DuplicatePair["first"]) => (
    <TaskReference
      as="div"
      taskId={side.id}
      projectUid={side.project_uid}
      className="flex min-w-0 flex-1 items-center gap-2"
    >
      <TaskId id={side.id} className="shrink-0 font-mono text-xs font-medium text-fg-secondary" />
      <span className="truncate text-xs text-fg">{side.title}</span>
    </TaskReference>
  )

  return (
    <Dialog
      title={`${strings.similarTasks.auditTitle} — ${project.name}`}
      subtitle={strings.similarTasks.auditIntro}
      size="lg"
      onClose={onClose}
      closeOnEscape={false}
    >
          {isFetching && pairs.length === 0 ? (
            <p className="text-xs text-fg-muted">{strings.similarTasks.scanning}</p>
          ) : pairs.length === 0 ? (
            <EmptyState
              icon={CopyCheck}
              title={strings.similarTasks.auditEmptyTitle}
              description={strings.similarTasks.auditEmptyBody}
            />
          ) : (
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
              {pairs.map((pair) => (
                <li
                  key={`${pair.first.id}|${pair.second.id}`}
                  className="flex flex-col gap-2 px-3 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    {renderSide(pair.first)}
                    {renderSide(pair.second)}
                    <span className="tabular-nums shrink-0 text-xs text-fg-muted">
                      {Math.round(pair.score * 100)}
                      {strings.similarTasks.matchSuffix}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      onClick={() => linkAsRelated(pair)}
                      size="sm"
                    >
                      <Link2 className="size-3.5" aria-hidden="true" />
                      <span>{strings.similarTasks.linkAsRelated}</span>
                    </Button>
                    <Button
                      onClick={() => markNotDuplicate(pair)}
                      variant="ghost"
                      size="sm"
                    >
                      {strings.similarTasks.notDuplicate}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
    </Dialog>
  )
}

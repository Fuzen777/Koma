import { useEffect } from "react"
import { motion } from "motion/react"
import { CopyCheck, Link2, X } from "lucide-react"
import { formatApiError } from "../api"
import type { DuplicatePair } from "../bindings/DuplicatePair"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { TaskId, TaskReference } from "../components/TaskReference"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useDismissDuplicate, useDuplicates, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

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
      <TaskId id={side.id} className="shrink-0 font-mono text-[11px] font-medium text-fg-secondary" />
      <span className="truncate text-xs text-fg">{side.title}</span>
    </TaskReference>
  )

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label={strings.similarTasks.auditTitle}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-fg">
              {strings.similarTasks.auditTitle} — {project.name}
            </h2>
            <p className="mt-1 text-xs text-fg-secondary">{strings.similarTasks.auditIntro}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.actions.dismiss}
            title={strings.actions.dismiss}
            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="koma-scroll min-h-0 flex-1 overflow-y-auto p-5">
          {isFetching && pairs.length === 0 ? (
            <p className="text-xs text-fg-muted">{strings.similarTasks.scanning}</p>
          ) : pairs.length === 0 ? (
            <div className="flex flex-col items-start gap-2">
              <CopyCheck className="size-8 text-fg-muted" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-fg">{strings.similarTasks.auditEmptyTitle}</h3>
              <p className="text-xs text-fg-secondary">{strings.similarTasks.auditEmptyBody}</p>
            </div>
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
                    <span className="tabular-nums shrink-0 text-[11px] text-fg-muted">
                      {Math.round(pair.score * 100)}
                      {strings.similarTasks.matchSuffix}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => linkAsRelated(pair)}
                      className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                    >
                      <Link2 className="size-3.5" aria-hidden="true" />
                      <span>{strings.similarTasks.linkAsRelated}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markNotDuplicate(pair)}
                      className="inline-flex h-7 items-center rounded px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
                    >
                      {strings.similarTasks.notDuplicate}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

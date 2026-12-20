import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { motion } from "motion/react"
import { FlaskConical, X } from "lucide-react"
import type { CheckSummary } from "../bindings/CheckSummary"
import { summarizeCheckChecklist } from "../checkChecklist"
import type { OtherOutstandingChecks } from "../checkRunActions"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { CheckDetailsBody } from "./CheckDetailsBody"
import { CheckResultBadge, CheckRunForm } from "./CheckRunForm"
import { TaskId, TaskReference } from "./TaskReference"

export interface RunCheckGatedTask {
  id: string
  title?: string
  reviewSince?: string | null
}

interface RunCheckModalProps {
  projectUid: string
  summary: CheckSummary
  gatedTaskIds: ReadonlyArray<string>
  gatedTasks?: ReadonlyArray<RunCheckGatedTask>
  otherOutstanding?: OtherOutstandingChecks
  onOpenTask?: (idOrAlias: string) => void
  onClose: () => void
}

/**
 * Dedicated modal for running a manual check with a scrollable details body (supporting an
 * ephemeral per-run Markdown checklist scratchpad) and a sticky pinned result footer.
 */
export function RunCheckModal({
  projectUid,
  summary,
  gatedTaskIds,
  gatedTasks = [],
  otherOutstanding,
  onOpenTask,
  onClose,
}: RunCheckModalProps) {
  const { check } = summary
  const [scratchSteps, setScratchSteps] = useState(check.steps)
  const [busy, setBusy] = useState(false)
  const checklist = useMemo(() => summarizeCheckChecklist(scratchSteps), [scratchSteps])
  const isOutstanding = gatedTaskIds.length > 0

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) {
          onClose()
        }
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [busy, onClose])

  const progressPill =
    checklist.total > 0 ? (
      <span
        className={`tabular-nums inline-flex h-5 items-center rounded border px-1.5 text-[11px] font-medium ${
          checklist.checked === checklist.total
            ? "border-success-border bg-success-soft text-success"
            : "border-line bg-input text-fg-secondary"
        }`}
      >
        {strings.checks.checkedProgress(checklist.checked, checklist.total)}
      </span>
    ) : null

  return createPortal(
    <motion.div
      {...BACKDROP_MOTION}
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        if (!busy) {
          onClose()
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={check.title}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex shrink-0 items-start gap-2.5 border-b border-line px-5 py-3.5">
          <FlaskConical
            className={`mt-0.5 size-4 shrink-0 ${isOutstanding ? "text-warning" : "text-fg-muted"}`}
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <h2 className="min-w-0 truncate text-base font-semibold text-fg">{check.title}</h2>
            {isOutstanding ? (
              <span className="inline-flex h-5 shrink-0 items-center rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
                {strings.checks.needsTesting}
              </span>
            ) : (
              <CheckResultBadge result={summary.last_run?.result} />
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label={strings.actions.cancel}
            title={strings.actions.cancel}
            onClick={onClose}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {gatedTasks.length > 0 ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-warning-border bg-warning-soft/40 px-3 py-2">
              <span className="text-[11px] font-medium text-warning">
                {strings.checks.waitingTasksHeading}
              </span>
              <ul className="flex flex-col gap-1">
                {gatedTasks.map((task) => (
                  <li key={task.id} className="flex min-w-0 items-baseline gap-2 text-xs">
                    <TaskReference
                      as="button"
                      type="button"
                      taskId={task.id}
                      projectUid={projectUid}
                      onClick={() => {
                        onOpenTask?.(task.id)
                        if (!busy) {
                          onClose()
                        }
                      }}
                      className="shrink-0 font-mono whitespace-nowrap text-fg hover:underline"
                    >
                      <TaskId id={task.id} />
                    </TaskReference>
                    {task.title ? (
                      <span className="min-w-0 truncate text-fg-secondary">{task.title}</span>
                    ) : null}
                    {task.reviewSince ? (
                      <span className="tabular-nums ml-auto shrink-0 text-fg-muted">
                        {strings.checks.inReviewSince} {formatShortDate(task.reviewSince)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <CheckDetailsBody
            check={check}
            stepsContent={scratchSteps}
            onToggleStepsChecklist={checklist.total > 0 ? setScratchSteps : undefined}
            stepsHeaderExtra={progressPill}
            showLatestAgentRun
            collapsibleHistory
            onOpenTask={onOpenTask}
          />
        </div>

        <footer className="shrink-0 border-t border-line bg-surface px-5 py-3.5">
          <CheckRunForm
            variant="footer"
            projectUid={projectUid}
            checkId={check.id}
            gatedTaskIds={gatedTaskIds}
            otherOutstanding={otherOutstanding}
            uncheckedSteps={checklist.uncheckedTexts}
            onBusyChange={setBusy}
            onDone={onClose}
          />
        </footer>
      </motion.div>
    </motion.div>,
    document.body,
  )
}

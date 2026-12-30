import { useEffect, useState } from "react"
import { FlaskConical, X } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { CheckSummary } from "../bindings/CheckSummary"
import type { OtherOutstandingChecks } from "../checkRunActions"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { CheckEditorPane } from "./CheckEditorPane"
import { CheckHistoryList } from "./CheckHistoryList"
import { CheckRunnerPane } from "./CheckRunnerPane"
import { TaskId, TaskReference } from "./TaskReference"
import { SegmentedControl } from "./SegmentedControl"
import { DialogShell } from "./Dialog"

export interface RunCheckGatedTask {
  id: string
  title?: string
  reviewSince?: string | null
}

type ModalTab = "run" | "history" | "edit"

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
 * Focused runner modal launched from the Task Drawer (`TaskChecksSection`). Reuses the exact same
 * `CheckRunnerPane`, `CheckHistoryList`, and `CheckEditorPane` components as Option B's Split Inbox.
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
  const [tab, setTab] = useState<ModalTab>("run")
  const [busy, setBusy] = useState(false)
  // Out of the way while New Task is open for a follow-up; kept mounted to finish the run after it.
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const isOutstanding = gatedTaskIds.length > 0

  useEffect(() => {
    if (followUpOpen) {
      return
    }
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
  }, [busy, followUpOpen, onClose])

  return (
    <DialogShell
      label={check.title}
      className="max-h-[88vh]! w-full! max-w-3xl!"
      onDismiss={() => {
        if (!busy) {
          onClose()
        }
      }}
      hidden={followUpOpen}
    >
        <header className="flex shrink-0 flex-wrap items-start gap-2.5 border-b border-line px-5 py-3">
          <FlaskConical
            className={`mt-0.5 size-4 shrink-0 ${isOutstanding ? "text-warning" : "text-success"}`}
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 truncate text-sm font-semibold text-fg">{check.title}</h2>
              {isOutstanding ? (
                <span className="inline-flex h-5 shrink-0 items-center rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
                  {strings.checks.needsTesting}
                </span>
              ) : null}
            </div>
            {gatedTasks.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {gatedTasks.map((task) => (
                  <span key={task.id} className="inline-flex items-center gap-1.5">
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
                      className="shrink-0 rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-accent hover:underline"
                    >
                      <TaskId id={task.id} />
                    </TaskReference>
                    {task.reviewSince ? (
                      <span className="tabular-nums text-xs text-fg-muted">
                        {strings.checks.inReviewSince} {formatShortDate(task.reviewSince)}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <SegmentedControl
              label={strings.checks.viewLabel}
              hideLabel
              size="sm"
              options={[
                { value: "run", label: strings.checks.tabRun },
                { value: "history", label: `${strings.checks.tabHistory} (${check.runs.length})` },
                { value: "edit", label: strings.checks.tabEdit },
              ]}
              value={tab}
              onChange={setTab}
            />
            <Button
              disabled={busy}
              aria-label={strings.actions.cancel}
              tooltip={strings.actions.cancel}
              onClick={onClose}
              className="shrink-0"
              variant="ghost"
              size="icon-sm"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {tab === "run" ? (
          <CheckRunnerPane
            key={check.id}
            projectUid={projectUid}
            summary={summary}
            gatedTaskIds={gatedTaskIds}
            otherOutstanding={otherOutstanding}
            reviewSince={gatedTasks.map((task) => task.reviewSince)}
            onBusyChange={setBusy}
            onFollowUpOpenChange={setFollowUpOpen}
            onCancel={onClose}
            onDone={onClose}
          />
        ) : tab === "history" ? (
          <div className="koma-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
            <CheckHistoryList check={check} />
          </div>
        ) : (
          <CheckEditorPane
            key={`edit-${check.id}`}
            projectUid={projectUid}
            mode="edit"
            check={check}
            onCancel={() => setTab("run")}
            onSaved={() => setTab("run")}
          />
        )}
    </DialogShell>
  )
}

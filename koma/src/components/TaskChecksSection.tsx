import { useState } from "react"
import { FlaskConical, Play, X } from "lucide-react"
import { formatApiError, linkCheck } from "../api"
import type { TaskCheckStatus } from "../bindings/TaskCheckStatus"
import type { TaskRecord } from "../bindings/TaskRecord"
import { otherOutstandingChecksFromTaskChecks } from "../checkRunActions"
import { useCheckMutation, useChecks } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CheckResultBadge, CheckRunForm } from "./CheckRunForm"

/** Drawer section: the manual checks this task needs before Done, with Run, Link and Unlink. */
export function TaskChecksSection({
  record,
  checks,
}: {
  record: TaskRecord
  checks: ReadonlyArray<TaskCheckStatus>
}) {
  const { data: library = [] } = useChecks(record.project_uid)
  const mutation = useCheckMutation()
  const { pushToast } = useToast()
  const [running, setRunning] = useState<string | null>(null)
  const linkable = library.filter(
    (summary) => !checks.some((linked) => linked.check_id === summary.check.id),
  )

  const setLinked = (checkId: string, linked: boolean) =>
    void mutation
      .mutateAsync({ run: () => linkCheck(record.project_uid, checkId, record.task.id, linked) })
      .catch((error) =>
        pushToast({
          tone: "error",
          title: strings.checks.failedTitle,
          message: formatApiError(error),
        }),
      )

  if (checks.length === 0 && linkable.length === 0) {
    return null
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.checks.heading}
        </h2>
        {linkable.length > 0 ? (
          <select
            aria-label={strings.checks.linkCheck}
            value=""
            onChange={(event) => event.target.value && setLinked(event.target.value, true)}
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
          >
            <option value="">{strings.checks.linkCheck}</option>
            {linkable.map((summary) => (
              <option key={summary.check.id} value={summary.check.id}>
                {summary.check.title}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {checks.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
          {checks.map((check) => (
            <li key={check.check_id} className="flex flex-col gap-2 px-3 py-2">
              <div className="flex items-center gap-2">
                <FlaskConical
                  className={`size-3.5 shrink-0 ${check.outstanding ? "text-warning" : "text-fg-muted"}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-xs text-fg">{check.title}</span>
                {check.outstanding ? (
                  <span className="shrink-0 text-[11px] font-medium text-warning">
                    {strings.checks.needsTesting}
                  </span>
                ) : (
                  <CheckResultBadge result={check.last_run?.result} />
                )}
                <button
                  type="button"
                  onClick={() => setRunning(running === check.check_id ? null : check.check_id)}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  <Play className="size-3" aria-hidden="true" />
                  <span>{strings.checks.run}</span>
                </button>
                <button
                  type="button"
                  aria-label={strings.checks.unlink}
                  title={strings.checks.unlink}
                  onClick={() => setLinked(check.check_id, false)}
                  className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {running === check.check_id ? (
                <CheckRunForm
                  projectUid={record.project_uid}
                  checkId={check.check_id}
                  checkTitle={check.title}
                  gatedTaskIds={check.outstanding ? [record.task.id] : []}
                  otherOutstanding={
                    check.outstanding
                      ? otherOutstandingChecksFromTaskChecks(check.check_id, record.task.id, checks)
                      : undefined
                  }
                  onDone={() => setRunning(null)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

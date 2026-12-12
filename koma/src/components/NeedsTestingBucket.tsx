import type { ReactNode } from "react"
import { FlaskConical } from "lucide-react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useOutstandingChecks } from "../queries"
import { strings } from "../strings"
import { TaskId, TaskReference } from "./TaskReference"

/** Command Center bucket: checks waiting on a person, across projects, with the tasks they gate. */
export function NeedsTestingBucket({
  tasks,
  onSelectTask,
  title,
  projectUids,
  showWhenEmpty = false,
  headerPrefix,
  headerExtra,
  className = "",
}: {
  tasks: ReadonlyArray<TaskRecord>
  onSelectTask: (record: TaskRecord) => void
  title?: string
  projectUids?: ReadonlySet<string>
  showWhenEmpty?: boolean
  headerPrefix?: ReactNode
  headerExtra?: ReactNode
  className?: string
}) {
  const { data: outstanding = [] } = useOutstandingChecks()
  const filtered =
    projectUids && projectUids.size > 0
      ? outstanding.filter((item) => projectUids.has(item.project_uid))
      : outstanding

  if (filtered.length === 0 && !showWhenEmpty) {
    return null
  }
  const find = (projectUid: string, id: string) =>
    tasks.find(
      (t) => t.project_uid === projectUid && t.task.id.toLowerCase() === id.toLowerCase(),
    )
  return (
    <section
      className={`flex flex-col gap-2.5 rounded-xl border border-line bg-card p-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          {headerPrefix}
          <FlaskConical className="size-4 shrink-0 text-warning" aria-hidden="true" />
          <span className="truncate">{title ?? strings.checks.needsTestingHeading}</span>
        </h2>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-xs text-fg-secondary">
            {filtered.length}
          </span>
          {headerExtra}
        </div>
      </div>
      {filtered.length === 0 ? (
        <div className="flex flex-col gap-1 py-2 text-xs text-fg-muted">
          <p>{strings.checks.needsTestingEmpty}</p>
          <p>{strings.commandCenter.needsTestingCustomizeHint}</p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {filtered.map((item) => (
            <li
              key={`${item.project_uid}:${item.check_id}`}
              className="flex flex-wrap items-center gap-2 py-1.5 text-xs"
            >
              <span className="font-medium text-fg">{item.title}</span>
              <span className="text-fg-muted">{item.project_name}</span>
              {item.task_ids.map((id) => {
                const record = find(item.project_uid, id)
                return (
                  <TaskReference
                    key={id}
                    as="button"
                    type="button"
                    taskId={id}
                    projectUid={item.project_uid}
                    record={record}
                    onClick={() => record && onSelectTask(record)}
                    className="font-mono text-fg-secondary hover:underline"
                  >
                    <TaskId id={id} />
                  </TaskReference>
                )
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

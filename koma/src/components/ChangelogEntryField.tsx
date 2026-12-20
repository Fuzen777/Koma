import { useRef, useState } from "react"
import type { Task } from "../bindings/Task"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useAutoGrow } from "../useAutoGrow"

/** Created, updated and done dates with the project versions stamped on them. */
function TaskDates({ task }: { task: Task }) {
  const part = (label: string, date: string | null, version?: string) =>
    date ? (
      <span>
        {label} {formatShortDate(date)}
        {version ? <span className="font-mono"> · {version}</span> : null}
      </span>
    ) : null
  return (
    <p className="tabular-nums flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
      {part(strings.changelog.created, task.created_at, task.created_version)}
      {part(strings.changelog.updated, task.updated_at)}
      {part(strings.changelog.done, task.closed_at, task.done_version)}
    </p>
  )
}

/** Drawer section: the task's dates and versions, Changelog Entry (saved on blur), and inclusion flag. */
export function ChangelogEntryField({
  task,
  onSave,
  onToggleInclude,
}: {
  task: Task
  onSave: (entry: string | null) => void
  onToggleInclude?: (include: boolean) => void
}) {
  const stored = task.changelog_entry ?? ""
  const [draft, setDraft] = useState(stored)
  const [synced, setSynced] = useState(stored)
  if (synced !== stored) {
    setSynced(stored)
    setDraft(stored)
  }
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  useAutoGrow(textareaRef, draft)

  const commit = () => {
    const next = draft.trim()
    if (next !== stored) {
      onSave(next || null)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.changelog.entryLabel}
        </h2>
        {onToggleInclude && draft.trim().length > 0 ? (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
            <input
              type="checkbox"
              checked={task.include_in_changelog !== false}
              onChange={(event) => onToggleInclude(event.target.checked)}
              className="accent-accent"
            />
            <span>{strings.changelog.includeInChangelogLabel}</span>
          </label>
        ) : null}
      </div>
      <textarea
        ref={textareaRef}
        aria-label={strings.changelog.entryLabel}
        rows={2}
        value={draft}
        placeholder={strings.changelog.entryPlaceholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation()
            setDraft(stored)
          }
        }}
        className="resize-none overflow-hidden rounded-lg border border-line bg-input px-3 py-2 text-xs text-fg placeholder:text-fg-muted"
      />
      <TaskDates task={task} />
    </section>
  )
}

import { useRef, useState } from "react"
import { Shapes } from "lucide-react"
import type { Task } from "../bindings/Task"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useAutoGrow } from "../useAutoGrow"
import { ChangelogIconGlyph, IconPicker } from "./IconPicker"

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

/** Drawer section: the task's dates and versions, Changelog Entry (saved on blur), optional icon, and inclusion flag. */
export function ChangelogEntryField({
  task,
  onSave,
  onSelectIcon,
  onToggleInclude,
}: {
  task: Task
  onSave: (entry: string | null) => void
  onSelectIcon?: (icon: string | null) => void
  onToggleInclude?: (include: boolean) => void
}) {
  const stored = task.changelog_entry ?? ""
  const [draft, setDraft] = useState(stored)
  const [synced, setSynced] = useState(stored)
  const [iconPickerOpen, setIconPickerOpen] = useState(false)
  const iconButtonRef = useRef<HTMLButtonElement | null>(null)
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.changelog.entryLabel}
        </h2>
        <div className="flex items-center gap-3">
          {onSelectIcon ? (
            <>
              <button
                ref={iconButtonRef}
                type="button"
                aria-expanded={iconPickerOpen}
                aria-label={strings.changelog.chooseIcon}
                title={task.changelog_icon ?? strings.changelog.chooseIcon}
                onClick={() => setIconPickerOpen((prev) => !prev)}
                className="inline-flex h-6 items-center gap-1.5 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                {task.changelog_icon ? (
                  <>
                    <ChangelogIconGlyph name={task.changelog_icon} className="size-3.5" />
                    <span className="font-mono">{task.changelog_icon}</span>
                  </>
                ) : (
                  <>
                    <Shapes className="size-3.5 text-fg-muted" aria-hidden="true" />
                    <span>{strings.changelog.iconLabel}</span>
                  </>
                )}
              </button>
              {iconPickerOpen ? (
                <IconPicker
                  mode="changelog"
                  selected={task.changelog_icon}
                  anchorRef={iconButtonRef}
                  onPick={(icon) => {
                    setIconPickerOpen(false)
                    onSelectIcon(icon)
                  }}
                  onClose={() => setIconPickerOpen(false)}
                />
              ) : null}
            </>
          ) : null}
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

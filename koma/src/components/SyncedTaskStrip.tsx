import { useRef, useState } from "react"
import { ChevronDown, Link2 } from "lucide-react"
import { Button, PopoverPanel, ToggleSwitch } from "@fuzen/ui/react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { strings } from "../strings"
import { useSyncedActions } from "../syncedActions"
import { TaskId } from "./TaskReference"

const copy = strings.synced

/**
 * Under a synced task's header: how many tasks share it, and the switch that unlocks the shared
 * fields. Turns amber while they are unlocked.
 */
export function SyncedTaskStrip({
  record,
  templateId,
  tasks,
  editing,
  onEditingChange,
  onOpenTask,
  onUnlink,
}: {
  record: TaskRecord
  templateId: string
  /** Every task of the template, this one included. */
  tasks: ReadonlyArray<TaskRecord>
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onUnlink: () => void
}) {
  const syncedActions = useSyncedActions()
  const anchorRef = useRef<HTMLButtonElement | null>(null)
  const [isListOpen, setIsListOpen] = useState(false)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const others = tasks.filter((other) => other.internal_uid !== record.internal_uid)

  const closeList = () => {
    setIsListOpen(false)
    setConfirmUnlink(false)
  }

  return (
    <div
      className="koma-synced-strip flex items-center justify-between gap-3 text-xs"
      data-editing={editing}
    >
      <button
        ref={anchorRef}
        type="button"
        aria-expanded={isListOpen}
        aria-haspopup="dialog"
        onClick={() => (isListOpen ? closeList() : setIsListOpen(true))}
        className={`-mx-1.5 flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left hover:text-fg ${
          editing ? "text-fg" : "text-fg-secondary"
        }`}
      >
        <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
        <span role="status">
          {editing ? copy.editingNotice(tasks.length) : copy.sharedWith(others.length)}
        </span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </button>
      <div className="flex shrink-0 items-center gap-2 text-fg-secondary">
        <span aria-hidden="true">{copy.edit}</span>
        <ToggleSwitch
          checked={editing}
          ariaLabel={copy.editSharedFields}
          onChange={onEditingChange}
        />
      </div>

      <PopoverPanel
        open={isListOpen}
        onClose={closeList}
        anchorRef={anchorRef}
        label={copy.linkedTasks}
        align="start"
        width={340}
        autoFocus={false}
      >
        <div className="flex flex-col gap-2">
          {others.length > 0 ? (
            <ul className="koma-scroll flex max-h-64 flex-col overflow-y-auto">
              {others.map((other) => (
                <li key={other.internal_uid}>
                  <button
                    type="button"
                    onClick={() => {
                      closeList()
                      onOpenTask(other.task.id, other.project_uid)
                    }}
                    className="flex h-7 w-full items-center gap-2 rounded px-2 text-left text-xs hover:bg-hover"
                  >
                    <span className="w-20 shrink-0 font-mono text-fg-secondary">
                      <TaskId id={other.task.id} projectUid={other.project_uid} />
                    </span>
                    <span className="min-w-0 truncate text-fg">{other.project_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex items-center justify-end gap-2 border-t border-line pt-2">
            <Button
              size="sm"
              variant={confirmUnlink ? "danger" : "boxless"}
              tooltip={copy.unlinkHint}
              onBlur={() => setConfirmUnlink(false)}
              onClick={() => {
                if (!confirmUnlink) {
                  setConfirmUnlink(true)
                  return
                }
                closeList()
                onUnlink()
              }}
            >
              {confirmUnlink ? copy.confirmUnlink : copy.unlink}
            </Button>
            {syncedActions ? (
              <Button
                size="sm"
                onClick={() => {
                  closeList()
                  syncedActions.editTemplate(templateId)
                }}
              >
                {copy.openTemplate}
              </Button>
            ) : null}
          </div>
        </div>
      </PopoverPanel>
    </div>
  )
}

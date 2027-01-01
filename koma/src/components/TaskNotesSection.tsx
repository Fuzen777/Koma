import { useEffect, useRef, useState } from "react"
import { SectionHeading } from "@fuzen/ui/react"
import type { TaskRecord } from "../bindings/TaskRecord"
import { strings } from "../strings"
import { MarkdownEditor } from "./MarkdownEditor"

const SAVE_DELAY_MS = 600

/** A synced task's own notes, under the shared description. Saves by itself after a pause. */
export function TaskNotesSection({
  record,
  allTasks,
  onSave,
  onOpenTask,
}: {
  record: TaskRecord
  allTasks: ReadonlyArray<TaskRecord>
  onSave: (notes: string | null) => void
  onOpenTask: (idOrAlias: string) => void
}) {
  const stored = record.task.notes ?? ""
  const [draft, setDraft] = useState(stored)
  const [prevStored, setPrevStored] = useState(stored)
  // What is typed but not saved yet, with the save to run if the drawer closes first.
  const pendingRef = useRef<{ timer: number; save: () => void } | null>(null)

  if (stored !== prevStored) {
    setPrevStored(stored)
    if (draft === prevStored) {
      setDraft(stored)
    }
  }

  const flush = () => {
    const pending = pendingRef.current
    if (pending) {
      pendingRef.current = null
      window.clearTimeout(pending.timer)
      pending.save()
    }
  }

  useEffect(
    () => () => {
      const pending = pendingRef.current
      if (pending) {
        pendingRef.current = null
        window.clearTimeout(pending.timer)
        pending.save()
      }
    },
    [],
  )

  const handleChange = (next: string) => {
    setDraft(next)
    if (pendingRef.current) {
      window.clearTimeout(pendingRef.current.timer)
    }
    pendingRef.current = {
      timer: window.setTimeout(flush, SAVE_DELAY_MS),
      save: () => onSave(next.trim() ? next : null),
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <SectionHeading level={2} title={strings.synced.notesHeading} />
      <MarkdownEditor
        autoHeight
        rows={2}
        value={draft}
        onChange={handleChange}
        onBlur={flush}
        allTasks={allTasks}
        currentProjectUid={record.project_uid}
        onOpenTask={onOpenTask}
        ariaLabel={strings.synced.notesHeading}
        placeholder={strings.synced.notesPlaceholder}
      />
    </section>
  )
}

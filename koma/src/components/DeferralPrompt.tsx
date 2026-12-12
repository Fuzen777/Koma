import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { formatApiError } from "../api"
import type { TaskRecord } from "../bindings/TaskRecord"
import { onTaskParked } from "../deferral"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useAddDeferralNote, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { AutoGrowTextarea } from "./AutoGrowTextarea"
import { TaskId } from "./TaskReference"

/**
 * After the user parks a task anywhere in the app, asks why it was deferred and what would bring
 * it back. Both are optional and Skip leaves the task parked without a note.
 */
export function DeferralPrompt() {
  const [queue, setQueue] = useState<TaskRecord[]>([])

  useEffect(
    () =>
      onTaskParked((record) =>
        setQueue((previous) =>
          previous.some((queued) => queued.internal_uid === record.internal_uid)
            ? previous
            : [...previous, record],
        ),
      ),
    [],
  )

  const current = queue[0]
  return (
    <AnimatePresence>
      {current ? (
        <DeferralForm
          key={current.internal_uid}
          record={current}
          onDone={() => setQueue((previous) => previous.slice(1))}
        />
      ) : null}
    </AnimatePresence>
  )
}

function DeferralForm({ record, onDone }: { record: TaskRecord; onDone: () => void }) {
  const [whyDeferred, setWhyDeferred] = useState("")
  const [trigger, setTrigger] = useState("")
  const { data: settings } = useSettings()
  const addDeferralNote = useAddDeferralNote()
  const { pushToast } = useToast()
  const hasValue = whyDeferred.trim().length > 0 || trigger.trim().length > 0

  const save = () => {
    if (!hasValue) {
      onDone()
      return
    }
    addDeferralNote
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: record.project_uid,
        input: {
          why_deferred: whyDeferred.trim() || null,
          trigger: trigger.trim() || null,
          author: settings?.comment_author_name.trim() || strings.taskDrawer.authorHuman,
          author_type: "human",
        },
      })
      .then(onDone)
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.deferral.saveFailedTitle,
          message: formatApiError(error),
        }),
      )
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onDone()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onDone])

  const fieldClass =
    "koma-scroll w-full resize-y rounded-lg border border-line bg-input p-2.5 text-xs leading-relaxed text-fg placeholder:text-fg-muted"

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="presentation"
      onClick={onDone}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.form
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={strings.deferral.title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            save()
          }
        }}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex flex-col gap-1 border-b border-line px-5 py-4">
          <h2 className="text-sm font-semibold text-fg">{strings.deferral.title}</h2>
          <p className="truncate text-xs text-fg-secondary">
            <TaskId id={record.task.id} className="font-mono" /> {record.task.title}
          </p>
        </header>

        <div className="flex flex-col gap-3 px-5 py-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.deferral.whyDeferredLabel}
            </span>
            <AutoGrowTextarea
              autoFocus
              rows={2}
              value={whyDeferred}
              onChange={(event) => setWhyDeferred(event.target.value)}
              placeholder={strings.deferral.whyDeferredPlaceholder}
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.deferral.triggerLabel}
            </span>
            <AutoGrowTextarea
              rows={2}
              value={trigger}
              onChange={(event) => setTrigger(event.target.value)}
              placeholder={strings.deferral.triggerPlaceholder}
              className={fieldClass}
            />
          </label>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onDone}
            className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {strings.deferral.skip}
          </button>
          <button
            type="submit"
            disabled={!hasValue || addDeferralNote.isPending}
            className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {strings.deferral.save}
          </button>
        </footer>
      </motion.form>
    </motion.div>
  )
}

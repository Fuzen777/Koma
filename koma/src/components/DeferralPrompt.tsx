import { useId, useEffect, useState } from "react"
import { AnimatePresence } from "motion/react"
import { Button } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { TaskRecord } from "../bindings/TaskRecord"
import { onTaskParked } from "../deferral"
import { useAddDeferralNote, useSettings, useLinkableTasks } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { TaskId } from "./TaskReference"
import { Dialog } from "./Dialog"
import { MarkdownEditor } from "./MarkdownEditor"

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
  const formId = useId()
  const [whyDeferred, setWhyDeferred] = useState("")
  const [trigger, setTrigger] = useState("")
  const { data: settings } = useSettings()
  const { data: tasks = [] } = useLinkableTasks(record.project_uid)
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

  return (
    <Dialog
      title={strings.deferral.title}
      subtitle={<><TaskId id={record.task.id} className="font-mono" /> {record.task.title}</>}
      size="sm"
      onClose={onDone}
      closeOnEscape={false}
      footer={
        <>
          <Button
            onClick={onDone}
            variant="boxless"
          >
            {strings.deferral.skip}
          </Button>
          <Button
            type="submit"
              form={formId}
            disabled={!hasValue || addDeferralNote.isPending}
            variant="primary"
          >
            {strings.deferral.save}
          </Button>
        </>
      }
    >
      <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <div className="flex flex-col gap-3 ">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.deferral.whyDeferredLabel}
            </span>
            <MarkdownEditor
              autoFocus
              toolbar="selection"
              ariaLabel={strings.deferral.whyDeferredLabel}
              rows={2}
              value={whyDeferred}
              onChange={setWhyDeferred}
              onSubmitShortcut={save}
              allTasks={tasks}
              currentProjectUid={record.project_uid}
              placeholder={strings.deferral.whyDeferredPlaceholder}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.deferral.triggerLabel}
            </span>
            <MarkdownEditor
              toolbar="selection"
              ariaLabel={strings.deferral.triggerLabel}
              rows={2}
              value={trigger}
              onChange={setTrigger}
              onSubmitShortcut={save}
              allTasks={tasks}
              currentProjectUid={record.project_uid}
              placeholder={strings.deferral.triggerPlaceholder}
            />
          </div>
        </div>
        </form>
    </Dialog>
  )
}

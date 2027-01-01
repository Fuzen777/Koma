import { useState } from "react"
import { Check } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { SyncedLinkPreview } from "../bindings/SyncedLinkPreview"
import { strings } from "../strings"
import { Dialog } from "./Dialog"
import { TaskId, TaskReference } from "./TaskReference"

const copy = strings.synced

function ChangedText({ text, kind }: { text: string; kind: "removed" | "added" }) {
  const isRemoved = kind === "removed"
  return (
    <div
      className={`flex gap-2 px-3 py-1.5 text-xs leading-relaxed ${isRemoved ? "bg-danger-soft" : "bg-success-soft"}`}
    >
      <span aria-hidden="true" className={isRemoved ? "text-danger" : "text-success"}>
        {isRemoved ? "−" : "+"}
      </span>
      <span className="min-w-0 whitespace-pre-wrap break-words text-fg">{text}</span>
    </div>
  )
}

/** Shows what linking changes in existing tasks, and lets each keep its removed text as its notes. */
export function SyncedLinkDialog({
  previews,
  saving,
  onCancel,
  onConfirm,
}: {
  previews: ReadonlyArray<SyncedLinkPreview>
  saving: boolean
  onCancel: () => void
  /** Notes for each project whose task keeps its removed text. */
  onConfirm: (notes: Record<string, string>) => void
}) {
  const [discarded, setDiscarded] = useState<ReadonlyArray<string>>([])
  const notes = Object.fromEntries(
    previews
      .filter((preview) => preview.removed_text && !discarded.includes(preview.project_uid))
      .map((preview) => [preview.project_uid, preview.removed_text]),
  )
  const isChanged = (preview: SyncedLinkPreview) =>
    preview.changes.length > 0 || Boolean(preview.removed_text || preview.added_text)
  const sorted = [...previews].sort((a, b) => Number(isChanged(b)) - Number(isChanged(a)))

  return (
    <Dialog
      title={copy.linkDialogTitle(previews.length)}
      subtitle={copy.linkDialogHint}
      onClose={onCancel}
      footer={
        <>
          <Button variant="boxless" onClick={onCancel}>
            {strings.actions.cancel}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => onConfirm(notes)}>
            {copy.linkConfirm(previews.length)}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2">
        {sorted.map((preview) => (
          <li
            key={preview.project_uid}
            className="overflow-hidden rounded-lg border border-line"
          >
            <div className="flex items-center gap-2 bg-bg px-3 py-2 text-[13px]">
              <TaskReference
                taskId={preview.task_id}
                projectUid={preview.project_uid}
                className="font-mono text-xs text-fg-secondary"
              >
                <TaskId id={preview.task_id} projectUid={preview.project_uid} />
              </TaskReference>
              <span className="min-w-0 flex-1 truncate font-medium text-fg">
                {preview.project_name}
              </span>
              {preview.removed_text ? (
                <span data-tone="warning" className="fui-badge">
                  {copy.textRemoved}
                </span>
              ) : isChanged(preview) ? (
                <span data-tone="neutral" className="fui-badge">
                  {copy.changes}
                </span>
              ) : (
                <span data-tone="success" className="fui-badge">
                  <Check className="size-2.5" aria-hidden="true" />
                  {copy.sameText}
                </span>
              )}
            </div>
            {preview.changes.map((change) => (
              <p
                key={change.field}
                className="flex flex-wrap items-baseline gap-x-2 border-t border-line px-3 py-1.5 text-xs text-fg"
              >
                <span className="text-fg-muted">{copy.fields[change.field]}</span>
                <span className="text-fg-secondary line-through">{change.before || "–"}</span>
                <span aria-hidden="true" className="text-fg-muted">
                  →
                </span>
                <span>{change.after || "–"}</span>
              </p>
            ))}
            {preview.removed_text ? (
              <ChangedText text={preview.removed_text} kind="removed" />
            ) : null}
            {preview.added_text ? <ChangedText text={preview.added_text} kind="added" /> : null}
            {preview.removed_text ? (
              <label className="flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={!discarded.includes(preview.project_uid)}
                  onChange={(event) =>
                    setDiscarded((prev) =>
                      event.target.checked
                        ? prev.filter((uid) => uid !== preview.project_uid)
                        : [...prev, preview.project_uid],
                    )
                  }
                />
                <span>{copy.keepAsNotes}</span>
              </label>
            ) : null}
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

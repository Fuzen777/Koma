import { useState } from "react"
import { Copy, RotateCcw, Trash2 } from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import { deleteCheckTemplate, formatApiError, saveCheckTemplate } from "../api"
import type { CheckTemplate } from "../bindings/CheckTemplate"
import { normalizeCheckSections } from "../checkStructure"
import { useCheckTemplateMutation } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CheckSectionsEditor } from "./CheckSectionsEditor"

const copy = strings.templatesView

/** Edits a check template, new while its ID is empty. */
export function CheckTemplateEditorCard({
  template,
  projectUid,
  scopeName,
  usageCount,
  onSaved,
  onDeleted,
  onDuplicate,
}: {
  template: CheckTemplate
  /** The project it belongs to, or null when it is for all of them. */
  projectUid: string | null
  scopeName: string
  usageCount: number
  onSaved: (saved: CheckTemplate) => void
  onDeleted: () => void
  onDuplicate: (draft: CheckTemplate) => void
}) {
  const [name, setName] = useState(template.name)
  const [sections, setSections] = useState(() => structuredClone(template.sections))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const mutation = useCheckTemplateMutation()
  const { pushToast } = useToast()

  const isNew = template.id === ""
  const normalized = normalizeCheckSections(sections)
  const hasItems = normalized.main.length + normalized.sub.length > 0
  const isDirty =
    name !== template.name || JSON.stringify(sections) !== JSON.stringify(template.sections)
  const canSave = (isDirty || isNew) && name.trim() !== "" && hasItems && !mutation.isPending

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: copy.saveFailedTitle, message: formatApiError(error) })

  const handleSave = async () => {
    try {
      const saved = (await mutation.mutateAsync({
        run: () =>
          saveCheckTemplate(projectUid, { id: template.id, name, sections: normalized }),
      })) as CheckTemplate
      pushToast({ tone: "success", title: copy.savedToastTitle, message: saved.name })
      onSaved(saved)
    } catch (error) {
      fail(error)
    }
  }

  const handleDelete = async () => {
    if (!isNew) {
      if (!confirmDelete) {
        setConfirmDelete(true)
        return
      }
      try {
        await mutation.mutateAsync({ run: () => deleteCheckTemplate(projectUid, template.id) })
        pushToast({ tone: "info", title: copy.deletedToastTitle, message: template.name })
      } catch (error) {
        setConfirmDelete(false)
        fail(error)
        return
      }
    }
    onDeleted()
  }

  const footerNote = !hasItems
    ? strings.checks.editorNeedsItemHint
    : usageCount > 0
      ? copy.saveUpdatesChecks(usageCount)
      : isDirty || isNew
        ? copy.unsavedChangesNotice
        : ""

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-line bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-fg">{name || template.name}</h2>
          <p className="text-xs text-fg-muted">{scopeName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" onClick={() => onDuplicate({ id: "", name, sections })}>
            <Copy className="size-3" aria-hidden="true" />
            <span>{copy.duplicateTemplate}</span>
          </Button>
          <Button
            size="sm"
            variant={confirmDelete ? "danger" : "secondary"}
            tooltip={usageCount > 0 ? copy.deleteKeepsChecks : undefined}
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>{confirmDelete ? copy.confirmDelete : copy.deleteTemplate}</span>
          </Button>
        </div>
      </header>

      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{copy.templateName}</span>
          <Input
            autoFocus={isNew}
            value={name}
            placeholder={copy.checkTemplateNamePlaceholder}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <CheckSectionsEditor sections={sections} onChange={setSections} />
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3">
        <span className={`text-xs ${hasItems ? "text-fg-muted" : "text-warning"}`}>
          {footerNote}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="boxless"
            disabled={!isDirty}
            onClick={() => {
              setName(template.name)
              setSections(structuredClone(template.sections))
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{copy.discardChanges}</span>
          </Button>
          <Button
            variant="primary"
            disabled={!canSave}
            loading={mutation.isPending}
            onClick={() => void handleSave()}
          >
            {copy.saveTemplate}
          </Button>
        </div>
      </footer>
    </section>
  )
}

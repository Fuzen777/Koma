import { useId, useCallback, useEffect, useRef, useState } from "react"
import { Button, Input } from "@fuzen/ui/react"
import { cleanupUnusedProjectIcons, formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { projectSubprojects, subprojectIdFromName } from "../subprojects"
import { useToast } from "../toast"
import { IconPicker } from "./IconPicker"
import { SubprojectIcon } from "./ProjectIcon"
import { Dialog } from "./Dialog"

/**
 * Small dialog creating a subproject, or editing one's icon, name, and folder when `subproject`
 * is given. Saves straight into the project's configuration.
 */
export function SubprojectDialog({
  project,
  subproject = null,
  onClose,
  onSaved,
}: {
  project: ProjectSummary
  subproject?: SubprojectDef | null
  onClose: () => void
  onSaved?: (saved: SubprojectDef) => void
}) {
  const formId = useId()
  const [name, setName] = useState(subproject?.name ?? "")
  const [folder, setFolder] = useState(subproject?.folder ?? "")
  const [icon, setIcon] = useState<string | undefined>(subproject?.icon)
  const [pickerOpen, setPickerOpen] = useState(false)
  const iconButtonRef = useRef<HTMLButtonElement | null>(null)
  const didImportRef = useRef(false)
  const updateConfig = useUpdateProjectConfig()
  const { pushToast } = useToast()
  const isEditing = subproject !== null
  const canSave = name.trim().length > 0 && !updateConfig.isPending

  const closeWithoutSaving = useCallback(() => {
    if (didImportRef.current) {
      void cleanupUnusedProjectIcons(project.uid)
      didImportRef.current = false
    }
    onClose()
  }, [onClose, project.uid])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (pickerOpen) {
          return
        }
        event.preventDefault()
        closeWithoutSaving()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [closeWithoutSaving, pickerOpen])

  const save = () => {
    if (!canSave) {
      return
    }
    const existing = projectSubprojects(project.config)
    const changes = {
      name: name.trim(),
      folder: folder.trim() || undefined,
      icon: icon || undefined,
    }
    const saved: SubprojectDef = subproject
      ? { ...subproject, ...changes }
      : { id: subprojectIdFromName(changes.name, existing), ...changes }
    const subprojects = subproject
      ? existing.map((sub) => (sub.id === subproject.id ? saved : sub))
      : [...existing, saved]
    updateConfig
      .mutateAsync({ projectUid: project.uid, config: { ...project.config, subprojects } })
      .then(() => {
        didImportRef.current = false
        onSaved?.(saved)
        onClose()
      })
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.subprojectDialog.saveFailedTitle,
          message: formatApiError(error),
        }),
      )
  }

  const title = isEditing ? strings.subprojectDialog.editTitle : strings.subprojectDialog.createTitle
  return (
    <Dialog
      title={title}
      subtitle={project.name}
      size="sm"
      onClose={closeWithoutSaving}
      closeOnEscape={false}
      footer={
        <>
          <Button
            onClick={closeWithoutSaving}
            variant="boxless"
          >
            {strings.actions.cancel}
          </Button>
          <Button
            type="submit"
              form={formId}
            disabled={!canSave}
            variant="primary"
          >
            {isEditing ? strings.subprojectDialog.save : strings.subprojectDialog.create}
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
              {strings.subprojectDialog.iconLabel}
            </span>
            <div>
              <Button
                ref={iconButtonRef}
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((open) => !open)}
              >
                <SubprojectIcon
                  projectUid={project.uid}
                  subproject={{ icon, name }}
                  className="size-4"
                />
                <span>{strings.projectIdentity.chooseIcon}</span>
              </Button>
              {pickerOpen ? (
                <IconPicker
                  mode="project"
                  selected={icon}
                  anchorRef={iconButtonRef}
                  fileIconContext={{
                    projectUid: project.uid,
                    projectPath: project.path,
                    subprojectId: subproject?.id ?? (name.trim() ? subprojectIdFromName(name, projectSubprojects(project.config)) : "new"),
                    subprojectFolder: folder.trim() || null,
                  }}
                  onImportedExternalIcon={() => {
                    didImportRef.current = true
                  }}
                  onPick={(nextIcon) => {
                    setPickerOpen(false)
                    setIcon(nextIcon ?? undefined)
                  }}
                  onClose={() => setPickerOpen(false)}
                />
              ) : null}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.subprojectDialog.nameLabel}
            </span>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.subprojectDialog.folderLabel}
            </span>
            <Input
                            value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder={strings.subprojectDialog.folderPlaceholder}
              className="font-mono"
            />
            <span className="text-xs text-fg-muted">{strings.subprojectDialog.folderHint}</span>
          </label>
        </div>
        </form>
    </Dialog>
  )
}

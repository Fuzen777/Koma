import { useCallback, useEffect, useRef, useState } from "react"
import { motion } from "motion/react"
import { cleanupUnusedProjectIcons, formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { projectSubprojects, subprojectIdFromName } from "../subprojects"
import { useToast } from "../toast"
import { IconPicker } from "./IconPicker"
import { SubprojectIcon } from "./ProjectIcon"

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
  const fieldClass =
    "h-8 w-full rounded-lg border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="presentation"
      onClick={closeWithoutSaving}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.form
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
        className="flex w-full max-w-sm flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex flex-col gap-1 border-b border-line px-5 py-4">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          <p className="truncate text-xs text-fg-secondary">{project.name}</p>
        </header>

        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.subprojectDialog.iconLabel}
            </span>
            <div>
              <button
                ref={iconButtonRef}
                type="button"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((open) => !open)}
                className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg"
              >
                <SubprojectIcon
                  projectUid={project.uid}
                  subproject={{ icon, name }}
                  className="size-4"
                />
                <span>{strings.projectIdentity.chooseIcon}</span>
              </button>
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
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.subprojectDialog.folderLabel}
            </span>
            <input
              type="text"
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder={strings.subprojectDialog.folderPlaceholder}
              className={`${fieldClass} font-mono placeholder:font-sans`}
            />
            <span className="text-xs text-fg-muted">{strings.subprojectDialog.folderHint}</span>
          </label>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={closeWithoutSaving}
            className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {isEditing ? strings.subprojectDialog.save : strings.subprojectDialog.create}
          </button>
        </footer>
      </motion.form>
    </motion.div>
  )
}

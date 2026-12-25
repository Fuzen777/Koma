import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { FolderCheck, Trash2 } from "lucide-react"
import { formatApiError } from "../api"
import type { DeleteSubprojectResult } from "../bindings/DeleteSubprojectResult"
import type { DeleteSubprojectTasks } from "../bindings/DeleteSubprojectTasks"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useDeleteSubproject, useSubprojectDeletePreview } from "../queries"
import { strings } from "../strings"
import { activeSubprojects } from "../subprojects"
import { useToast } from "../toast"
import { SubprojectCombobox } from "./SubprojectControls"

type TaskHandlingChoice = "clear" | "move" | "delete"

/**
 * Shared confirmation dialog for deleting a subproject from either the Sidebar context menu
 * or Project Settings. Safely defaults to Move to No Subproject when tasks exist.
 */
export function DeleteSubprojectDialog({
  project,
  subproject,
  onClose,
  onDeleted,
}: {
  project: ProjectSummary
  subproject: SubprojectDef
  onClose: () => void
  onDeleted?: (result: DeleteSubprojectResult) => void
}) {
  const { data: preview, isLoading, isError, error: previewError } = useSubprojectDeletePreview(
    project.uid,
    subproject.id,
  )
  const deleteMutation = useDeleteSubproject()
  const { pushToast } = useToast()

  const otherSubprojects = activeSubprojects(project.config).filter(
    (candidate) => candidate.id.toLowerCase() !== subproject.id.toLowerCase(),
  )

  const [choice, setChoice] = useState<TaskHandlingChoice>("clear")
  const [moveTarget, setMoveTarget] = useState("")
  const [includeDone, setIncludeDone] = useState(false)
  const [deleteFiles, setDeleteFiles] = useState(false)

  const effectiveTarget =
    otherSubprojects.find((candidate) => candidate.id === moveTarget)?.id ??
    otherSubprojects[0]?.id ??
    ""

  const hasTasks = (preview?.total_tasks ?? 0) > 0
  const filesCount = preview
    ? preview.non_done_files_count + (includeDone ? preview.done_files_count : 0)
    : 0
  const willDeleteTasks = hasTasks && choice === "delete"
  const canSubmit =
    !isLoading &&
    !isError &&
    !deleteMutation.isPending &&
    (!hasTasks || choice !== "move" || effectiveTarget.length > 0)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  const handleConfirm = () => {
    if (!canSubmit) {
      return
    }
    let tasks: DeleteSubprojectTasks
    if (!hasTasks || choice === "clear") {
      tasks = { kind: "clear" }
    } else if (choice === "move") {
      tasks = { kind: "move", target: effectiveTarget }
    } else {
      tasks = {
        kind: "delete",
        include_done: includeDone,
        delete_files: filesCount > 0 && deleteFiles,
      }
    }

    deleteMutation
      .mutateAsync({
        projectUid: project.uid,
        input: { subproject_id: subproject.id, tasks },
      })
      .then((result) => {
        pushToast({
          tone: "info",
          title: strings.deleteSubprojectDialog.deletedToastTitle,
          message: subproject.name,
        })
        onDeleted?.(result)
        onClose()
      })
      .catch((err: unknown) => {
        pushToast({
          tone: "error",
          title: strings.deleteSubprojectDialog.deleteFailedTitle,
          message: formatApiError(err),
        })
      })
  }

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.form
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={strings.deleteSubprojectDialog.title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          handleConfirm()
        }}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex flex-col gap-1 border-b border-line px-5 py-4">
          <h2 className="text-sm font-semibold text-fg">
            {strings.deleteSubprojectDialog.title}
          </h2>
          <p className="truncate text-xs text-fg-secondary">
            {project.name} · {subproject.name}
          </p>
        </header>

        <div className="flex flex-col gap-3 px-5 py-4 text-xs text-fg">
          {isLoading ? (
            <p className="text-fg-secondary">{strings.deleteSubprojectDialog.loading}</p>
          ) : isError ? (
            <p className="text-danger">
              {strings.deleteSubprojectDialog.loadFailed} {formatApiError(previewError)}
            </p>
          ) : !hasTasks ? (
            <p className="text-fg-secondary">
              {strings.deleteSubprojectDialog.emptyConfirm(subproject.name)}
            </p>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-fg-secondary">
                <span>{strings.deleteSubprojectDialog.tasksHandlingLegend}</span>
                <span className="font-normal text-fg-muted">
                  {strings.deleteSubprojectDialog.tasksCountSummary(
                    preview?.open_tasks ?? 0,
                    preview?.parked_tasks ?? 0,
                    preview?.done_tasks ?? 0,
                  )}
                </span>
              </legend>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                  choice === "clear"
                    ? "border-line-strong bg-input"
                    : "border-line bg-card hover:bg-input"
                }`}
              >
                <input
                  type="radio"
                  name="subproject-delete-tasks"
                  checked={choice === "clear"}
                  onChange={() => setChoice("clear")}
                  className="mt-0.5"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium text-fg">
                    {strings.deleteSubprojectDialog.optionClear}
                  </span>
                  <span className="text-fg-muted">
                    {strings.deleteSubprojectDialog.optionClearHint}
                  </span>
                </span>
              </label>

              {otherSubprojects.length > 0 ? (
                <label
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                    choice === "move"
                      ? "border-line-strong bg-input"
                      : "border-line bg-card hover:bg-input"
                  }`}
                >
                  <input
                    type="radio"
                    name="subproject-delete-tasks"
                    checked={choice === "move"}
                    onChange={() => setChoice("move")}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="font-medium text-fg">
                      {strings.deleteSubprojectDialog.optionMove}
                    </span>
                    {choice === "move" ? (
                      <SubprojectCombobox
                        projectUid={project.uid}
                        subprojects={otherSubprojects}
                        value={effectiveTarget || null}
                        onChange={(next) => {
                          if (next) {
                            setMoveTarget(next)
                          }
                        }}
                        ariaLabel={strings.deleteSubprojectDialog.optionMoveTargetLabel}
                        placeholder={strings.subprojects.searchPlaceholder}
                        clearable={false}
                        inputClassName="h-7 rounded border border-line bg-bg text-xs text-fg"
                      />
                    ) : null}
                  </span>
                </label>
              ) : null}

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                  choice === "delete"
                    ? "border-danger-border bg-danger-soft"
                    : "border-line bg-card hover:bg-input"
                }`}
              >
                <input
                  type="radio"
                  name="subproject-delete-tasks"
                  checked={choice === "delete"}
                  onChange={() => setChoice("delete")}
                  className="mt-0.5"
                />
                <span className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 font-medium text-danger">
                    <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{strings.deleteSubprojectDialog.optionDelete}</span>
                  </span>
                  <span className="text-fg-secondary">
                    {includeDone
                      ? strings.deleteSubprojectDialog.optionDeleteAllHint
                      : strings.deleteSubprojectDialog.optionDeleteKeepDoneHint}
                  </span>

                  {choice === "delete" && (preview?.done_tasks ?? 0) > 0 ? (
                    <label className="mt-0.5 flex cursor-pointer items-center gap-2 text-fg">
                      <input
                        type="checkbox"
                        checked={includeDone}
                        onChange={(event) => setIncludeDone(event.target.checked)}
                      />
                      <span>
                        {strings.deleteSubprojectDialog.includeDoneLabel(preview?.done_tasks ?? 0)}
                      </span>
                    </label>
                  ) : null}

                  {choice === "delete" && filesCount > 0 ? (
                    <label className="flex cursor-pointer items-center gap-2 text-fg">
                      <input
                        type="checkbox"
                        checked={deleteFiles}
                        onChange={(event) => setDeleteFiles(event.target.checked)}
                      />
                      <span>{strings.deleteSubprojectDialog.deleteFilesLabel(filesCount)}</span>
                    </label>
                  ) : null}
                </span>
              </label>
            </fieldset>
          )}

          {subproject.folder ? (
            <p className="flex items-start gap-2 rounded-lg border border-line bg-card px-3 py-2 text-fg-secondary">
              <FolderCheck className="mt-0.5 size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              <span>{strings.deleteSubprojectDialog.folderSafeNote(subproject.folder)}</span>
            </p>
          ) : null}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="h-8 rounded-lg bg-danger-fill px-3.5 text-xs font-medium text-on-danger transition-colors hover:bg-danger-fill-hover disabled:opacity-50"
          >
            {willDeleteTasks
              ? strings.deleteSubprojectDialog.confirmDeleteWithTasks
              : strings.deleteSubprojectDialog.confirmDelete}
          </button>
        </footer>
      </motion.form>
    </motion.div>
  )
}

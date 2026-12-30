import { useId, useEffect, useState } from "react"
import { FolderCheck, Trash2 } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { DeleteSubprojectResult } from "../bindings/DeleteSubprojectResult"
import type { DeleteSubprojectTasks } from "../bindings/DeleteSubprojectTasks"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { useDeleteSubproject, useSubprojectDeletePreview } from "../queries"
import { strings } from "../strings"
import { activeSubprojects } from "../subprojects"
import { useToast } from "../toast"
import { SubprojectCombobox } from "./SubprojectControls"
import { Dialog } from "./Dialog"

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
  const formId = useId()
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
    <Dialog
      title={strings.deleteSubprojectDialog.title}
      subtitle={`${project.name} · ${subproject.name}`}
      size="sm"
      onClose={onClose}
      closeOnEscape={false}
      footer={
        <>
          <Button
            onClick={onClose}
            variant="boxless"
          >
            {strings.actions.cancel}
          </Button>
          <Button
            type="submit"
              form={formId}
            disabled={!canSubmit}
            variant="danger"
          >
            {willDeleteTasks
              ? strings.deleteSubprojectDialog.confirmDeleteWithTasks
              : strings.deleteSubprojectDialog.confirmDelete}
          </Button>
        </>
      }
    >
      <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault()
            handleConfirm()
          }}
        >
          <div className="flex flex-col gap-3 text-xs text-fg">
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
        </form>
    </Dialog>
  )
}

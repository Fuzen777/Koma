import { useEffect, useRef, useState } from "react"
import { AlertTriangle, ExternalLink, FilePlus, FileText, FolderOpen, Link2, X } from "lucide-react"
import {
  addTaskFile,
  formatApiError,
  openTaskFile,
  pickFile,
  relinkTaskFile,
  removeTaskFile,
  revealTaskFile,
} from "../api"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
import type { TaskRecord } from "../bindings/TaskRecord"
import { useTaskFileMutation } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { filesFromPaste, pendingFromFiles } from "../pastedFiles"
import { PasteFileButton } from "./PasteFileButton"

const fileName = (path: string) => path.split("/").pop() ?? path

/** Drawer section listing a task's linked files: open, reveal, unlink, relink, link or create. */
export function TaskFilesSection({
  record,
  files,
  projectPath,
}: {
  record: TaskRecord
  files: ReadonlyArray<ResolvedTaskFile>
  projectPath: string | undefined
}) {
  const [newFileName, setNewFileName] = useState<string | null>(null)
  const mutation = useTaskFileMutation()
  const { pushToast } = useToast()
  const taskId = record.task.id
  const projectUid = record.project_uid

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.taskFiles.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const change = (runChange: () => Promise<TaskRecord>) =>
    run(() => mutation.mutateAsync({ run: runChange }))

  const linkExisting = () =>
    run(async () => {
      const picked = await pickFile(strings.taskFiles.linkDialogTitle, projectPath)
      if (picked) {
        await mutation.mutateAsync({
          run: () => addTaskFile(taskId, projectUid, { path: picked }),
        })
      }
    })

  const relink = (file: ResolvedTaskFile) =>
    run(async () => {
      const picked = await pickFile(strings.taskFiles.relinkDialogTitle, projectPath)
      if (picked) {
        await mutation.mutateAsync({
          run: () => relinkTaskFile(taskId, projectUid, file.path, picked),
        })
      }
    })

  /** Saves pasted files in the task's own folder and links them. */
  const attachPasted = (pasted: File[]) =>
    run(async () => {
      for (const pending of await pendingFromFiles(pasted)) {
        await mutation.mutateAsync({ run: () => addTaskFile(taskId, projectUid, pending.input) })
      }
    })

  // Ctrl+V anywhere in the open task (a description included) attaches pasted files; text pastes
  // as usual. A dialog above that handles the paste itself marks it handled first.
  const attachPastedRef = useRef(attachPasted)
  useEffect(() => {
    attachPastedRef.current = attachPasted
  })
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const pasted = filesFromPaste(event.clipboardData)
      if (!event.defaultPrevented && pasted.length > 0) {
        event.preventDefault()
        void attachPastedRef.current(pasted)
      }
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [])

  const createFile = () => {
    const name = newFileName?.trim()
    setNewFileName(null)
    if (name) {
      void change(() => addTaskFile(taskId, projectUid, { new_file: name }))
    }
  }

  const iconButton =
    "flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.taskFiles.heading}
        </h2>
        <div className="flex items-center gap-1.5">
          <PasteFileButton
            onFiles={(pasted) => void attachPasted(pasted)}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          />
          <button
            type="button"
            onClick={() => void linkExisting()}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            <span>{strings.taskFiles.linkFile}</span>
          </button>
          <button
            type="button"
            onClick={() => setNewFileName("")}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <FilePlus className="size-3.5" aria-hidden="true" />
            <span>{strings.taskFiles.newFile}</span>
          </button>
        </div>
      </div>

      {newFileName !== null ? (
        <div className="flex flex-col gap-1">
          <input
            type="text"
            autoFocus
            aria-label={strings.taskFiles.newFileNameLabel}
            value={newFileName}
            placeholder={strings.taskFiles.newFilePlaceholder}
            onChange={(event) => setNewFileName(event.target.value)}
            onBlur={() => setNewFileName(null)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                createFile()
              } else if (event.key === "Escape") {
                event.stopPropagation()
                setNewFileName(null)
              }
            }}
            className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:font-sans placeholder:text-fg-muted"
          />
          <span className="text-xs text-fg-muted">{strings.taskFiles.newFileHint}</span>
        </div>
      ) : null}

      {files.length === 0 ? (
        <p className="text-xs text-fg-muted">{strings.taskFiles.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
          {files.map((file) => (
            <li key={file.path} className="flex items-center gap-2 px-3 py-2">
              <FileText
                className={`size-4 shrink-0 ${file.exists ? "text-fg-muted" : "text-warning"}`}
                aria-hidden="true"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                {file.exists ? (
                  <button
                    type="button"
                    onClick={() => void run(() => openTaskFile(taskId, projectUid, file.path))}
                    className="truncate text-left text-[13px] font-medium text-fg hover:underline"
                  >
                    {file.title ?? fileName(file.path)}
                  </button>
                ) : (
                  <span className="truncate text-[13px] font-medium text-fg-secondary">
                    {file.title ?? fileName(file.path)}
                  </span>
                )}
                <span
                  title={file.absolute_path}
                  className="truncate font-mono text-xs text-fg-muted select-text"
                >
                  {file.path}
                </span>
              </div>
              {file.exists ? (
                <>
                  <button
                    type="button"
                    aria-label={strings.taskFiles.open}
                    title={strings.taskFiles.open}
                    onClick={() => void run(() => openTaskFile(taskId, projectUid, file.path))}
                    className={iconButton}
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={strings.taskFiles.reveal}
                    title={strings.taskFiles.reveal}
                    onClick={() => void run(() => revealTaskFile(taskId, projectUid, file.path))}
                    className={iconButton}
                  >
                    <FolderOpen className="size-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
                    <AlertTriangle className="size-2.5" aria-hidden="true" />
                    <span>{strings.taskFiles.missing}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void relink(file)}
                    className="inline-flex h-6 shrink-0 items-center rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  >
                    {strings.taskFiles.relink}
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label={strings.taskFiles.remove}
                title={strings.taskFiles.remove}
                onClick={() => void change(() => removeTaskFile(taskId, projectUid, file.path))}
                className={iconButton}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

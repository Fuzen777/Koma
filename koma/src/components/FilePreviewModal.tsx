import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useQuery } from "@tanstack/react-query"
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileWarning,
  FolderOpen,
  WrapText,
  X,
} from "lucide-react"
import { Button, CopyButton } from "@fuzen/ui/react"
import { formatApiError, readTaskFilePreview } from "../api"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
import type { TaskFilePreview } from "../bindings/TaskFilePreview"
import { base64ToBlobUrl, fileNameFromPath, formatFileSize } from "../filePreview"
import { strings } from "../strings"
import { useToast } from "../toast"
import { MarkdownBody } from "./MarkdownBody"
import { SegmentedControl } from "./SegmentedControl"
import { DialogShell } from "./Dialog"

interface FilePreviewModalProps {
  taskId: string
  projectUid: string | null
  files: ReadonlyArray<ResolvedTaskFile>
  activePath: string
  onSelectPath: (path: string) => void
  onClose: () => void
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onOpenTask: (idOrAlias: string) => void
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable
}

function CodePreview({ text, wordWrap }: { text: string; wordWrap: boolean }) {
  const lines = useMemo(() => text.split(/\r?\n/), [text])
  const gutterWidthCh = Math.max(2, String(lines.length).length)

  return (
    <div className="h-full w-full overflow-auto bg-card font-mono text-xs leading-5 text-fg select-text">
      <div className="min-w-full py-3">
        {lines.map((line, index) => (
          <div key={index} className="flex items-start px-3 hover:bg-input">
            <span
              aria-hidden="true"
              style={{ width: `${gutterWidthCh}ch` }}
              className="mr-4 shrink-0 text-right tabular-nums text-fg-muted select-none"
            >
              {index + 1}
            </span>
            <span
              className={`min-w-0 flex-1 ${
                wordWrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"
              }`}
            >
              {line.length > 0 ? line : "\u00A0"}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function PdfPreviewFrame({ dataBase64, fileName }: { dataBase64: string; fileName: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const url = base64ToBlobUrl(dataBase64, "application/pdf")
    queueMicrotask(() => {
      if (!cancelled) {
        setBlobUrl(url)
      }
    })
    return () => {
      cancelled = true
      URL.revokeObjectURL(url)
    }
  }, [dataBase64])

  if (!blobUrl) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-fg-muted">
        {strings.filePreview.loading}
      </div>
    )
  }

  return (
    <iframe
      src={blobUrl}
      title={`${strings.filePreview.pdfFrameTitle}: ${fileName}`}
      className="h-full w-full border-0 bg-bg"
    />
  )
}

function FallbackState({
  title,
  body,
  fileName,
  sizeBytes,
  onOpen,
  onReveal,
}: {
  title: string
  body: string
  fileName: string
  sizeBytes: number
  onOpen: () => void
  onReveal: () => void
}) {
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-line bg-card p-6 text-center">
        <div className="flex size-10 items-center justify-center rounded-full border border-warning-border bg-warning-soft text-warning">
          <FileWarning className="size-5" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <p className="font-mono text-xs text-fg-muted">
            {fileName} · {formatFileSize(sizeBytes)}
          </p>
          <p className="pt-1 text-xs text-fg-secondary">{body}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button
            onClick={onOpen}
            variant="primary"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
            <span>{strings.filePreview.openInDefaultApp}</span>
          </Button>
          <Button
            onClick={onReveal}
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{strings.filePreview.revealInExplorer}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}

function PreviewBody({
  preview,
  imageFit,
  showSource,
  wordWrap,
  onOpen,
  onReveal,
  onClose,
  onOpenTask,
}: {
  preview: TaskFilePreview
  imageFit: boolean
  showSource: boolean
  wordWrap: boolean
  onOpen: () => void
  onReveal: () => void
  onClose: () => void
  onOpenTask: (idOrAlias: string) => void
}) {
  if (preview.kind === "image") {
    const src = `data:${preview.mime_type};base64,${preview.data_base64 ?? ""}`
    return imageFit ? (
      <div className="flex h-full w-full items-center justify-center overflow-hidden bg-card p-4">
        <img
          src={src}
          alt={preview.file_name}
          className="max-h-full max-w-full rounded object-contain"
        />
      </div>
    ) : (
      <div className="h-full w-full overflow-auto bg-card p-4">
        <img src={src} alt={preview.file_name} className="max-w-none rounded" />
      </div>
    )
  }

  if (preview.kind === "markdown") {
    if (showSource) {
      return <CodePreview text={preview.text ?? ""} wordWrap={wordWrap} />
    }
    return (
      <div className="h-full w-full overflow-auto bg-bg p-6 select-text">
        <div className="mx-auto max-w-3xl">
          <MarkdownBody
            content={preview.text ?? ""}
            onOpenTask={(id) => {
              onClose()
              onOpenTask(id)
            }}
          />
        </div>
      </div>
    )
  }

  if (preview.kind === "text") {
    return <CodePreview text={preview.text ?? ""} wordWrap={wordWrap} />
  }

  if (preview.kind === "pdf") {
    return <PdfPreviewFrame dataBase64={preview.data_base64 ?? ""} fileName={preview.file_name} />
  }

  if (preview.kind === "html") {
    if (showSource) {
      return <CodePreview text={preview.text ?? ""} wordWrap={wordWrap} />
    }
    return (
      <div className="flex h-full w-full flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-1.5 text-xs text-fg-muted">
          <span>{strings.filePreview.sandboxNotice}</span>
        </div>
        {/* Strictly omit allow-same-origin and allow-top-navigation so mockups cannot reach Tauri IPC or app state. */}
        <iframe
          sandbox="allow-scripts"
          srcDoc={preview.text ?? ""}
          title={`${strings.filePreview.htmlFrameTitle}: ${preview.file_name}`}
          className="min-h-0 w-full flex-1 border-0 bg-bg"
        />
      </div>
    )
  }

  if (preview.kind === "oversized") {
    return (
      <FallbackState
        title={strings.filePreview.oversizedTitle}
        body={strings.filePreview.oversizedBody}
        fileName={preview.file_name}
        sizeBytes={preview.size_bytes}
        onOpen={onOpen}
        onReveal={onReveal}
      />
    )
  }

  return (
    <FallbackState
      title={strings.filePreview.unsupportedTitle}
      body={strings.filePreview.unsupportedBody}
      fileName={preview.file_name}
      sizeBytes={preview.size_bytes}
      onOpen={onOpen}
      onReveal={onReveal}
    />
  )
}

function FilePreviewModalContent({
  taskId,
  projectUid,
  files,
  activeFile,
  activeIndex,
  onSelectPath,
  onClose,
  onOpen,
  onReveal,
  onOpenTask,
}: {
  taskId: string
  projectUid: string | null
  files: ReadonlyArray<ResolvedTaskFile>
  activeFile: ResolvedTaskFile
  activeIndex: number
  onSelectPath: (path: string) => void
  onClose: () => void
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onOpenTask: (idOrAlias: string) => void
}) {
  const [imageFit, setImageFit] = useState(true)
  const [showSource, setShowSource] = useState(false)
  const [wordWrap, setWordWrap] = useState(true)
  const { pushToast } = useToast()

  const { data: preview, isLoading, isError, error } = useQuery({
    queryKey: ["taskFilePreview", taskId, projectUid, activeFile.path],
    queryFn: () => readTaskFilePreview(taskId, projectUid, activeFile.path),
    staleTime: 0,
  })

  const canCycle = files.length > 1 && activeIndex >= 0
  const displayName = activeFile.title ?? fileNameFromPath(activeFile.path)

  const handleCopy = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(preview?.text ?? "")
      return true
    } catch (copyError) {
      pushToast({
        tone: "error",
        title: strings.filePreview.copyFailedTitle,
        message: formatApiError(copyError),
      })
      return false
    }
  }

  const showWrapToggle =
    preview?.kind === "text" ||
    ((preview?.kind === "markdown" || preview?.kind === "html") && showSource)

  return (
    <DialogShell
      label={`${strings.filePreview.dialogLabel}: ${displayName}`}
      className="h-[85vh]! w-full! max-w-5xl!"
      onDismiss={onClose}
    >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-fg">{displayName}</h2>
              {preview ? (
                <span className="shrink-0 rounded border border-line bg-input px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-secondary">
                  {formatFileSize(preview.size_bytes)}
                </span>
              ) : null}
            </div>
            <span
              data-tooltip={activeFile.absolute_path}
              className="truncate font-mono text-xs text-fg-muted select-text"
            >
              {activeFile.path}
            </span>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {canCycle ? (
              <div className="mr-1 flex items-center gap-0.5 rounded-lg border border-line bg-input p-0.5">
                <Button
                  aria-label={strings.filePreview.previousFile}
                  tooltip={strings.filePreview.previousFile}
                  onClick={() =>
                    onSelectPath(files[(activeIndex - 1 + files.length) % files.length].path)
                  }
                  variant="ghost"
                  size="icon-sm"
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                </Button>
                <span className="px-1.5 font-mono text-xs tabular-nums text-fg-secondary">
                  {activeIndex + 1} / {files.length}
                </span>
                <Button
                  aria-label={strings.filePreview.nextFile}
                  tooltip={strings.filePreview.nextFile}
                  onClick={() => onSelectPath(files[(activeIndex + 1) % files.length].path)}
                  variant="ghost"
                  size="icon-sm"
                >
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}

            {preview?.kind === "image" ? (
              <SegmentedControl
                label={strings.filePreview.viewLabel}
                hideLabel
                size="sm"
                options={[
                  { value: "true", label: strings.filePreview.fitToView },
                  { value: "false", label: strings.filePreview.actualSize },
                ]}
                value={String(imageFit) as "true" | "false"}
                onChange={(next) => setImageFit(next === "true")}
              />
            ) : null}

            {preview?.kind === "markdown" || preview?.kind === "html" ? (
              <SegmentedControl
                label={strings.filePreview.viewLabel}
                hideLabel
                size="sm"
                options={[
                  { value: "false", label: strings.filePreview.rendered },
                  { value: "true", label: strings.filePreview.source },
                ]}
                value={String(showSource) as "true" | "false"}
                onChange={(next) => setShowSource(next === "true")}
              />
            ) : null}

            {showWrapToggle ? (
              <Button
                onClick={() => setWordWrap((prev) => !prev)}
                size="sm"
                active={wordWrap}
              >
                <WrapText className="size-3.5" aria-hidden="true" />
                <span>{strings.filePreview.wordWrap}</span>
              </Button>
            ) : null}

            {preview?.text ? (
              <CopyButton
                size="sm"
                onCopy={handleCopy}
                label={strings.filePreview.copyContent}
                copiedLabel={strings.filePreview.copiedContent}
              />
            ) : null}

            <Button
              aria-label={strings.filePreview.openInDefaultApp}
              tooltip={strings.filePreview.openInDefaultApp}
              onClick={() => onOpen(activeFile.path)}
              variant="ghost"
              size="icon-sm"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              aria-label={strings.filePreview.revealInExplorer}
              tooltip={strings.filePreview.revealInExplorer}
              onClick={() => onReveal(activeFile.path)}
              variant="ghost"
              size="icon-sm"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              aria-label={strings.filePreview.closePreview}
              tooltip={strings.filePreview.closePreview}
              onClick={onClose}
              variant="ghost"
              size="icon-sm"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {preview?.truncated ? (
          <div className="flex items-center justify-between gap-2 border-b border-warning-border bg-warning-soft px-4 py-1.5 text-xs text-warning">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{strings.filePreview.truncatedNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => onOpen(activeFile.path)}
              className="shrink-0 font-medium underline hover:opacity-80"
            >
              {strings.filePreview.openInDefaultApp}
            </button>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-hidden">
          {isLoading ? (
            <div className="flex h-full items-center justify-center p-6 text-xs text-fg-muted">
              {strings.filePreview.loading}
            </div>
          ) : isError || !preview ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-danger">
              <span>{strings.filePreview.loadFailed}</span>
              {error ? <span className="text-fg-muted">{formatApiError(error)}</span> : null}
            </div>
          ) : (
            <PreviewBody
              preview={preview}
              imageFit={imageFit}
              showSource={showSource}
              wordWrap={wordWrap}
              onOpen={() => onOpen(activeFile.path)}
              onReveal={() => onReveal(activeFile.path)}
              onClose={onClose}
              onOpenTask={onOpenTask}
            />
          )}
        </div>
    </DialogShell>
  )
}

/**
 * Centered read-only preview modal for linked task files (images, Markdown, code/text, PDF,
 * sandboxed HTML mockups, and unsupported/oversized fallbacks).
 */
export function FilePreviewModal({
  taskId,
  projectUid,
  files,
  activePath,
  onSelectPath,
  onClose,
  onOpen,
  onReveal,
  onOpenTask,
}: FilePreviewModalProps) {
  const activeIndex = useMemo(
    () =>
      files.findIndex(
        (file) => file.path.replaceAll("\\", "/").toLowerCase() === activePath.replaceAll("\\", "/").toLowerCase(),
      ),
    [files, activePath],
  )

  const activeFile = activeIndex >= 0 ? files[activeIndex] : undefined

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (files.length <= 1 || activeIndex < 0 || isEditableElement(event.target)) {
        return
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        event.stopPropagation()
        onSelectPath(files[(activeIndex - 1 + files.length) % files.length].path)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        event.stopPropagation()
        onSelectPath(files[(activeIndex + 1) % files.length].path)
      }
    }
    window.addEventListener("keydown", onKeyDown, { capture: true })
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true })
  }, [activeIndex, files, onClose, onSelectPath])

  if (!activeFile) {
    return null
  }

  return createPortal(
    <FilePreviewModalContent
      key={activeFile.path}
      taskId={taskId}
      projectUid={projectUid}
      files={files}
      activeFile={activeFile}
      activeIndex={activeIndex}
      onSelectPath={onSelectPath}
      onClose={onClose}
      onOpen={onOpen}
      onReveal={onReveal}
      onOpenTask={onOpenTask}
    />,
    document.body,
  )
}

import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useQuery } from "@tanstack/react-query"
import { motion } from "motion/react"
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileWarning,
  FolderOpen,
  Maximize2,
  Minimize2,
  WrapText,
  X,
} from "lucide-react"
import { formatApiError, readTaskFilePreview } from "../api"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
import type { TaskFilePreview } from "../bindings/TaskFilePreview"
import { base64ToBlobUrl, fileNameFromPath, formatFileSize } from "../filePreview"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { strings } from "../strings"
import { useToast } from "../toast"
import { MarkdownBody } from "./MarkdownBody"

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
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
            <span>{strings.filePreview.openInDefaultApp}</span>
          </button>
          <button
            type="button"
            onClick={onReveal}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{strings.filePreview.revealInExplorer}</span>
          </button>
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
        <div className="flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-1.5 text-[11px] text-fg-muted">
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
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const { pushToast } = useToast()

  const { data: preview, isLoading, isError, error } = useQuery({
    queryKey: ["taskFilePreview", taskId, projectUid, activeFile.path],
    queryFn: () => readTaskFilePreview(taskId, projectUid, activeFile.path),
    staleTime: 0,
  })

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const canCycle = files.length > 1 && activeIndex >= 0
  const displayName = activeFile.title ?? fileNameFromPath(activeFile.path)

  const handleCopy = async () => {
    const content = preview?.text
    if (!content) {
      return
    }
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1600)
    } catch (copyError) {
      pushToast({
        tone: "error",
        title: strings.filePreview.copyFailedTitle,
        message: formatApiError(copyError),
      })
    }
  }

  const segmentBtn = (active: boolean) =>
    `inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-colors ${
      active ? "bg-bg text-fg shadow-xs" : "text-fg-secondary hover:text-fg"
    }`

  const iconBtn =
    "flex size-7 shrink-0 items-center justify-center rounded text-fg-secondary transition-colors hover:bg-input hover:text-fg disabled:opacity-40"

  const showWrapToggle =
    preview?.kind === "text" ||
    ((preview?.kind === "markdown" || preview?.kind === "html") && showSource)

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={`${strings.filePreview.dialogLabel}: ${displayName}`}
        onClick={(event) => event.stopPropagation()}
        className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-fg">{displayName}</h2>
              {preview ? (
                <span className="shrink-0 rounded border border-line bg-input px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg-secondary">
                  {formatFileSize(preview.size_bytes)}
                </span>
              ) : null}
            </div>
            <span
              title={activeFile.absolute_path}
              className="truncate font-mono text-[11px] text-fg-muted select-text"
            >
              {activeFile.path}
            </span>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {canCycle ? (
              <div className="mr-1 flex items-center gap-0.5 rounded-lg border border-line bg-input p-0.5">
                <button
                  type="button"
                  aria-label={strings.filePreview.previousFile}
                  title={strings.filePreview.previousFile}
                  onClick={() =>
                    onSelectPath(files[(activeIndex - 1 + files.length) % files.length].path)
                  }
                  className={iconBtn}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                </button>
                <span className="px-1.5 font-mono text-[11px] tabular-nums text-fg-secondary">
                  {activeIndex + 1} / {files.length}
                </span>
                <button
                  type="button"
                  aria-label={strings.filePreview.nextFile}
                  title={strings.filePreview.nextFile}
                  onClick={() => onSelectPath(files[(activeIndex + 1) % files.length].path)}
                  className={iconBtn}
                >
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {preview?.kind === "image" ? (
              <div className="flex items-center rounded-lg border border-line bg-input p-0.5">
                <button
                  type="button"
                  onClick={() => setImageFit(true)}
                  className={segmentBtn(imageFit)}
                >
                  <Minimize2 className="size-3" aria-hidden="true" />
                  <span>{strings.filePreview.fitToView}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImageFit(false)}
                  className={segmentBtn(!imageFit)}
                >
                  <Maximize2 className="size-3" aria-hidden="true" />
                  <span>{strings.filePreview.actualSize}</span>
                </button>
              </div>
            ) : null}

            {preview?.kind === "markdown" || preview?.kind === "html" ? (
              <div className="flex items-center rounded-lg border border-line bg-input p-0.5">
                <button
                  type="button"
                  onClick={() => setShowSource(false)}
                  className={segmentBtn(!showSource)}
                >
                  <Eye className="size-3" aria-hidden="true" />
                  <span>{strings.filePreview.rendered}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSource(true)}
                  className={segmentBtn(showSource)}
                >
                  <Code2 className="size-3" aria-hidden="true" />
                  <span>{strings.filePreview.source}</span>
                </button>
              </div>
            ) : null}

            {showWrapToggle ? (
              <button
                type="button"
                aria-pressed={wordWrap}
                onClick={() => setWordWrap((prev) => !prev)}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
                  wordWrap
                    ? "border-accent-border bg-accent-soft text-accent"
                    : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                }`}
              >
                <WrapText className="size-3.5" aria-hidden="true" />
                <span>{strings.filePreview.wordWrap}</span>
              </button>
            ) : null}

            {preview?.text ? (
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                {copied ? (
                  <Check className="size-3.5 text-accent" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                <span>
                  {copied ? strings.filePreview.copiedContent : strings.filePreview.copyContent}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              aria-label={strings.filePreview.openInDefaultApp}
              title={strings.filePreview.openInDefaultApp}
              onClick={() => onOpen(activeFile.path)}
              className={iconBtn}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={strings.filePreview.revealInExplorer}
              title={strings.filePreview.revealInExplorer}
              onClick={() => onReveal(activeFile.path)}
              className={iconBtn}
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={strings.filePreview.closePreview}
              title={strings.filePreview.closePreview}
              onClick={onClose}
              className={iconBtn}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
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
      </motion.div>
    </motion.div>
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

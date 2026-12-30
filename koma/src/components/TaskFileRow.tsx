import { AlertTriangle, ExternalLink, FileText, FolderOpen, MessageSquare, X } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { ResolvedTaskFile } from "../bindings/ResolvedTaskFile"
import { strings } from "../strings"

const fileName = (path: string) => path.split("/").pop() ?? path

/**
 * Shared row displaying a linked file with open, reveal, missing/relink, and unlink controls.
 * Used by both `TaskFilesSection` and inline comment attachment lists in `TaskDrawer`.
 */
export function TaskFileRow({
  file,
  compact = false,
  commentBadgeLabel,
  onJumpToComment,
  onPreview,
  onOpen,
  onReveal,
  onRelink,
  onRemove,
}: {
  file: ResolvedTaskFile
  compact?: boolean
  commentBadgeLabel?: string
  onJumpToComment?: () => void
  onPreview?: () => void
  onOpen: () => void
  onReveal: () => void
  onRelink: () => void
  onRemove: () => void
}) {
  return (
    <li className={`flex items-center gap-2 ${compact ? "px-2.5 py-1.5" : "px-3 py-2"}`}>
      <FileText
        className={`${compact ? "size-3.5" : "size-4"} shrink-0 ${
          file.exists ? "text-fg-muted" : "text-warning"
        }`}
        aria-hidden="true"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-1.5">
          {file.exists ? (
            <button
              type="button"
              onClick={onPreview ?? onOpen}
              data-tooltip={onPreview ? strings.filePreview.previewFile : strings.filePreview.openInDefaultApp}
              className={`truncate text-left font-medium text-fg hover:underline ${
                compact ? "text-xs" : "text-[13px]"
              }`}
            >
              {file.title ?? fileName(file.path)}
            </button>
          ) : (
            <span
              className={`truncate font-medium text-fg-secondary ${
                compact ? "text-xs" : "text-[13px]"
              }`}
            >
              {file.title ?? fileName(file.path)}
            </span>
          )}
          {commentBadgeLabel && onJumpToComment ? (
            <button
              type="button"
              onClick={onJumpToComment}
              data-tooltip={strings.taskFiles.jumpToCommentTitle}
              className="inline-flex h-4 shrink-0 items-center gap-1 rounded border border-accent-border bg-accent-soft px-1.5 text-[11px] font-medium text-accent transition-colors hover:border-accent"
            >
              <MessageSquare className="size-2.5" aria-hidden="true" />
              <span className="max-w-28 truncate">{commentBadgeLabel}</span>
            </button>
          ) : null}
        </div>
        <span
          data-tooltip={file.absolute_path}
          className={`truncate font-mono text-fg-muted select-text ${
            compact ? "text-xs" : "text-xs"
          }`}
        >
          {file.path}
        </span>
      </div>
      {file.exists ? (
        <>
          <Button
            aria-label={strings.filePreview.openInDefaultApp}
            tooltip={strings.filePreview.openInDefaultApp}
            onClick={onOpen}
            variant="ghost"
            size="icon-sm"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            aria-label={strings.taskFiles.reveal}
            tooltip={strings.taskFiles.reveal}
            onClick={onReveal}
            variant="ghost"
            size="icon-sm"
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
          </Button>
        </>
      ) : (
        <>
          <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
            <AlertTriangle className="size-2.5" aria-hidden="true" />
            <span>{strings.taskFiles.missing}</span>
          </span>
          <Button
            onClick={onRelink}
            className="shrink-0"
            size="sm"
          >
            {strings.taskFiles.relink}
          </Button>
        </>
      )}
      <Button
        aria-label={strings.taskFiles.remove}
        tooltip={strings.taskFiles.remove}
        onClick={onRemove}
        variant="ghost"
        size="icon-sm"
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </li>
  )
}

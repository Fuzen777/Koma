import { useEffect, useRef, type CSSProperties } from "react"
import { AlertTriangle, Ban, MessageSquare } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { AnchorRect } from "../hoverPreview"
import { useSettings } from "../queries"
import { strings } from "../strings"
import { clampCardTitleLines, formatLabelName, formatTypeLabel } from "../taskUtils"
import { LabelChip } from "./LabelChip"
import { PriorityBadge } from "./PriorityBadge"

const HOVER_DELAY_MS = 450

interface TaskCardProps {
  record: TaskRecord
  projectConfig?: ProjectConfig
  isBlocked?: boolean
  isDragging?: boolean
  isOverlay?: boolean
  onSelect?: (record: TaskRecord) => void
  onHoverPreview?: (record: TaskRecord, anchor: AnchorRect) => void
  onHoverLeave?: () => void
  onOpenMenu?: (record: TaskRecord, point: { x: number; y: number }) => void
  /** Replaces the type label beside the ID (the Type board shows the status there instead). */
  contextLabel?: string
}

export function TaskCard({
  record,
  projectConfig,
  isBlocked = false,
  isDragging = false,
  isOverlay = false,
  onSelect,
  onHoverPreview,
  onHoverLeave,
  onOpenMenu,
  contextLabel,
}: TaskCardProps) {
  const { data: settings } = useSettings()
  const titleLines = clampCardTitleLines(settings?.card_title_lines)
  const timerRef = useRef<number | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  const clearHoverTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handlePointerEnter = () => {
    if (isOverlay || !onHoverPreview) {
      return
    }
    clearHoverTimer()
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      const rect = cardRef.current?.getBoundingClientRect()
      if (rect) {
        onHoverPreview(record, {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        })
      }
    }, HOVER_DELAY_MS)
  }

  const handlePointerLeave = () => {
    clearHoverTimer()
    onHoverLeave?.()
  }

  const handlePointerDown = () => {
    clearHoverTimer()
    onHoverLeave?.()
  }

  const hasFooter =
    record.task.labels.length > 0 || isBlocked || record.task.comments.length > 0

  return (
    <div
      ref={cardRef}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={() => onSelect?.(record)}
      onKeyDown={(event) => {
        if (onSelect && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
          onSelect(record)
        }
      }}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onContextMenu={(event) => {
        if (!onOpenMenu) {
          return
        }
        event.preventDefault()
        clearHoverTimer()
        onHoverLeave?.()
        onOpenMenu(record, { x: event.clientX, y: event.clientY })
      }}
      className={`group flex flex-col gap-2 rounded-xl border bg-card p-3 text-left transition-colors ${
        isOverlay
          ? "border-line-strong bg-bg/95 shadow-xl"
          : isDragging
            ? "border-accent-border opacity-35"
            : "border-line hover:border-line-strong"
      } ${onSelect ? "cursor-pointer" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-mono text-[11px] font-medium text-fg-secondary">
            {record.task.id}
          </span>
          <span className="truncate text-[11px] text-fg-muted">
            {contextLabel ?? formatTypeLabel(projectConfig, record.task.type)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {record.sync_state !== "synced" ? (
            <span title={strings.task.divergenceTitle} className="text-warning">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
            </span>
          ) : null}
          <PriorityBadge priority={record.task.priority} />
        </div>
      </div>

      <p
        style={{ "--card-title-lines": titleLines } as CSSProperties}
        className="line-clamp-(--card-title-lines) text-[13px] leading-snug font-medium text-fg"
      >
        {record.task.title}
      </p>

      {hasFooter ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            {isBlocked ? (
              <span
                title={strings.task.blocked}
                className="inline-flex h-5 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] font-medium text-danger"
              >
                <Ban className="size-2.5 shrink-0" aria-hidden="true" />
                <span>{strings.task.blocked}</span>
              </span>
            ) : null}
            {record.task.labels.map((labelId) => (
              <LabelChip
                key={labelId}
                labelId={labelId}
                labelText={formatLabelName(projectConfig, labelId)}
              />
            ))}
          </div>

          {record.task.comments.length > 0 ? (
            <span className="tabular-nums inline-flex items-center gap-1 text-[11px] text-fg-muted">
              <MessageSquare className="size-3" aria-hidden="true" />
              <span>{record.task.comments.length}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

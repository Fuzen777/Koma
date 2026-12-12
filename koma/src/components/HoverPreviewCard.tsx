import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { motion } from "motion/react"
import { Ban } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskPreview } from "../bindings/TaskPreview"
import { computeHoverCardPosition, type AnchorRect } from "../hoverPreview"
import { POPOVER_MOTION } from "../motion"
import { strings } from "../strings"
import { formatLabelName, formatStatusLabel } from "../taskUtils"
import { LabelChip } from "./LabelChip"
import { PriorityBadge } from "./PriorityBadge"
import { StatusPill } from "./StatusPill"
import { TypeBadge } from "./TypeBadge"

interface HoverPreviewCardProps {
  preview: TaskPreview
  anchor: AnchorRect
  projectConfig?: ProjectConfig
  onClose: () => void
}

const FALLBACK_CARD_SIZE = { width: 320, height: 210 }

export function HoverPreviewCard({
  preview,
  anchor,
  projectConfig,
  onClose,
}: HoverPreviewCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState(() =>
    computeHoverCardPosition(anchor, FALLBACK_CARD_SIZE, {
      width: window.innerWidth,
      height: window.innerHeight,
    }),
  )

  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) {
      return
    }
    const rect = el.getBoundingClientRect()
    const next = computeHoverCardPosition(
      anchor,
      {
        width: el.offsetWidth || rect.width || FALLBACK_CARD_SIZE.width,
        height: el.offsetHeight || rect.height || FALLBACK_CARD_SIZE.height,
      },
      {
        width: window.innerWidth,
        height: window.innerHeight,
      },
    )
    setPosition(next)
  }, [anchor, preview.id])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    const handleDismiss = () => {
      onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("scroll", handleDismiss, true)
    window.addEventListener("resize", handleDismiss)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("scroll", handleDismiss, true)
      window.removeEventListener("resize", handleDismiss)
    }
  }, [onClose])

  return createPortal(
    <motion.div
      {...POPOVER_MOTION}
      ref={cardRef}
      role="tooltip"
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      className="pointer-events-none fixed z-60 w-80 rounded-xl border border-line-strong bg-bg/95 p-3.5 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-mono text-xs font-medium text-fg-secondary">{preview.id}</span>
          <span className="truncate rounded bg-input px-1.5 py-0.5 text-[11px] text-fg-muted">
            {preview.project_name}
          </span>
        </div>
        <PriorityBadge priority={preview.priority} />
      </div>

      <h3 className="mt-2 text-sm leading-snug font-semibold text-fg">{preview.title}</h3>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <StatusPill
          label={formatStatusLabel(projectConfig, preview.status)}
          group={preview.status_group}
          statusId={preview.status}
          projectConfig={projectConfig}
        />
        <TypeBadge typeId={preview.type} projectConfig={projectConfig} />
        {preview.is_blocked ? (
          <span className="inline-flex h-5 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] font-medium text-danger">
            <Ban className="size-2.5 shrink-0" aria-hidden="true" />
            <span>{strings.task.blocked}</span>
          </span>
        ) : null}
        {preview.labels.map((labelId) => (
          <LabelChip
            key={labelId}
            labelId={labelId}
            labelText={formatLabelName(projectConfig, labelId)}
            projectConfig={projectConfig}
          />
        ))}
      </div>

      <p
        className={`mt-2.5 line-clamp-4 text-xs leading-relaxed ${
          preview.description_excerpt ? "text-fg-secondary" : "text-fg-muted italic"
        }`}
      >
        {preview.description_excerpt || strings.task.noDescription}
      </p>
    </motion.div>,
    document.body,
  )
}

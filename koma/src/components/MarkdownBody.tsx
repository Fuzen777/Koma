import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { getTaskDetail, openExternalUrl } from "../api"
import type { TaskPreview } from "../bindings/TaskPreview"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { AnchorRect } from "../hoverPreview"
import { renderMarkdownToHtml } from "../markdown"
import { strings } from "../strings"
import { toTaskPreview } from "../taskUtils"
import { HoverPreviewCard } from "./HoverPreviewCard"

const MENTION_HOVER_DELAY_MS = 450

interface MarkdownBodyProps {
  content: string
  mentions?: ReadonlyArray<TaskPreview>
  allTasks?: ReadonlyArray<TaskRecord>
  onOpenTask?: (idOrAlias: string) => void
  className?: string
}

export function MarkdownBody({
  content,
  mentions = [],
  allTasks = [],
  onOpenTask,
  className = "",
}: MarkdownBodyProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const hoverTimerRef = useRef<number | null>(null)
  const hoveredChipRef = useRef<HTMLElement | null>(null)

  const [hoverState, setHoverState] = useState<{
    preview: TaskPreview
    anchor: AnchorRect
  } | null>(null)

  const html = useMemo(() => renderMarkdownToHtml(content), [content])

  const clearTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current)
      }
    }
  }, [])

  const resolvePreview = async (mentionId: string): Promise<TaskPreview | null> => {
    const needle = mentionId.trim().toLowerCase()
    const cachedRecord = allTasks.find(
      (rec) =>
        rec.task.id.toLowerCase() === needle ||
        rec.task.aliases.some((alias) => alias.toLowerCase() === needle),
    )
    if (cachedRecord) {
      return toTaskPreview(cachedRecord, allTasks)
    }
    const preResolved = mentions.find((m) => m.id.toLowerCase() === needle)
    if (preResolved) {
      return preResolved
    }
    try {
      const detail = await getTaskDetail(mentionId, null)
      return toTaskPreview(detail.record, allTasks)
    } catch {
      return null
    }
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const chip = target?.closest<HTMLButtonElement>("[data-task-mention]")
    if (chip) {
      const mentionId = chip.dataset.taskMention
      if (mentionId) {
        event.preventDefault()
        event.stopPropagation()
        clearTimer()
        setHoverState(null)
        onOpenTask?.(mentionId)
      }
      return
    }

    const link = target?.closest<HTMLAnchorElement>("a[href]")
    if (link) {
      const href = link.getAttribute("href")
      if (href && /^https?:\/\//i.test(href)) {
        event.preventDefault()
        void openExternalUrl(href)
      }
    }
  }

  const handleMouseOver = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const chip = target?.closest<HTMLElement>("[data-task-mention]")
    if (!chip || chip === hoveredChipRef.current) {
      return
    }

    hoveredChipRef.current = chip
    clearTimer()
    const mentionId = chip.dataset.taskMention
    if (!mentionId) {
      return
    }

    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      const rect = chip.getBoundingClientRect()
      const anchor: AnchorRect = {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
      void resolvePreview(mentionId).then((preview) => {
        if (preview && hoveredChipRef.current === chip) {
          setHoverState({ preview, anchor })
        }
      })
    }, MENTION_HOVER_DELAY_MS)
  }

  const handleMouseOut = (event: MouseEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as HTMLElement | null
    const nextChip = related?.closest<HTMLElement>("[data-task-mention]") ?? null
    if (nextChip === hoveredChipRef.current) {
      return
    }
    hoveredChipRef.current = null
    clearTimer()
    setHoverState(null)
  }

  if (!content.trim()) {
    return (
      <p className={`text-xs italic text-fg-muted ${className}`}>
        {strings.markdown.emptyMarkdown}
      </p>
    )
  }

  return (
    <>
      <div
        ref={containerRef}
        onClick={handleClick}
        onMouseOver={handleMouseOver}
        onMouseOut={handleMouseOut}
        className={`koma-markdown ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {hoverState ? (
        <HoverPreviewCard
          preview={hoverState.preview}
          anchor={hoverState.anchor}
          onClose={() => setHoverState(null)}
        />
      ) : null}
    </>
  )
}

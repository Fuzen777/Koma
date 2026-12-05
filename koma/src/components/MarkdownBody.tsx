import { useMemo, useRef, type MouseEvent } from "react"
import { openExternalUrl } from "../api"
import { renderMarkdownToHtml } from "../markdown"
import { strings } from "../strings"
import { useTaskHover } from "../taskHover"

interface MarkdownBodyProps {
  content: string
  onOpenTask?: (idOrAlias: string) => void
  className?: string
}

/**
 * Renders Markdown. `@ID` mentions come out of the Markdown renderer as HTML, so instead of
 * `TaskReference` they reach the shared task hover card through event delegation.
 */
export function MarkdownBody({ content, onOpenTask, className = "" }: MarkdownBodyProps) {
  const hover = useTaskHover()
  const hoveredChipRef = useRef<HTMLElement | null>(null)

  const html = useMemo(() => renderMarkdownToHtml(content), [content])

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    const chip = target?.closest<HTMLButtonElement>("[data-task-mention]")
    if (chip) {
      const mentionId = chip.dataset.taskMention
      if (mentionId) {
        event.preventDefault()
        event.stopPropagation()
        hoveredChipRef.current = null
        hover?.hide()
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
    const mentionId = chip.dataset.taskMention
    if (mentionId) {
      hover?.scheduleShow({ taskId: mentionId }, chip)
    }
  }

  const handleMouseOut = (event: MouseEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as HTMLElement | null
    const nextChip = related?.closest<HTMLElement>("[data-task-mention]") ?? null
    if (nextChip === hoveredChipRef.current) {
      return
    }
    hoveredChipRef.current = null
    hover?.hide()
  }

  if (!content.trim()) {
    return (
      <p className={`text-xs italic text-fg-muted ${className}`}>
        {strings.markdown.emptyMarkdown}
      </p>
    )
  }

  return (
    <div
      onClick={handleClick}
      onMouseOver={handleMouseOver}
      onMouseOut={handleMouseOut}
      className={`koma-markdown ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

import { useEffect, useMemo, useRef, type ChangeEvent, type MouseEvent, type ReactNode } from "react"
import { openExternalUrl } from "../api"
import { renderMarkdownToHtml } from "../markdown"
import { normalizeExternalHref, toggleChecklistItemAt } from "../markdownEditing"
import { isDocumentDarkTheme, renderMermaidSvg } from "../mermaidRender"
import { strings } from "../strings"
import { useTaskHover } from "../taskHover"

/**
 * Wraps any rendered Markdown or live editor container to delegate `@ID-###` hover preview cards
 * and link clicks while keeping `useTaskHover` strictly inside `MarkdownBody.tsx`.
 */
export function MarkdownMentionScope({
  onOpenTask,
  requireModifierToOpen = false,
  className = "",
  children,
}: {
  onOpenTask?: (idOrAlias: string) => void
  requireModifierToOpen?: boolean
  className?: string
  children: ReactNode
}) {
  const hover = useTaskHover()
  const hoveredChipRef = useRef<HTMLElement | null>(null)

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (requireModifierToOpen && !(event.ctrlKey || event.metaKey)) {
      return
    }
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

    const link = target?.closest<HTMLAnchorElement>("a[href], [data-href]")
    if (link) {
      const href = link.getAttribute("href") ?? link.getAttribute("data-href")
      const normalized = href ? normalizeExternalHref(href) : null
      if (normalized) {
        event.preventDefault()
        event.stopPropagation()
        void openExternalUrl(normalized)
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

  return (
    <div
      onClick={handleClick}
      onMouseOver={handleMouseOver}
      onMouseOut={handleMouseOut}
      className={className}
    >
      {children}
    </div>
  )
}

interface MarkdownBodyProps {
  content: string
  onOpenTask?: (idOrAlias: string) => void
  /** When set, rendered GFM checklist items become interactive and emit updated Markdown. */
  onToggleChecklist?: (nextMarkdown: string) => void
  /** Small text in the color of `className`, for notes inside cards and lists. */
  compact?: boolean
  className?: string
}

/**
 * Renders Markdown. `@ID` mentions come out of the Markdown renderer as HTML, so instead of
 * `TaskReference` they reach the shared task hover card through `MarkdownMentionScope`.
 */
export function MarkdownBody({
  content,
  onOpenTask,
  onToggleChecklist,
  compact = false,
  className = "",
}: MarkdownBodyProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  const html = useMemo(
    () =>
      renderMarkdownToHtml(content, {
        interactiveChecklists: Boolean(onToggleChecklist),
      }),
    [content, onToggleChecklist],
  )

  useEffect(() => {
    const root = containerRef.current
    if (!root) {
      return
    }
    const hosts = root.querySelectorAll<HTMLElement>("[data-mermaid-source]")
    if (hosts.length === 0) {
      return
    }
    let cancelled = false
    const dark = isDocumentDarkTheme()

    hosts.forEach((host) => {
      const encoded = host.dataset.mermaidSource
      if (!encoded) {
        return
      }
      const source = decodeURIComponent(encoded)
      void renderMermaidSvg(source, dark).then((result) => {
        if (cancelled || !host.isConnected) {
          return
        }
        if (result.ok) {
          host.innerHTML = result.svg
        } else {
          const badge = document.createElement("div")
          badge.className = "koma-mermaid-error"
          badge.textContent = `${strings.markdown.mermaid.renderError}: ${result.error}`
          host.prepend(badge)
        }
      })
    })

    return () => {
      cancelled = true
    }
  }, [html])

  const handleChange = (event: ChangeEvent<HTMLDivElement>) => {
    if (!onToggleChecklist) {
      return
    }
    const target = event.target as HTMLInputElement | null
    if (!target || target.type !== "checkbox") {
      return
    }
    const rawIndex = target.dataset.checklistIndex
    if (rawIndex === undefined) {
      return
    }
    const index = Number.parseInt(rawIndex, 10)
    if (!Number.isFinite(index)) {
      return
    }
    event.stopPropagation()
    onToggleChecklist(toggleChecklistItemAt(content, index))
  }

  if (!content.trim()) {
    return (
      <p className={`text-xs italic text-fg-muted ${className}`}>
        {strings.markdown.emptyMarkdown}
      </p>
    )
  }

  return (
    <MarkdownMentionScope onOpenTask={onOpenTask} className={compact ? className : ""}>
      <div
        ref={containerRef}
        onChange={handleChange}
        className={`fui-markdown ${compact ? "koma-markdown-compact" : className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </MarkdownMentionScope>
  )
}

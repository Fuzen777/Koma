import { useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import type { LucideIcon } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { strings } from "../strings"

/** Where the selected text is in the window, and the buttons whose formatting it already has. */
export interface EditorSelection {
  left: number
  right: number
  top: number
  bottom: number
  activeIds: string[]
}

interface SelectionToolbarItem {
  id: string
  label: string
  hint: string
  icon: LucideIcon
}

const EDGE_GAP_PX = 8
const SELECTION_GAP_PX = 6
/** The title bar stays clear, since its plugin takes the clicks over Maximize. */
const TITLE_BAR_PX = 44

/** Formatting buttons floating over the selected text of a short Markdown field. */
export function SelectionToolbar<Item extends SelectionToolbarItem>({
  selection,
  items,
  onPick,
}: {
  selection: EditorSelection
  items: ReadonlyArray<Item>
  onPick: (item: Item) => void
}) {
  const barRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) {
      return
    }
    const centered = (selection.left + selection.right - bar.offsetWidth) / 2
    const rightmost = window.innerWidth - bar.offsetWidth - EDGE_GAP_PX
    const above = selection.top - bar.offsetHeight - SELECTION_GAP_PX
    const top = above >= TITLE_BAR_PX ? above : selection.bottom + SELECTION_GAP_PX
    bar.style.left = `${Math.max(EDGE_GAP_PX, Math.min(centered, rightmost))}px`
    bar.style.top = `${top}px`
  }, [selection])

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={strings.markdown.toolbarLabel}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => event.stopPropagation()}
      className="koma-selection-toolbar fui-floating fixed z-1050 flex items-center gap-0.5 rounded-md border border-line-strong bg-popup p-[3px] shadow-float"
    >
      {items.map((item) => {
        const Icon = item.icon
        return (
          <Button
            key={item.id}
            tabIndex={-1}
            tooltip={item.hint}
            aria-label={item.label}
            active={selection.activeIds.includes(item.id)}
            onClick={() => onPick(item)}
            variant="ghost"
            size="icon-sm"
          >
            <Icon className="size-3.5" aria-hidden="true" />
          </Button>
        )
      })}
    </div>,
    document.body,
  )
}

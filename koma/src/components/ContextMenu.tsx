import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { ChevronRight } from "lucide-react"
import { clampMenuPosition } from "../menuPosition"
import { POPOVER_MOTION } from "../motion"

export interface ContextMenuItem {
  id: string
  label: string
  icon?: ReactNode
  /** Marks the item matching the current value (the task's status or type). */
  isCurrent?: boolean
  danger?: boolean
  disabled?: boolean
  onSelect?: () => void
  submenu?: ContextMenuItem[]
}

export interface ContextMenuGroup {
  id: string
  items: ContextMenuItem[]
}

interface MenuPanelProps {
  groups: ContextMenuGroup[]
  anchor: { x: number; y: number }
  /** For a submenu: the parent row's left edge, used to flip it to the left side. */
  flipAnchorX?: number
  autoFocus: boolean
  onClose: () => void
  onCloseSubmenu?: () => void
}

const PANEL_CLASS =
  "fixed z-50 min-w-48 rounded-md border border-line-strong bg-bg py-1 shadow-xl outline-none"

function MenuPanel({
  groups,
  anchor,
  flipAnchorX,
  autoFocus,
  onClose,
  onCloseSubmenu,
}: MenuPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null)
  const [submenuAnchor, setSubmenuAnchor] = useState<{
    x: number
    y: number
    flipX: number
  } | null>(null)
  const [focusSubmenu, setFocusSubmenu] = useState(false)

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) {
      return
    }
    const rect = panel.getBoundingClientRect()
    setPosition(
      clampMenuPosition({
        anchorX: anchor.x,
        anchorY: anchor.y,
        flipAnchorX,
        width: panel.offsetWidth || rect.width,
        height: panel.offsetHeight || rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    )
  }, [anchor.x, anchor.y, flipAnchorX])

  useEffect(() => {
    if (autoFocus && position) {
      panelRef.current
        ?.querySelector<HTMLButtonElement>("button[role=menuitem]:not(:disabled)")
        ?.focus()
    }
  }, [autoFocus, position])

  const openSubmenu = (item: ContextMenuItem, row: HTMLElement, withFocus: boolean) => {
    const rect = row.getBoundingClientRect()
    setOpenSubmenuId(item.id)
    setSubmenuAnchor({ x: rect.right, y: rect.top - 5, flipX: rect.left })
    setFocusSubmenu(withFocus)
  }

  const moveFocus = (direction: 1 | -1) => {
    const buttons = [
      ...(panelRef.current?.querySelectorAll<HTMLButtonElement>(
        ":scope > div > button[role=menuitem]:not(:disabled)",
      ) ?? []),
    ]
    if (buttons.length === 0) {
      return
    }
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = (index + direction + buttons.length) % buttons.length
    buttons[next].focus()
  }

  const openGroupItem = groups
    .flatMap((group) => group.items)
    .find((item) => item.id === openSubmenuId)

  return (
    <>
      <motion.div
        {...POPOVER_MOTION}
        ref={panelRef}
        role="menu"
        tabIndex={-1}
        style={{
          left: position?.left ?? anchor.x,
          top: position?.top ?? anchor.y,
          visibility: position ? "visible" : "hidden",
        }}
        className={PANEL_CLASS}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            moveFocus(1)
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            moveFocus(-1)
          } else if (event.key === "ArrowLeft" && onCloseSubmenu) {
            event.preventDefault()
            event.stopPropagation()
            onCloseSubmenu()
          }
        }}
      >
        {groups.map((group, groupIndex) => (
          <div
            key={group.id}
            role="group"
            className={groupIndex > 0 ? "mt-1 border-t border-line pt-1" : undefined}
          >
            {group.items.map((item) => {
              const hasSubmenu = (item.submenu?.length ?? 0) > 0
              const isOpen = openSubmenuId === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  aria-haspopup={hasSubmenu ? "menu" : undefined}
                  aria-expanded={hasSubmenu ? isOpen : undefined}
                  aria-current={item.isCurrent ? "true" : undefined}
                  disabled={item.disabled}
                  onPointerEnter={(event) => {
                    if (hasSubmenu) {
                      openSubmenu(item, event.currentTarget, false)
                    } else {
                      setOpenSubmenuId(null)
                    }
                  }}
                  onKeyDown={(event) => {
                    if (hasSubmenu && (event.key === "ArrowRight" || event.key === "Enter")) {
                      event.preventDefault()
                      event.stopPropagation()
                      openSubmenu(item, event.currentTarget, true)
                    }
                  }}
                  onClick={(event) => {
                    if (hasSubmenu) {
                      openSubmenu(item, event.currentTarget, true)
                      return
                    }
                    item.onSelect?.()
                    onClose()
                  }}
                  className={`flex h-8 w-full items-center gap-2 px-3 text-left text-sm transition-colors focus-visible:outline-none disabled:opacity-50 ${
                    item.danger
                      ? isOpen
                        ? "bg-danger-soft text-danger"
                        : "text-danger hover:bg-danger-soft focus:bg-danger-soft"
                      : isOpen
                        ? "bg-input text-fg"
                        : "text-fg hover:bg-input focus:bg-input"
                  }`}
                >
                  <span
                    className={`flex size-4 shrink-0 items-center justify-center ${
                      item.danger ? "text-danger" : "text-fg-muted"
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className={`flex-1 truncate ${item.isCurrent ? "font-medium" : ""}`}>
                    {item.label}
                  </span>
                  {item.isCurrent ? (
                    <span className="size-1.5 shrink-0 rounded-full bg-fg-secondary" aria-hidden="true" />
                  ) : null}
                  {hasSubmenu ? (
                    <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                  ) : null}
                </button>
              )
            })}
          </div>
        ))}
      </motion.div>

      <AnimatePresence>
        {openGroupItem?.submenu && submenuAnchor ? (
          <MenuPanel
            key={openGroupItem.id}
            groups={[{ id: `${openGroupItem.id}-items`, items: openGroupItem.submenu }]}
            anchor={{ x: submenuAnchor.x, y: submenuAnchor.y }}
            flipAnchorX={submenuAnchor.flipX}
            autoFocus={focusSubmenu}
            onClose={onClose}
            onCloseSubmenu={() => {
              setOpenSubmenuId(null)
              panelRef.current
                ?.querySelector<HTMLButtonElement>(`button[aria-expanded="true"]`)
                ?.focus()
            }}
          />
        ) : null}
      </AnimatePresence>
    </>
  )
}

interface ContextMenuProps {
  x: number
  y: number
  groups: ContextMenuGroup[]
  onClose: () => void
}

/**
 * Pointer-anchored menu drawn over everything. Closes on Escape, picking an item, a click
 * outside, scrolling, resizing, or the window losing focus. Kept inside the window; submenus
 * flip to the left when there is no room on the right.
 */
export function ContextMenu({ x, y, groups, onClose }: ContextMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        onClose()
      }
    }
    const onDismiss = () => onClose()
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("resize", onDismiss)
    window.addEventListener("blur", onDismiss)
    document.addEventListener("scroll", onDismiss, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("resize", onDismiss)
      window.removeEventListener("blur", onDismiss)
      document.removeEventListener("scroll", onDismiss, true)
    }
  }, [onClose])

  return createPortal(
    <div ref={rootRef} onContextMenu={(event) => event.preventDefault()}>
      <MenuPanel groups={groups} anchor={{ x, y }} autoFocus onClose={onClose} />
    </div>,
    document.body,
  )
}

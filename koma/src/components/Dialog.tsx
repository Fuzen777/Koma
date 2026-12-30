import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Modal, type ModalProps } from "@fuzen/ui/react"
import { useFloatingPresence } from "../floatingPresence"

/** Fuzen-Kit's dialog for components that are mounted while open, usually inside `AnimatePresence`. */
export function Dialog(props: Omit<ModalProps, "open" | "manageTooltips">) {
  return <Modal {...props} open={useFloatingPresence()} manageTooltips={false} />
}

/**
 * The same scrim, card and animations as `Dialog` for a dialog that lays itself out: its own header
 * or panes that scroll separately. Escape is left to the dialog, which often has inner layers to
 * close first.
 */
export function DialogShell({
  label,
  className = "",
  scrimClassName = "",
  style,
  hidden = false,
  onDismiss,
  children,
}: {
  label: string
  className?: string
  scrimClassName?: string
  style?: CSSProperties
  /** Steps aside without unmounting, while another dialog opened from this one is up. */
  hidden?: boolean
  /** A click on the scrim. Left out when a click outside must not lose what was typed. */
  onDismiss?: () => void
  children: ReactNode
}) {
  const open = useFloatingPresence()
  const cardRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const card = cardRef.current
    if (card && !card.contains(document.activeElement)) {
      card.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    <div
      role="presentation"
      data-closing={open ? undefined : "true"}
      className={`fui-backdrop ${scrimClassName}`}
      style={hidden ? { display: "none" } : undefined}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) {
          onDismiss?.()
        }
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`fui-modal outline-none ${className}`}
        style={style}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

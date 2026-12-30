import { useRef } from "react"
import { COLUMN_RESIZE_STEP, clampColumnWidth } from "../boardMath"

/**
 * The grip on a column's right edge. Dragging sets the column's minimum width, previewed live and
 * saved on release; arrow keys step it; double-click or Enter resets the column to auto.
 */
export function ColumnResizeHandle({
  label,
  minWidth,
  getCurrentWidth,
  onPreview,
  onCommit,
  isLastColumn,
}: {
  label: string
  /** The column's saved or previewed minimum width; 0 is auto. */
  minWidth: number
  /** The column's rendered width, where a drag or a key step starts from. */
  getCurrentWidth: () => number
  onPreview: (width: number) => void
  /** Saves a width; `null` resets the column to auto. */
  onCommit: (width: number | null) => void
  /** The last column keeps its grip inside its own edge so it never widens the scroll area. */
  isLastColumn: boolean
}) {
  const dragRef = useRef<{ startX: number; startWidth: number; lastWidth: number | null } | null>(
    null,
  )

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={minWidth > 0 ? minWidth : undefined}
      data-tooltip={label}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        dragRef.current = { startX: event.clientX, startWidth: getCurrentWidth(), lastWidth: null }
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current
        if (!drag) {
          return
        }
        const width = clampColumnWidth(drag.startWidth + event.clientX - drag.startX)
        drag.lastWidth = width
        onPreview(width)
      }}
      onPointerUp={(event) => {
        const drag = dragRef.current
        dragRef.current = null
        event.currentTarget.releasePointerCapture(event.pointerId)
        if (drag?.lastWidth != null) {
          onCommit(drag.lastWidth)
        }
      }}
      onPointerCancel={() => {
        dragRef.current = null
      }}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          const step = event.key === "ArrowRight" ? COLUMN_RESIZE_STEP : -COLUMN_RESIZE_STEP
          onCommit(clampColumnWidth(getCurrentWidth() + step))
        } else if (event.key === "Enter") {
          event.preventDefault()
          onCommit(null)
        }
      }}
      className={`group absolute inset-y-0 z-10 flex w-3 cursor-col-resize touch-none justify-center outline-none ${
        isLastColumn ? "right-0" : "-right-3"
      }`}
    >
      <span
        aria-hidden="true"
        className="my-3 w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-line-strong group-focus-visible:bg-accent-fill"
      />
    </div>
  )
}

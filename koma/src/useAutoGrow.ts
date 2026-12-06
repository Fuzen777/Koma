import { useLayoutEffect, type RefObject } from "react"

function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = "auto"
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
}

/**
 * Grows a textarea with its content (borders included), so long text wraps instead of scrolling.
 * Refits when the value changes and when the field's width changes (a resized drawer or window).
 */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string): void {
  useLayoutEffect(() => {
    const field = ref.current
    if (field) {
      fitHeight(field)
    }
  }, [ref, value])

  useLayoutEffect(() => {
    const field = ref.current
    if (!field || typeof ResizeObserver === "undefined") {
      return
    }
    let lastWidth = field.clientWidth
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== lastWidth) {
        lastWidth = field.clientWidth
        fitHeight(field)
      }
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [ref])
}

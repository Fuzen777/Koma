import { useLayoutEffect, type RefObject } from "react"

export const FOCUS_GROW_MAX_VIEWPORT_RATIO = 0.45
export const FOCUS_GROW_MIN_MAX_HEIGHT = 120

export interface FocusGrowMetrics {
  height: number
  maxHeight: number
  overflowY: "hidden" | "auto"
}

export function computeFocusGrowMetrics({
  scrollHeight,
  borderHeight,
  viewportHeight,
  maxViewportRatio = FOCUS_GROW_MAX_VIEWPORT_RATIO,
}: {
  scrollHeight: number
  borderHeight: number
  viewportHeight: number
  maxViewportRatio?: number
}): FocusGrowMetrics {
  const maxHeight = Math.max(
    FOCUS_GROW_MIN_MAX_HEIGHT,
    Math.round(viewportHeight * maxViewportRatio),
  )
  const contentHeight = Math.max(0, Math.ceil(scrollHeight + borderHeight))
  const height = Math.min(contentHeight, maxHeight)
  return {
    height,
    maxHeight,
    overflowY: contentHeight > maxHeight ? "auto" : "hidden",
  }
}

function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = "auto"
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
}

function snapshotAncestorScroll(field: HTMLTextAreaElement): Array<[HTMLElement, number]> {
  const snapshots: Array<[HTMLElement, number]> = []
  let parent = field.parentElement
  while (parent) {
    if (parent.scrollHeight > parent.clientHeight) {
      snapshots.push([parent, parent.scrollTop])
    }
    parent = parent.parentElement
  }
  return snapshots
}

function fitFocusHeight(field: HTMLTextAreaElement, maxViewportRatio: number): void {
  const scrollSnapshots = snapshotAncestorScroll(field)
  const fieldScrollTop = field.scrollTop
  field.style.height = "auto"
  const metrics = computeFocusGrowMetrics({
    scrollHeight: field.scrollHeight,
    borderHeight: field.offsetHeight - field.clientHeight,
    viewportHeight: window.innerHeight || 800,
    maxViewportRatio,
  })
  field.style.maxHeight = `${metrics.maxHeight}px`
  field.style.overflowY = metrics.overflowY
  field.style.height = `${metrics.height}px`
  for (const [ancestor, top] of scrollSnapshots) {
    if (ancestor.scrollTop !== top) {
      ancestor.scrollTop = top
    }
  }
  if (metrics.overflowY === "auto" && field.scrollTop !== fieldScrollTop) {
    field.scrollTop = fieldScrollTop
  }
}

function resetFocusHeight(field: HTMLTextAreaElement): void {
  field.style.height = ""
  field.style.maxHeight = ""
  field.style.overflowY = ""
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

/**
 * Grows a multi-line textarea to fit its content while focused (up to ~45vh before scrolling
 * internally), and collapses back to its compact resting height when blurred.
 */
export function useFocusAutoGrow(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  focused: boolean,
  maxViewportRatio = FOCUS_GROW_MAX_VIEWPORT_RATIO,
): void {
  useLayoutEffect(() => {
    const field = ref.current
    if (!field) {
      return
    }
    if (focused) {
      fitFocusHeight(field, maxViewportRatio)
    } else {
      resetFocusHeight(field)
    }
  }, [ref, value, focused, maxViewportRatio])

  useLayoutEffect(() => {
    const field = ref.current
    if (!field || !focused) {
      return
    }
    let lastWidth = field.clientWidth
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (field.clientWidth !== lastWidth) {
              lastWidth = field.clientWidth
              fitFocusHeight(field, maxViewportRatio)
            }
          })
        : null
    observer?.observe(field)

    const onWindowResize = () => fitFocusHeight(field, maxViewportRatio)
    window.addEventListener("resize", onWindowResize)

    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", onWindowResize)
    }
  }, [ref, focused, maxViewportRatio])
}

export const SIDEBAR_DEFAULT_WIDTH = 240
export const SIDEBAR_MIN_WIDTH = 180
export const SIDEBAR_MAX_WIDTH = 420
export const SIDEBAR_MAX_VIEWPORT_RATIO = 0.45
export const SIDEBAR_RESIZE_STEP = 16

/** Maximum expanded sidebar width, capped at 420 px and 45% of the viewport width. */
export function maxSidebarWidth(viewportWidth?: number): number {
  if (typeof viewportWidth === "number" && Number.isFinite(viewportWidth) && viewportWidth > 0) {
    const capped = Math.min(
      SIDEBAR_MAX_WIDTH,
      Math.floor(viewportWidth * SIDEBAR_MAX_VIEWPORT_RATIO),
    )
    return Math.max(SIDEBAR_MIN_WIDTH, capped)
  }
  return SIDEBAR_MAX_WIDTH
}

/** Clamps a candidate expanded sidebar width to the valid min/max bounds. */
export function clampSidebarWidth(width: number, viewportWidth?: number): number {
  const max = maxSidebarWidth(viewportWidth)
  if (!Number.isFinite(width)) {
    return Math.min(max, SIDEBAR_DEFAULT_WIDTH)
  }
  return Math.min(max, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)))
}

/** Resolves the effective expanded sidebar width from a saved preference and viewport width. */
export function resolveSidebarWidth(
  savedWidth: number | null | undefined,
  viewportWidth?: number,
): number {
  return clampSidebarWidth(savedWidth ?? SIDEBAR_DEFAULT_WIDTH, viewportWidth)
}

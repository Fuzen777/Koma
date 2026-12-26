export const CHECKS_RAIL_DEFAULT_WIDTH = 380
export const CHECKS_RAIL_MIN_WIDTH = 260
export const CHECKS_RAIL_FALLBACK_MAX_WIDTH = 640
export const CHECKS_RAIL_MAX_RATIO = 0.55
export const CHECKS_RAIL_RIGHT_MIN_WIDTH = 360
export const CHECKS_RAIL_RESIZE_STEP = 16

/**
 * Maximum Checks queue rail width: capped at 55% of the workspace width and
 * leaving at least 360 px for the right live runner/editor pane (never below min).
 */
export function maxChecksRailWidth(containerWidth?: number): number {
  if (typeof containerWidth === "number" && Number.isFinite(containerWidth) && containerWidth > 0) {
    const byRatio = Math.floor(containerWidth * CHECKS_RAIL_MAX_RATIO)
    const byRightMin = Math.floor(containerWidth - CHECKS_RAIL_RIGHT_MIN_WIDTH)
    return Math.max(CHECKS_RAIL_MIN_WIDTH, Math.min(byRatio, byRightMin))
  }
  return CHECKS_RAIL_FALLBACK_MAX_WIDTH
}

/** Clamps a candidate Checks queue rail width into valid min/max bounds. */
export function clampChecksRailWidth(width: number, containerWidth?: number): number {
  const max = maxChecksRailWidth(containerWidth)
  if (!Number.isFinite(width)) {
    return Math.min(max, CHECKS_RAIL_DEFAULT_WIDTH)
  }
  return Math.min(max, Math.max(CHECKS_RAIL_MIN_WIDTH, Math.round(width)))
}

/** Resolves effective Checks queue rail width from saved preference and container width. */
export function resolveChecksRailWidth(
  savedWidth: number | null | undefined,
  containerWidth?: number,
): number {
  return clampChecksRailWidth(savedWidth ?? CHECKS_RAIL_DEFAULT_WIDTH, containerWidth)
}

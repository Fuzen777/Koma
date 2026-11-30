const VIEWPORT_MARGIN = 4

export interface MenuPositionInput {
  anchorX: number
  anchorY: number
  /** Left edge to flip against (a submenu's parent row). Without it, flipping mirrors the anchor. */
  flipAnchorX?: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

/**
 * Keeps a menu at its anchor while it fits, flips it to the other side of the anchor when it
 * would cross the right or bottom edge, and finally clamps it inside the window.
 */
export function clampMenuPosition(input: MenuPositionInput): { left: number; top: number } {
  const { anchorX, anchorY, width, height, viewportWidth, viewportHeight } = input
  const maxLeft = viewportWidth - width - VIEWPORT_MARGIN
  const maxTop = viewportHeight - height - VIEWPORT_MARGIN

  let left = anchorX
  if (left > maxLeft) {
    left = (input.flipAnchorX ?? anchorX) - width
  }
  let top = anchorY
  if (top > maxTop) {
    top = input.flipAnchorX === undefined ? anchorY - height : maxTop
  }

  return {
    left: Math.max(VIEWPORT_MARGIN, Math.min(left, maxLeft)),
    top: Math.max(VIEWPORT_MARGIN, Math.min(top, maxTop)),
  }
}

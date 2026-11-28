export interface AnchorRect {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface CardSize {
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

const DEFAULT_MARGIN = 12
const DEFAULT_GAP = 10

/**
 * Computes floating hover preview coordinates clamped safely within the viewport.
 */
export function computeHoverCardPosition(
  anchor: AnchorRect,
  card: CardSize,
  viewport: ViewportSize,
  margin: number = DEFAULT_MARGIN,
): { top: number; left: number } {
  const rightCandidate = anchor.right + DEFAULT_GAP
  const leftCandidate = anchor.left - card.width - DEFAULT_GAP

  let left = rightCandidate
  if (rightCandidate + card.width > viewport.width - margin) {
    if (leftCandidate >= margin) {
      left = leftCandidate
    } else {
      left = viewport.width - card.width - margin
    }
  }

  const maxLeft = Math.max(margin, viewport.width - card.width - margin)
  left = Math.min(Math.max(margin, left), maxLeft)

  const maxTop = Math.max(margin, viewport.height - card.height - margin)
  const top = Math.min(Math.max(margin, anchor.top), maxTop)

  return { top, left }
}

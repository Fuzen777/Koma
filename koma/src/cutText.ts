import type { MouseEvent } from "react"

/**
 * Gives a badge, or any one-line text, its full text as a tooltip while that text is cut, and none otherwise. Used as
 * `onMouseOver`, which runs before the tooltip host looks for a `data-tooltip`.
 */
export function showCutTextAsTooltip(event: MouseEvent<HTMLElement>): void {
  const badge = event.currentTarget
  const label = badge.querySelector<HTMLElement>(".fui-badge-label") ?? badge
  if (label.scrollWidth > label.clientWidth) {
    badge.dataset.tooltip = label.textContent
  } else {
    delete badge.dataset.tooltip
  }
}

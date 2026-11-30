import type { Modifier } from "@dnd-kit/core"

/** Keeps a dragged row on its list's vertical axis. */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 })

import type { DropAnimation } from "@dnd-kit/core"
import type { Transition } from "motion/react"

/** Duration scale in seconds matching `--motion-*` tokens in `index.css`. */
export const MOTION_DURATION = {
  micro: 0.12,
  fast: 0.16,
  normal: 0.22,
  panel: 0.24,
} as const

/** Snappier exit durations (~70% of entrance) so closing never feels sluggish. */
export const MOTION_EXIT_DURATION = {
  fast: 0.11,
  normal: 0.14,
  panel: 0.18,
} as const

/** Cubic-bezier curves matching `--ease-*` tokens in `index.css`. */
export const MOTION_EASE = {
  out: [0.16, 1, 0.3, 1],
  in: [0.4, 0, 1, 1],
  standard: [0.2, 0, 0, 1],
} as const

/** Critically damped spring for spatial continuity (pills, active bars, card settle) without playful bounce. */
export const MOTION_SPRING = {
  settle: {
    type: "spring",
    stiffness: 500,
    damping: 38,
    mass: 0.8,
  } satisfies Transition,
} as const

export const BACKDROP_MOTION = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    transition: { duration: MOTION_EXIT_DURATION.fast, ease: MOTION_EASE.in },
  },
} as const

export const MODAL_PANEL_MOTION = {
  initial: { opacity: 0, scale: 0.97, y: 6 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.normal, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: 4,
    transition: { duration: MOTION_EXIT_DURATION.normal, ease: MOTION_EASE.in },
  },
} as const

export const DRAWER_PANEL_MOTION = {
  initial: { opacity: 0, x: 28 },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: MOTION_DURATION.panel, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    x: 28,
    transition: { duration: MOTION_EXIT_DURATION.panel, ease: MOTION_EASE.in },
  },
} as const

export const POPOVER_MOTION = {
  initial: { opacity: 0, scale: 0.97, y: -4 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: -2,
    transition: { duration: MOTION_EXIT_DURATION.fast, ease: MOTION_EASE.in },
  },
} as const

export const TOAST_MOTION = {
  initial: { opacity: 0, y: 12, scale: 0.98 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: MOTION_DURATION.normal, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    x: 18,
    scale: 0.98,
    transition: { duration: MOTION_EXIT_DURATION.normal, ease: MOTION_EASE.in },
  },
} as const

export const VIEW_ENTER_MOTION = {
  initial: { opacity: 0, y: 4 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: MOTION_EASE.out },
  },
} as const

export const BOARD_CARD_MOTION = {
  initial: { opacity: 0, scale: 0.98, y: 4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: {
    opacity: 0,
    scale: 0.98,
    transition: { duration: MOTION_EXIT_DURATION.fast, ease: MOTION_EASE.in },
  },
  transition: {
    duration: MOTION_DURATION.normal,
    ease: MOTION_EASE.out,
    layout: MOTION_SPRING.settle,
  },
} as const

export const COLLAPSE_MOTION = {
  initial: { opacity: 0, height: 0 },
  animate: {
    opacity: 1,
    height: "auto",
    transition: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard },
  },
  exit: {
    opacity: 0,
    height: 0,
    transition: { duration: MOTION_EXIT_DURATION.fast, ease: MOTION_EASE.in },
  },
} as const

/**
 * Suppresses Motion layout reflows while any `@dnd-kit` drag is active so outer sortable
 * transforms never fight inner layout transitions.
 */
export function shouldAnimateBoardLayout(isBoardDragging: boolean, isCardDragging: boolean): boolean {
  return !isBoardDragging && !isCardDragging
}

/** Smooth settle for `@dnd-kit` DragOverlay drops, disabled under Windows reduced motion. */
export function getBoardDropAnimation(reducedMotion: boolean | null): DropAnimation | null {
  if (reducedMotion) {
    return null
  }
  return {
    duration: 200,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  }
}

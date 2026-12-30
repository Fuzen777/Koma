import type { DropAnimation } from "@dnd-kit/core"
import type { Transition } from "motion/react"

/**
 * The shared motion scale of DESIGN.md in seconds, for what Motion animates itself. The matching
 * `--motion-*` tokens in `index.css` come from Fuzen-Kit.
 */
export const MOTION_DURATION = {
  micro: 0.12,
  fast: 0.18,
  normal: 0.2,
  panel: 0.34,
} as const

/** Leaving is faster than arriving. */
export const MOTION_EXIT_DURATION = {
  fast: 0.11,
  normal: 0.12,
  panel: 0.24,
} as const

/** `spring` for small controls, `out` for surfaces, `in` for exits. */
export const MOTION_EASE = {
  spring: [0.34, 1.28, 0.64, 1],
  out: [0.22, 1, 0.36, 1],
  in: [0.4, 0, 1, 1],
  standard: [0.22, 1, 0.36, 1],
} as const

/** Glides between places: `glide` for indicators, with the controls' slight spring, `settle` for cards. */
export const MOTION_SPRING = {
  glide: { duration: 0.225, ease: MOTION_EASE.spring } satisfies Transition,
  settle: { duration: 0.22, ease: MOTION_EASE.out } satisfies Transition,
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

export const DRAWER_PANEL_MOTION = {
  initial: { opacity: 0, x: "100%" },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: MOTION_DURATION.panel, ease: MOTION_EASE.out },
  },
  exit: {
    opacity: 0,
    x: "100%",
    transition: { duration: MOTION_EXIT_DURATION.panel, ease: MOTION_EASE.in },
  },
} as const

export const POPOVER_MOTION = {
  initial: { opacity: 0, scale: 0.93, y: -8 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.spring },
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: -2,
    transition: { duration: MOTION_EXIT_DURATION.fast, ease: MOTION_EASE.in },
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
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  }
}

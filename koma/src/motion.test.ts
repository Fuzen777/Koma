import { describe, expect, it } from "vitest"
import {
  BACKDROP_MOTION,
  BOARD_CARD_MOTION,
  COLLAPSE_MOTION,
  DRAWER_PANEL_MOTION,
  MODAL_PANEL_MOTION,
  MOTION_DURATION,
  MOTION_EXIT_DURATION,
  POPOVER_MOTION,
  TOAST_MOTION,
  VIEW_ENTER_MOTION,
  getBoardDropAnimation,
  shouldAnimateBoardLayout,
} from "./motion"

const mainSources = import.meta.glob<string>("./main.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
})

describe("motion tokens and helpers", () => {
  it("keeps durations monotonic and under desktop sluggishness ceilings", () => {
    expect(MOTION_DURATION.micro).toBeLessThan(MOTION_DURATION.fast)
    expect(MOTION_DURATION.fast).toBeLessThan(MOTION_DURATION.normal)
    expect(MOTION_DURATION.normal).toBeLessThan(MOTION_DURATION.panel)

    expect(MOTION_EXIT_DURATION.fast).toBeLessThanOrEqual(MOTION_DURATION.fast)
    expect(MOTION_EXIT_DURATION.normal).toBeLessThanOrEqual(MOTION_DURATION.normal)
    expect(MOTION_EXIT_DURATION.panel).toBeLessThanOrEqual(MOTION_DURATION.panel)

    for (const duration of [
      ...Object.values(MOTION_DURATION),
      ...Object.values(MOTION_EXIT_DURATION),
    ]) {
      expect(duration).toBeGreaterThan(0)
      expect(duration).toBeLessThanOrEqual(0.28)
    }
  })

  it("defines enter/exit presets cleanly and keeps view navigation non-blocking", () => {
    for (const preset of [
      BACKDROP_MOTION,
      MODAL_PANEL_MOTION,
      DRAWER_PANEL_MOTION,
      POPOVER_MOTION,
      TOAST_MOTION,
      BOARD_CARD_MOTION,
      COLLAPSE_MOTION,
    ]) {
      expect(preset.initial).toBeDefined()
      expect(preset.animate).toBeDefined()
      expect(preset.exit).toBeDefined()
    }

    expect(VIEW_ENTER_MOTION.initial).toBeDefined()
    expect(VIEW_ENTER_MOTION.animate).toBeDefined()
    expect("exit" in VIEW_ENTER_MOTION).toBe(false)
  })

  it("suppresses board layout animations while any drag is active", () => {
    expect(shouldAnimateBoardLayout(false, false)).toBe(true)
    expect(shouldAnimateBoardLayout(true, false)).toBe(false)
    expect(shouldAnimateBoardLayout(false, true)).toBe(false)
    expect(shouldAnimateBoardLayout(true, true)).toBe(false)
  })

  it("disables DragOverlay drop animation under reduced motion", () => {
    expect(getBoardDropAnimation(false)).toEqual({
      duration: 200,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    })
    expect(getBoardDropAnimation(null)).toEqual({
      duration: 200,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    })
    expect(getBoardDropAnimation(true)).toBeNull()
  })

  it("wraps the application root in user-controlled MotionConfig reducedMotion", () => {
    const mainSource = mainSources["./main.tsx"]
    expect(mainSource).toBeDefined()
    expect(mainSource).toContain('<MotionConfig reducedMotion="user">')
  })
})

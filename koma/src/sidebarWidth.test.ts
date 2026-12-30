import { describe, expect, it } from "vitest"
import {
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  maxSidebarWidth,
  resolveSidebarWidth,
} from "./sidebarWidth"

describe("sidebarWidth", () => {
  it("uses the default width when no saved width is provided", () => {
    expect(resolveSidebarWidth(undefined)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(resolveSidebarWidth(null)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(resolveSidebarWidth(undefined, 1200)).toBe(SIDEBAR_DEFAULT_WIDTH)
  })

  it("clamps widths between 180 and 420 and rounds fractional values", () => {
    expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN_WIDTH)
    expect(clampSidebarWidth(500)).toBe(SIDEBAR_MAX_WIDTH)
    expect(clampSidebarWidth(275.6)).toBe(276)
  })

  it("caps maximum width at 45% of the viewport without inverting min bounds", () => {
    expect(maxSidebarWidth(600)).toBe(270)
    expect(clampSidebarWidth(400, 600)).toBe(270)
    expect(maxSidebarWidth(1200)).toBe(SIDEBAR_MAX_WIDTH)
    expect(clampSidebarWidth(500, 1200)).toBe(SIDEBAR_MAX_WIDTH)
    expect(maxSidebarWidth(300)).toBe(SIDEBAR_MIN_WIDTH)
    expect(resolveSidebarWidth(320, 300)).toBe(SIDEBAR_MIN_WIDTH)
  })

  it("falls back safely on non-finite values", () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY, 1000)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(clampSidebarWidth(Number.NaN, 300)).toBe(SIDEBAR_MIN_WIDTH)
  })
})

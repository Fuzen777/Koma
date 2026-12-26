import { describe, expect, it } from "vitest"
import {
  CHECKS_RAIL_DEFAULT_WIDTH,
  CHECKS_RAIL_FALLBACK_MAX_WIDTH,
  CHECKS_RAIL_MIN_WIDTH,
  clampChecksRailWidth,
  maxChecksRailWidth,
  resolveChecksRailWidth,
} from "./checksRailWidth"

describe("checksRailWidth", () => {
  it("uses a roomier 380px default and clamps safely across container sizes", () => {
    expect(CHECKS_RAIL_DEFAULT_WIDTH).toBe(380)
    expect(maxChecksRailWidth(1200)).toBe(660)
    expect(maxChecksRailWidth(800)).toBe(440)
    expect(maxChecksRailWidth(700)).toBe(340)
    expect(maxChecksRailWidth(500)).toBe(CHECKS_RAIL_MIN_WIDTH)
    expect(maxChecksRailWidth(undefined)).toBe(CHECKS_RAIL_FALLBACK_MAX_WIDTH)

    expect(clampChecksRailWidth(100, 1200)).toBe(CHECKS_RAIL_MIN_WIDTH)
    expect(clampChecksRailWidth(900, 1200)).toBe(660)
    expect(clampChecksRailWidth(412.6, 1200)).toBe(413)
    expect(clampChecksRailWidth(Number.NaN, 1200)).toBe(CHECKS_RAIL_DEFAULT_WIDTH)

    expect(resolveChecksRailWidth(null, 1200)).toBe(380)
    expect(resolveChecksRailWidth(undefined, 700)).toBe(340)
    expect(resolveChecksRailWidth(480, 1200)).toBe(480)
  })
})

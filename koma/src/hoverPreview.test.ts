import { describe, expect, it } from "vitest"
import { computeHoverCardPosition } from "./hoverPreview"

describe("computeHoverCardPosition", () => {
  const viewport = { width: 1200, height: 800 }
  const card = { width: 320, height: 220 }

  it("places card to the right of anchor when space allows", () => {
    const pos = computeHoverCardPosition(
      { top: 120, left: 100, right: 360, bottom: 200, width: 260, height: 80 },
      card,
      viewport,
    )
    expect(pos.left).toBe(370)
    expect(pos.top).toBe(120)
  })

  it("flips to left side when right edge would clip and clamps vertically inside viewport", () => {
    const pos = computeHoverCardPosition(
      { top: 700, left: 900, right: 1160, bottom: 780, width: 260, height: 80 },
      card,
      viewport,
    )
    expect(pos.left).toBe(570)
    expect(pos.top).toBe(800 - 220 - 12)
  })
})

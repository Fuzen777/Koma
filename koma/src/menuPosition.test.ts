import { describe, expect, it } from "vitest"
import { clampMenuPosition } from "./menuPosition"

const viewport = { viewportWidth: 1000, viewportHeight: 800 }

describe("clampMenuPosition", () => {
  it("keeps the menu at the pointer when it fits", () => {
    expect(clampMenuPosition({ anchorX: 100, anchorY: 120, width: 200, height: 150, ...viewport }))
      .toEqual({ left: 100, top: 120 })
  })

  it("opens to the left and above the pointer near the bottom-right corner", () => {
    expect(clampMenuPosition({ anchorX: 950, anchorY: 780, width: 200, height: 150, ...viewport }))
      .toEqual({ left: 750, top: 630 })
  })

  it("flips a submenu to the left of its parent row when the right side has no room", () => {
    expect(
      clampMenuPosition({
        anchorX: 900,
        anchorY: 100,
        flipAnchorX: 700,
        width: 200,
        height: 150,
        ...viewport,
      }),
    ).toEqual({ left: 500, top: 100 })
  })

  it("never leaves the window, even for menus taller than the space left", () => {
    expect(clampMenuPosition({ anchorX: 10, anchorY: 50, width: 200, height: 900, ...viewport }))
      .toEqual({ left: 10, top: 4 })
  })
})

import { describe, expect, it } from "vitest"
import { iconLabelsFit, splitCardLabels, toggleIconOnlyLabel } from "./cardLabels"

describe("splitCardLabels", () => {
  it("keeps every label as text until one is set to its icon", () => {
    const labels = ["agent-ready", "design", "fuzen-kit"]
    expect(splitCardLabels(labels, undefined)).toEqual({ icons: [], text: labels })
    expect(splitCardLabels(labels, ["design"])).toEqual({
      icons: ["design"],
      text: ["agent-ready", "fuzen-kit"],
    })
  })

  it("never hides the text of a label without an icon, and ignores case", () => {
    expect(splitCardLabels(["Design", "fuzen-kit"], ["design", "fuzen-kit"])).toEqual({
      icons: ["Design"],
      text: ["fuzen-kit"],
    })
  })
})

describe("iconLabelsFit", () => {
  it("counts each icon with its gap, up to the last pixel", () => {
    const widths = { header: 258, left: 130, right: 80 }
    expect(iconLabelsFit(widths, 2)).toBe(true)
    expect(iconLabelsFit({ ...widths, header: 257 }, 2)).toBe(false)
    expect(iconLabelsFit(widths, 3)).toBe(false)
  })
})

describe("toggleIconOnlyLabel", () => {
  it("adds and removes one label and keeps the others", () => {
    expect(toggleIconOnlyLabel(undefined, "design", true)).toEqual(["design"])
    expect(toggleIconOnlyLabel(["design"], "quick-win", true)).toEqual(["quick-win", "design"])
    expect(toggleIconOnlyLabel(["quick-win", "design"], "design", false)).toEqual(["quick-win"])
  })
})

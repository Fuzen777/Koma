import { describe, expect, it } from "vitest"
import {
  PROJECT_COLORS,
  PROJECT_COLOR_HEX_DARK,
  PROJECT_COLOR_HEX_LIGHT,
  isCustomProjectColor,
  normalizeProjectColorOnCommit,
  projectColorPresets,
  projectColorStyle,
  projectColorToHex,
  resolveProjectColor,
  splitTaskId,
} from "./projectColor"

describe("project colors", () => {
  it("maps palette names to tokens and keeps valid hex values", () => {
    expect(resolveProjectColor("blue")).toBe("var(--color-hue-blue)")
    expect(resolveProjectColor("#1A2b3c")).toBe("#1A2b3c")
    expect(isCustomProjectColor("#1A2b3c")).toBe(true)
  })

  it("treats missing or invalid colors as no color", () => {
    expect(resolveProjectColor(undefined)).toBeNull()
    expect(resolveProjectColor("navy")).toBeNull()
    expect(resolveProjectColor("#12345")).toBeNull()
    expect(isCustomProjectColor("blue")).toBe(false)
  })

  it("splits task IDs at the last dash", () => {
    expect(splitTaskId("KOMA-056")).toEqual({ prefix: "KOMA-", rest: "056" })
    expect(splitTaskId("MY-APP-7")).toEqual({ prefix: "MY-APP-", rest: "7" })
    expect(splitTaskId("odd")).toEqual({ prefix: "", rest: "odd" })
  })

  it("exposes resolved colors as --project-color CSS custom property", () => {
    expect(projectColorStyle("var(--color-hue-blue)")).toEqual({
      "--project-color": "var(--color-hue-blue)",
    })
    expect(projectColorStyle("#1A2b3c")).toEqual({
      "--project-color": "#1A2b3c",
    })
    expect(projectColorStyle(null)).toBeUndefined()
  })

  it("builds theme-appropriate preset lists for all 12 hues", () => {
    const labels = Object.fromEntries(PROJECT_COLORS.map((name) => [name, name])) as Record<
      (typeof PROJECT_COLORS)[number],
      string
    >
    const light = projectColorPresets(false, labels)
    const dark = projectColorPresets(true, labels)
    expect(light).toHaveLength(12)
    expect(dark).toHaveLength(12)
    expect(light[0]).toEqual({ hex: PROJECT_COLOR_HEX_LIGHT.red, label: "red" })
    expect(dark[0]).toEqual({ hex: PROJECT_COLOR_HEX_DARK.red, label: "red" })
  })

  it("maps palette keys to active theme hex and keeps custom hex values lowercase", () => {
    expect(projectColorToHex("teal", false)).toBe(PROJECT_COLOR_HEX_LIGHT.teal)
    expect(projectColorToHex("teal", true)).toBe(PROJECT_COLOR_HEX_DARK.teal)
    expect(projectColorToHex("#7C3AED", false)).toBe("#7c3aed")
    expect(projectColorToHex(undefined, false)).toBe(PROJECT_COLOR_HEX_LIGHT.blue)
  })

  it("normalizes exact preset hexes back to named keys on commit", () => {
    expect(normalizeProjectColorOnCommit(PROJECT_COLOR_HEX_LIGHT.green, false)).toBe("green")
    expect(normalizeProjectColorOnCommit(PROJECT_COLOR_HEX_DARK.green, true)).toBe("green")
    expect(normalizeProjectColorOnCommit(PROJECT_COLOR_HEX_LIGHT.amber.toUpperCase(), true)).toBe(
      "amber",
    )
    expect(normalizeProjectColorOnCommit("#7C3AED", true)).toBe("#7c3aed")
  })
})

import { describe, expect, it } from "vitest"
import {
  isCustomProjectColor,
  projectColorStyle,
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
})

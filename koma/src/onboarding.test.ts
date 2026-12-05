import { describe, expect, it } from "vitest"
import { shouldAutoOpenOnboarding } from "./onboarding"

describe("setup wizard auto-open", () => {
  it("opens once on a first launch with nothing tracked", () => {
    expect(shouldAutoOpenOnboarding(true, 0, false)).toBe(true)
    expect(shouldAutoOpenOnboarding(true, 0, true)).toBe(false)
  })

  it("waits for the project list and stays closed when projects exist", () => {
    expect(shouldAutoOpenOnboarding(false, 0, false)).toBe(false)
    expect(shouldAutoOpenOnboarding(true, 2, false)).toBe(false)
  })
})

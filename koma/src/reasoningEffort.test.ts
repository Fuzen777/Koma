import { describe, expect, it } from "vitest"
import { REASONING_EFFORT_BARS, describeReasoningEffort } from "./reasoningEffort"

describe("describeReasoningEffort", () => {
  it("ranks the known levels", () => {
    const bars = ["low", "medium", "high", "xhigh", "max"].map(
      (level) => describeReasoningEffort(level)?.filledBars,
    )
    expect(bars).toEqual([1, 2, 3, 4, REASONING_EFFORT_BARS])
    expect(describeReasoningEffort("xhigh")?.label).toBe("Extra High")
  })

  it("names a level it can't rank without a meter", () => {
    expect(describeReasoningEffort("turbo")).toEqual({ label: "turbo", filledBars: null })
  })

  it("shows nothing when the effort wasn't recorded", () => {
    expect(describeReasoningEffort(undefined)).toBeNull()
    expect(describeReasoningEffort(" ")).toBeNull()
  })
})

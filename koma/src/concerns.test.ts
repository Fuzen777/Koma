import { describe, expect, it } from "vitest"
import { buildConcernDescription, sectionFirstLine } from "./concerns"

describe("concerns", () => {
  it("builds the three sections and reads the trigger back", () => {
    const body = buildConcernDescription([
      "Library path can vanish.",
      "",
      "A user reports a missing library.",
    ])
    expect(body).toBe(
      "## Observation\n\nLibrary path can vanish.\n\n## Trigger to Act\n\nA user reports a missing library.",
    )
    expect(sectionFirstLine(body, "Trigger to Act")).toBe("A user reports a missing library.")
    expect(sectionFirstLine(body, "Why It Matters")).toBeNull()
  })
})

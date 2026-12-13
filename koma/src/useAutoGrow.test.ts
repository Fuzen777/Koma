import { describe, expect, it } from "vitest"
import { computeFocusGrowMetrics, FOCUS_GROW_MIN_MAX_HEIGHT } from "./useAutoGrow"

const changelogFieldSources = import.meta.glob<string>("./components/ChangelogEntryField.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
})

describe("computeFocusGrowMetrics", () => {
  it("fits short content without internal scrolling", () => {
    expect(
      computeFocusGrowMetrics({
        scrollHeight: 140,
        borderHeight: 2,
        viewportHeight: 900,
      }),
    ).toEqual({
      height: 142,
      maxHeight: 405,
      overflowY: "hidden",
    })
  })

  it("caps growth at 45% of viewport height and enables internal scrolling beyond the cap", () => {
    expect(
      computeFocusGrowMetrics({
        scrollHeight: 620,
        borderHeight: 2,
        viewportHeight: 800,
      }),
    ).toEqual({
      height: 360,
      maxHeight: 360,
      overflowY: "auto",
    })
  })

  it("enforces a minimum max-height floor on very short viewports", () => {
    expect(
      computeFocusGrowMetrics({
        scrollHeight: 200,
        borderHeight: 2,
        viewportHeight: 160,
      }),
    ).toEqual({
      height: FOCUS_GROW_MIN_MAX_HEIGHT,
      maxHeight: FOCUS_GROW_MIN_MAX_HEIGHT,
      overflowY: "auto",
    })
  })
})

describe("ChangelogEntryField auto-grow behavior", () => {
  it("uses always-fitting useAutoGrow instead of focus-only AutoGrowTextarea", () => {
    const source = changelogFieldSources["./components/ChangelogEntryField.tsx"]
    expect(source).toBeDefined()
    expect(source).toContain("useAutoGrow(")
    expect(source).not.toContain("AutoGrowTextarea")
    expect(source).toContain("rows={2}")
  })
})

import { describe, expect, it } from "vitest"
import {
  ACTION_ICONS,
  isActionLabelExpanded,
  nextLearnedIconActions,
  type ActionIconId,
} from "./actionIcons"

describe("actionIcons", () => {
  it("expands unlearned actions until hovered once, and honors Always Show Labels", () => {
    expect(
      isActionLabelExpanded({
        actionId: "quickWin",
        learnedActions: [],
        alwaysShowLabels: false,
        hoveredOrFocused: false,
      }),
    ).toBe(true)

    expect(
      isActionLabelExpanded({
        actionId: "quickWin",
        learnedActions: ["quickWin"],
        alwaysShowLabels: false,
        hoveredOrFocused: false,
      }),
    ).toBe(false)

    expect(
      isActionLabelExpanded({
        actionId: "quickWin",
        learnedActions: ["quickWin"],
        alwaysShowLabels: false,
        hoveredOrFocused: true,
      }),
    ).toBe(true)

    expect(
      isActionLabelExpanded({
        actionId: "quickWin",
        learnedActions: ["quickWin"],
        alwaysShowLabels: true,
        hoveredOrFocused: false,
      }),
    ).toBe(true)

    expect(
      isActionLabelExpanded({
        actionId: "publishToGithub",
        learnedActions: ["publishToGithub"],
        alwaysShowLabels: false,
        hoveredOrFocused: false,
        forceExpanded: true,
      }),
    ).toBe(true)
  })

  it("appends learned action IDs idempotently and exposes all 15 inventory icons", () => {
    expect(nextLearnedIconActions(["quickWin"], "quickWin")).toBeNull()
    expect(nextLearnedIconActions(["quickWin"], "markDone")).toEqual(["quickWin", "markDone"])
    const ids = Object.keys(ACTION_ICONS) as ActionIconId[]
    expect(ids).toHaveLength(15)
  })
})

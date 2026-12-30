import { isLearnedLabelShown } from "@fuzen/ui/core"
import { describe, expect, it } from "vitest"
import { ACTION_ICONS, actionUses } from "./actionIcons"

describe("actionIcons", () => {
  it("counts an action's clicks, and keeps learned what a hover taught before", () => {
    expect(actionUses("quickWin", undefined, undefined)).toBe(0)
    expect(actionUses("quickWin", { quickWin: 2 }, ["markDone"])).toBe(2)
    expect(isLearnedLabelShown({ uses: actionUses("quickWin", { quickWin: 2 }, []) })).toBe(true)
    expect(isLearnedLabelShown({ uses: actionUses("quickWin", {}, ["quickWin"]) })).toBe(false)
  })

  it("exposes all 15 inventory icons", () => {
    expect(Object.keys(ACTION_ICONS)).toHaveLength(15)
  })
})

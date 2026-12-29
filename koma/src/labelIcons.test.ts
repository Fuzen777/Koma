import { expect, it } from "vitest"
import { BUILTIN_LABEL_ICONS } from "./labelIcons"
import { isBuiltinLabelId } from "./taxonomyColors"

it("gives an icon to every built-in label and to nothing else", () => {
  const builtins = [
    "quick-win",
    "conditional",
    "maybe",
    "later",
    "design",
    "agent-ready",
    "breaking-change",
    "epic",
    "milestone",
    "ongoing",
    "sent-back",
  ]
  expect(Object.keys(BUILTIN_LABEL_ICONS).sort()).toEqual([...builtins].sort())
  expect(builtins.every(isBuiltinLabelId)).toBe(true)
})

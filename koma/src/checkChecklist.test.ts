import { describe, expect, it } from "vitest"
import {
  appendUncheckedToEvidence,
  parseCheckChecklist,
  summarizeCheckChecklist,
} from "./checkChecklist"

describe("checkChecklist", () => {
  it("returns no items for plain numbered or bulleted steps", () => {
    const md = "1. Open app\n2. Click Save\n- Verify toast"
    expect(parseCheckChecklist(md)).toEqual([])
    expect(summarizeCheckChecklist(md)).toEqual({
      total: 0,
      checked: 0,
      uncheckedTexts: [],
    })
  })

  it("parses mixed, indented, and numbered checklist items while skipping fenced blocks", () => {
    const md = [
      "- [x] First step",
      "  * [ ] Nested step",
      "1. [X] Uppercase checked",
      "```md",
      "- [ ] Ignored inside backtick fence",
      "```",
      "~~~markdown",
      "- [ ] Ignored inside tilde fence",
      "~~~",
      "+ [ ]",
      "- [ ] Final step",
    ].join("\n")

    expect(parseCheckChecklist(md)).toEqual([
      { index: 0, checked: true, text: "First step" },
      { index: 1, checked: false, text: "Nested step" },
      { index: 2, checked: true, text: "Uppercase checked" },
      { index: 3, checked: false, text: "" },
      { index: 4, checked: false, text: "Final step" },
    ])

    expect(summarizeCheckChecklist(md)).toEqual({
      total: 5,
      checked: 2,
      uncheckedTexts: ["Nested step", "Step 4", "Final step"],
    })
  })

  it("appends unchecked items into evidence non-destructively", () => {
    expect(appendUncheckedToEvidence("Keep this", [], "Unchecked steps:")).toBe("Keep this")
    expect(appendUncheckedToEvidence("   ", ["A", "B"], "Unchecked steps:")).toBe(
      "Unchecked steps:\n- A\n- B",
    )
    expect(appendUncheckedToEvidence("Saw flicker on tab 2.", ["A", "B"], "Unchecked steps:")).toBe(
      "Saw flicker on tab 2.\n\nUnchecked steps:\n- A\n- B",
    )
  })
})

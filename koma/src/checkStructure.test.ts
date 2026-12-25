import { describe, expect, it } from "vitest"
import type { Check } from "./bindings/Check"
import type { CheckRun } from "./bindings/CheckRun"
import {
  buildLastHumanItemHints,
  buildRunItemInputs,
  computeCheckCoverage,
  computeRunCoverage,
  convertLegacyCheckToSections,
  getEffectiveSections,
  hasUntestedItemsInLatestHumanRun,
  normalizeCheckSections,
  parseLegacyCheckItems,
} from "./checkStructure"

function makeStructuredCheck(): Check {
  return {
    schema_version: 1,
    id: "structured",
    title: "Structured Check",
    sections: {
      main: [
        {
          header: "Core Flow",
          items: [
            { id: "m-1", text: "Open view", expected: "Renders cleanly" },
            { id: "m-2", text: "Click save" },
          ],
        },
      ],
      sub: [
        {
          header: "Edge Cases",
          items: [{ id: "s-1", text: "Resize narrow" }],
        },
      ],
    },
    steps: "",
    expected: "",
    tasks: [],
    runs: [],
    created_at: "2026-12-25T00:00:00Z",
    updated_at: "2026-12-25T00:00:00Z",
  }
}

describe("checkStructure", () => {
  it("parses numbered, bullet, and task-list Markdown outside code fences", () => {
    const markdown = [
      "1. Open settings.",
      "2) Toggle dark mode.",
      "```md",
      "- Not a step",
      "```",
      "- [ ] Verify border contrast.",
      "* Close dialog.",
    ].join("\n")

    expect(parseLegacyCheckItems(markdown).map((item) => item.text)).toEqual([
      "Open settings.",
      "Toggle dark mode.",
      "Verify border contrast.",
      "Close dialog.",
    ])
  })

  it("synthesizes legacy Main items and converts paired expected lines without losing text", () => {
    const legacy: Check = {
      schema_version: 1,
      id: "legacy",
      title: "Legacy",
      steps: "1. Open modal.\n2. Press Escape.",
      expected: "1. Modal opens.\n2. Modal closes.",
      tasks: [],
      runs: [],
      created_at: "2026-12-25T00:00:00Z",
      updated_at: "2026-12-25T00:00:00Z",
    }

    const effective = getEffectiveSections(legacy)
    expect(effective.isLegacy).toBe(true)
    expect(effective.sections.main[0].items).toHaveLength(2)

    const paired = convertLegacyCheckToSections(legacy)
    expect(paired.remainingExpected).toBe("")
    expect(paired.sections.main[0].items[0].expected).toBe("Modal opens.")
    expect(paired.sections.main[0].items[1].expected).toBe("Modal closes.")

    const unpaired = convertLegacyCheckToSections({
      steps: "1. First step.\n2. Second step.",
      expected: "Everything aligns neatly.",
    })
    expect(unpaired.remainingExpected).toBe("Everything aligns neatly.")
    expect(unpaired.sections.main[0].items[0].expected).toBeUndefined()
  })

  it("derives passed when all Main items pass even if Sub items remain untested", () => {
    const check = makeStructuredCheck()
    const sections = check.sections!

    const emptyCov = computeCheckCoverage(sections, {})
    expect(emptyCov.derivedResult).toBe("partial")
    expect(emptyCov.untested).toBe(3)

    const mainOnlyCov = computeCheckCoverage(sections, { "m-1": "passed", "m-2": "passed" })
    expect(mainOnlyCov.allMainPassed).toBe(true)
    expect(mainOnlyCov.allPassed).toBe(false)
    expect(mainOnlyCov.derivedResult).toBe("passed")
    expect(mainOnlyCov.sub.untested).toBe(1)

    const failedSubCov = computeCheckCoverage(sections, {
      "m-1": "passed",
      "m-2": "passed",
      "s-1": "failed",
    })
    expect(failedSubCov.derivedResult).toBe("failed")
    expect(failedSubCov.anyFailed).toBe(true)
  })

  it("computes coverage and ghost hints from the latest human run snapshot", () => {
    const check = makeStructuredCheck()
    const humanRun: CheckRun = {
      id: "r1",
      result: "partial",
      evidence: "",
      author: "Fuzen",
      author_type: "human",
      ran_at: "2026-12-25T10:00:00Z",
      item_results: buildRunItemInputs(
        check.sections!,
        { "m-1": "passed", "m-2": "failed" },
        { "m-2": "Button stayed disabled" },
      ).map((item) => ({
        item_id: item.item_id,
        tier: item.tier!,
        header: item.header,
        text: item.text!,
        expected: item.expected,
        status: item.status,
        note: item.note,
      })),
    }
    check.runs.push(humanRun)

    const coverage = computeRunCoverage(humanRun)
    expect(coverage?.main).toEqual({ total: 2, passed: 1, failed: 1, untested: 0 })
    expect(coverage?.sub).toEqual({ total: 1, passed: 0, failed: 0, untested: 1 })
    expect(
      hasUntestedItemsInLatestHumanRun({ check, last_run: humanRun, outstanding_for: [] }),
    ).toBe(true)

    const hints = buildLastHumanItemHints(check)
    expect(hints.get("m-1")).toBeUndefined()
    expect(hints.get("m-2")).toBe("failed")
    expect(hints.get("s-1")).toBe("untested")
  })

  it("normalizes sections by dropping blanks and ensuring unique item IDs", () => {
    const normalized = normalizeCheckSections({
      main: [
        { header: "  ", items: [{ id: "dup", text: "   " }] },
        {
          header: " Core ",
          items: [
            { id: "dup", text: "First", expected: "  " },
            { id: "dup", text: "Second", expected: " Works " },
          ],
        },
      ],
      sub: [],
    })
    expect(normalized.main).toHaveLength(1)
    expect(normalized.main[0].header).toBe("Core")
    expect(normalized.main[0].items[0].id).toBe("dup")
    expect(normalized.main[0].items[0].expected).toBeUndefined()
    expect(normalized.main[0].items[1].id).toBe("m-1")
    expect(normalized.main[0].items[1].expected).toBe("Works")
  })
})

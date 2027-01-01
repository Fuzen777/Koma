import { describe, expect, it } from "vitest"
import type { CheckSections } from "./bindings/CheckSections"
import {
  EMPTY_CHECK_DRAFT,
  currentCheckDraft,
  isCheckStarted,
  isDraftOutdated,
  withCheckDraft,
  type CheckDraft,
} from "./checkDrafts"

const sections = {
  main: [{ items: [{ id: "a", text: "A" }] }],
  sub: [{ items: [{ id: "b", text: "B" }] }],
} as CheckSections
const NOW = "2026-12-29T10:00:00.000Z"
const ticked = (id: string) => (previous: CheckDraft): CheckDraft => ({
  ...previous,
  states: { ...previous.states, [id]: "passed" },
})

describe("check drafts", () => {
  it("start over once a pass is logged after their last change", () => {
    const draft = withCheckDraft({}, "p/one", ticked("a"), NOW)["p/one"]
    expect(currentCheckDraft(draft, undefined)).toBe(draft)
    expect(currentCheckDraft(draft, "2026-12-29T09:59:59Z")).toBe(draft)
    expect(currentCheckDraft(draft, "2026-12-29T10:00:01Z")).toBeUndefined()
  })

  it("keeps each check's ticks apart and drops a draft once it is blank", () => {
    const one = withCheckDraft({}, "p/one", ticked("a"), NOW)
    const both = withCheckDraft(one, "p/two", ticked("b"), NOW)
    expect(both["p/one"].states).toEqual({ a: "passed" })
    expect(both["p/one"].updatedAt).toBe(NOW)

    const unticked = withCheckDraft(
      both,
      "p/one",
      (previous) => ({ ...previous, states: { a: "untested" } }),
      NOW,
    )
    expect(Object.keys(unticked)).toEqual(["p/two"])
    expect(withCheckDraft(unticked, "p/two", () => EMPTY_CHECK_DRAFT, NOW)).toEqual({})
  })

  it("counts as started from ticks on current items, a summary, or a chosen result", () => {
    expect(isCheckStarted(undefined, sections)).toBe(false)
    expect(isCheckStarted(ticked("a")(EMPTY_CHECK_DRAFT), sections)).toBe(true)
    expect(isCheckStarted(ticked("removed")(EMPTY_CHECK_DRAFT), sections)).toBe(false)
    expect(isCheckStarted({ ...EMPTY_CHECK_DRAFT, evidence: "Half done" }, sections)).toBe(true)
    expect(isCheckStarted({ ...EMPTY_CHECK_DRAFT, resultOverride: "partial" }, sections)).toBe(true)
  })

  it("is outdated only when a task re-entered Review after the last change", () => {
    const draft = { ...ticked("a")(EMPTY_CHECK_DRAFT), updatedAt: NOW }
    expect(isDraftOutdated(draft, ["2026-12-29T09:00:00Z", null, undefined])).toBe(false)
    expect(isDraftOutdated(draft, ["2026-12-29T09:00:00Z", "2026-12-29T11:00:00Z"])).toBe(true)
    expect(isDraftOutdated(EMPTY_CHECK_DRAFT, ["2026-12-29T11:00:00Z"])).toBe(false)
  })
})

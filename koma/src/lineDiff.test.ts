import { describe, expect, it } from "vitest"
import {
  annotateInlineDiffs,
  collapseUnchangedLines,
  diffLines,
  withEditedAgentNotes,
} from "./lineDiff"

describe("diffLines", () => {
  it("keeps shared lines and marks removed and added ones in order", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ])
  })

  it("treats identical texts as unchanged", () => {
    expect(diffLines("x\r\ny", "x\ny").every((line) => line.kind === "same")).toBe(true)
  })
})

describe("collapseUnchangedLines", () => {
  it("keeps 1 line of context, collapses runs of 2+ hidden lines, and keeps 1-line gaps visible", () => {
    const lines = diffLines(
      "L1\nL2\nL3\nL4\nold5\nL6\nL7\nL8\nold9\nL10\nL11\nL12",
      "L1\nL2\nL3\nL4\nnew5\nL6\nL7\nL8\nnew9\nL10\nL11\nL12",
    )
    const collapsed = collapseUnchangedLines(lines, 1)
    expect(collapsed.map((entry) => (entry.kind === "collapsed" ? `[${entry.count}]` : entry.line.text))).toEqual([
      "[3]",
      "L4",
      "old5",
      "new5",
      "L6",
      "L7",
      "L8",
      "old9",
      "new9",
      "L10",
      "[2]",
    ])
  })

  it("returns all lines when there are no changes", () => {
    const lines = diffLines("A\nB\nC", "A\nB\nC")
    expect(collapseUnchangedLines(lines, 1)).toHaveLength(3)
  })
})

describe("annotateInlineDiffs", () => {
  it("highlights changed words inside paired removed/added lines and skips unrelated lines", () => {
    const enhanced = annotateInlineDiffs([
      { kind: "removed", text: "- Run `koma prime` to inspect." },
      { kind: "removed", text: "Completely different line" },
      { kind: "added", text: "- Use `koma_prime` to inspect." },
      { kind: "added", text: "Unrelated replacement" },
    ])

    expect(enhanced[0].spans).toEqual([
      { text: "- ", changed: false },
      { text: "Run", changed: true },
      { text: " `", changed: false },
      { text: "koma prime", changed: true },
      { text: "` to inspect.", changed: false },
    ])
    expect(enhanced[2].spans).toEqual([
      { text: "- ", changed: false },
      { text: "Use", changed: true },
      { text: " `", changed: false },
      { text: "koma_prime", changed: true },
      { text: "` to inspect.", changed: false },
    ])
    expect(enhanced[1].spans).toBeUndefined()
    expect(enhanced[3].spans).toBeUndefined()
  })
})

describe("withEditedAgentNotes", () => {
  const baseSection = [
    "<!-- koma:start -->",
    "## Issue Tracking (Koma)",
    "",
    "- Never edit `.tasks/` by hand.",
    "- Saved project note.",
    "<!-- koma:end -->",
  ].join("\n")

  it("replaces saved notes with edited notes using bullet/paragraph rules", () => {
    expect(
      withEditedAgentNotes(baseSection, "- Saved project note.", "- Saved project note.\n- Kept custom."),
    ).toBe(
      [
        "<!-- koma:start -->",
        "## Issue Tracking (Koma)",
        "",
        "- Never edit `.tasks/` by hand.",
        "- Saved project note.",
        "- Kept custom.",
        "<!-- koma:end -->",
      ].join("\n"),
    )

    expect(withEditedAgentNotes(baseSection, "- Saved project note.", "Paragraph note.")).toBe(
      [
        "<!-- koma:start -->",
        "## Issue Tracking (Koma)",
        "",
        "- Never edit `.tasks/` by hand.",
        "",
        "Paragraph note.",
        "<!-- koma:end -->",
      ].join("\n"),
    )

    expect(withEditedAgentNotes(baseSection, "- Saved project note.", "")).toBe(
      [
        "<!-- koma:start -->",
        "## Issue Tracking (Koma)",
        "",
        "- Never edit `.tasks/` by hand.",
        "<!-- koma:end -->",
      ].join("\n"),
    )
  })
})

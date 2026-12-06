import { describe, expect, it } from "vitest"
import { diffLines } from "./lineDiff"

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

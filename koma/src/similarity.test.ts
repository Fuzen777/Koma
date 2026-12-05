import { describe, expect, it } from "vitest"
import { MIN_SIMILARITY, meaningfulWords, titleOverlap } from "./similarity"
import { standInSimilarTasks } from "./standIns"

describe("similarity", () => {
  it("keeps meaningful words and matches word prefixes", () => {
    expect(meaningfulWords("Add the Sort-By menu to the board")).toEqual([
      "add",
      "sort",
      "menu",
      "board",
    ])
    const words = meaningfulWords("Sorting board cards")
    expect(titleOverlap(words, "Sort the board by priority")).toBeGreaterThanOrEqual(MIN_SIMILARITY)
    expect(titleOverlap(words, "Export settings")).toBe(0)
  })

  it("suggests look-alike stand-in tasks, same project first", () => {
    const found = standInSimilarTasks({ title: "WASAPI exclusive buffer handoff" })
    expect(found[0]?.task.id).toBe("KOTO-001")
    expect(standInSimilarTasks({ title: "zzz qqq" })).toEqual([])
  })
})

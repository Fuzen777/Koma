import { describe, expect, it } from "vitest"
import { parseFoldedSections } from "./templatesViewState"

describe("folded sections of the Templates list", () => {
  it("keeps only the sections that exist", () => {
    expect(parseFoldedSections('["checks","gone",1]')).toEqual(["checks"])
  })

  it("starts unfolded when nothing valid was saved", () => {
    expect(parseFoldedSections(null)).toEqual([])
    expect(parseFoldedSections("{broken")).toEqual([])
    expect(parseFoldedSections('{"checks":true}')).toEqual([])
  })
})

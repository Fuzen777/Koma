import { describe, expect, it } from "vitest"
import { moveItemById } from "./listOrder"

describe("moveItemById", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }]

  it("moves an item to the position of another", () => {
    expect(moveItemById(items, "a", "c")?.map((item) => item.id)).toEqual(["b", "c", "a"])
    expect(moveItemById(items, "c", "a")?.map((item) => item.id)).toEqual(["c", "a", "b"])
  })

  it("returns null when nothing moves", () => {
    expect(moveItemById(items, "a", "a")).toBeNull()
    expect(moveItemById(items, "a", "missing")).toBeNull()
  })
})

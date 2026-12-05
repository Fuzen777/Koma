import { describe, expect, it } from "vitest"
import { LUCIDE_ICONS, searchIconNames } from "./projectIcons"

describe("project icon search", () => {
  it("finds icons by name, prefix matches first", () => {
    const results = searchIconNames("book open", 50)
    expect(results[0]).toBe("BookOpen")
    expect(results.every((name) => name.toLowerCase().includes("bookopen"))).toBe(true)
  })

  it("limits results and knows the default icon", () => {
    expect(searchIconNames("", 12)).toHaveLength(12)
    expect(LUCIDE_ICONS.FolderGit2).toBeDefined()
  })
})

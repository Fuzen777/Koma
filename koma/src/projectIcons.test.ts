import { ITEM_ICON_NAMES } from "@fuzen/ui/core"
import { describe, expect, it } from "vitest"
import {
  LUCIDE_ICONS,
  getChangelogLucideIcon,
  pascalToKebabIconName,
  searchChangelogIconNames,
  searchIconNames,
} from "./projectIcons"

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

  it("converts PascalCase names to kebab-case and pins curated changelog icons first", () => {
    expect(pascalToKebabIconName("AppWindow")).toBe("app-window")
    expect(pascalToKebabIconName("Link2Off")).toBe("link-2-off")
    expect(pascalToKebabIconName("EyeOff")).toBe("eye-off")

    const initial = searchChangelogIconNames("", 120)
    expect(initial.slice(0, ITEM_ICON_NAMES.length)).toEqual([...ITEM_ICON_NAMES])
    expect(initial.length).toBeGreaterThan(ITEM_ICON_NAMES.length)

    const searched = searchChangelogIconNames("app window", 20)
    expect(searched[0]).toBe("app-window")
    expect(getChangelogLucideIcon("  App-Window ")).toBe(LUCIDE_ICONS.AppWindow)
    expect(getChangelogLucideIcon("does-not-exist-icon")).toBeNull()
  })
})

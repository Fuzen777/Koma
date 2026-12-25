import { ITEM_ICON_NAMES } from "@fuzen/ui/core"
import { describe, expect, it } from "vitest"
import {
  FILE_ICON_FORMAT_ORDER,
  LUCIDE_ICONS,
  fileIconFormat,
  fileIconParentDir,
  fileIconRelativePath,
  formatIconDimensions,
  getChangelogLucideIcon,
  groupDiscoveredIcons,
  isFileIcon,
  joinDefaultBrowsePath,
  pascalToKebabIconName,
  presentFileIconFormats,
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

  it("handles file icon prefixes and default browse path joining", () => {
    expect(isFileIcon("file:assets/icon.ico")).toBe(true)
    expect(isFileIcon("BookOpen")).toBe(false)
    expect(isFileIcon(null)).toBe(false)
    expect(fileIconRelativePath("file:assets/icon.ico")).toBe("assets/icon.ico")
    expect(fileIconRelativePath("file:")).toBeNull()
    expect(fileIconRelativePath("BookOpen")).toBeNull()

    expect(joinDefaultBrowsePath("C:\\Work\\Koma\\", "apps/desktop")).toBe(
      "C:\\Work\\Koma\\apps\\desktop",
    )
    expect(joinDefaultBrowsePath("/work/koma/", "apps/desktop/")).toBe(
      "/work/koma/apps/desktop",
    )
    expect(joinDefaultBrowsePath("C:\\Work\\Koma", "")).toBe("C:\\Work\\Koma")
  })

  it("extracts formats, directories, dimensions, and groups discovered icons largest-first", () => {
    expect(FILE_ICON_FORMAT_ORDER).toEqual(["svg", "ico", "exe", "png"])
    expect(fileIconFormat("icons/Logo.SVG")).toBe("svg")
    expect(fileIconFormat("app.ico")).toBe("ico")
    expect(fileIconFormat("README.md")).toBeNull()
    expect(fileIconParentDir("src-tauri/icons/source.svg")).toBe("src-tauri/icons")
    expect(fileIconParentDir("Koma.exe")).toBe("")

    const sample = [
      { icon: "file:icons/small.png", relative_path: "icons/small.png", file_name: "small.png", data_url: "d", width: 16, height: 16 },
      { icon: "file:icons/big.png", relative_path: "icons/big.png", file_name: "big.png", data_url: "d", width: 128, height: 128 },
      { icon: "file:app.ico", relative_path: "app.ico", file_name: "app.ico", data_url: "d", width: 64, height: 64 },
      { icon: "file:icons/logo.svg", relative_path: "icons/logo.svg", file_name: "logo.svg", data_url: "d" },
    ]
    expect(formatIconDimensions(sample[3], "Vector")).toBe("Vector")
    expect(formatIconDimensions(sample[1], "Vector")).toBe("128×128")
    expect(formatIconDimensions({ file_name: "a.png", relative_path: "a.png" }, "Vector")).toBeNull()
    expect(presentFileIconFormats(sample)).toEqual(["svg", "ico", "png"])

    const groupedAll = groupDiscoveredIcons(sample, "all")
    expect(groupedAll.map((g) => g.format)).toEqual(["svg", "ico", "png"])
    expect(groupedAll[2].items.map((i) => i.file_name)).toEqual(["big.png", "small.png"])

    const groupedPng = groupDiscoveredIcons(sample, "png")
    expect(groupedPng).toHaveLength(1)
    expect(groupedPng[0].format).toBe("png")
  })
})

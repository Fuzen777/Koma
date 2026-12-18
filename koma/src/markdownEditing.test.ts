import { describe, expect, it } from "vitest"
import {
  addTableColumn,
  addTableRow,
  insertCalloutTemplate,
  insertCodeBlock,
  insertLink,
  insertTableTemplate,
  parseCalloutBlock,
  parseMarkdownTable,
  removeTableRow,
  serializeMarkdownTable,
  toggleChecklistItemAt,
  toggleInlineWrap,
  toggleLinePrefix,
  updateTableCell,
} from "./markdownEditing"

const editorSources = import.meta.glob<string>(
  ["./components/MarkdownEditor.tsx", "./components/livePreviewExtension.ts"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
)

describe("markdownEditing inline and line transforms", () => {
  it("wraps and unwraps inline markers without disturbing surrounding Markdown", () => {
    const wrapped = toggleInlineWrap("hello world", 6, 11, "**")
    expect(wrapped).toEqual({ text: "hello **world**", from: 8, to: 13 })

    const unwrapped = toggleInlineWrap(wrapped.text, wrapped.from, wrapped.to, "**")
    expect(unwrapped).toEqual({ text: "hello world", from: 6, to: 11 })

    const collapsed = toggleInlineWrap("hello ", 6, 6, "*")
    expect(collapsed).toEqual({ text: "hello **", from: 7, to: 7 })
  })

  it("toggles line prefixes and replaces heading levels cleanly", () => {
    const headed = toggleLinePrefix("Item A", 0, 6, "## ")
    expect(headed.text).toBe("## Item A")
    expect(toggleLinePrefix(headed.text, 0, 9, "# ").text).toBe("# Item A")
    expect(toggleLinePrefix("# Item A", 0, 8, "# ").text).toBe("Item A")

    const multi = toggleLinePrefix("One\nTwo", 0, 7, "- [ ] ")
    expect(multi.text).toBe("- [ ] One\n- [ ] Two")
    expect(toggleLinePrefix(multi.text, 0, multi.text.length, "- [ ] ").text).toBe("One\nTwo")
  })

  it("inserts fenced code, links, tables, and callouts", () => {
    expect(insertCodeBlock("let x = 1", 0, 9).text).toBe("```\nlet x = 1\n```")
    expect(insertLink("Docs", 0, 4)).toEqual({
      text: "[Docs](https://)",
      from: 7,
      to: 15,
    })
    expect(insertTableTemplate("", 0, 0).text).toContain("| Column 1 | Column 2 |")
    expect(insertCalloutTemplate("Important step", 0, 14, "warning").text).toBe(
      "> [!warning] Title\n> Important step",
    )
  })
})

describe("toggleChecklistItemAt", () => {
  it("flips only the requested checklist item outside fenced code blocks", () => {
    const md = [
      "- [ ] First item",
      "```md",
      "- [ ] Fake checkbox inside code",
      "```",
      "- [x] Second real item",
      "1. [ ] Third ordered item",
    ].join("\n")

    const flippedFirst = toggleChecklistItemAt(md, 0)
    expect(flippedFirst).toContain("- [x] First item")
    expect(flippedFirst).toContain("- [ ] Fake checkbox inside code")

    const flippedThird = toggleChecklistItemAt(flippedFirst, 2)
    expect(flippedThird).toContain("1. [x] Third ordered item")
    expect(toggleChecklistItemAt(md, 99)).toBe(md)
  })
})

describe("Markdown table parsing, editing, and serialization", () => {
  it("parses, edits cells/rows/columns, and serializes preserving alignment", () => {
    const parsed = parseMarkdownTable([
      "| Name | Status | Count |",
      "| :--- | :---: | ---: |",
      "| Alpha | Active | 3 |",
      "| Beta | Done | 5 |",
    ])
    expect(parsed).toEqual({
      headers: ["Name", "Status", "Count"],
      alignments: ["left", "center", "right"],
      rows: [
        ["Alpha", "Active", "3"],
        ["Beta", "Done", "5"],
      ],
    })

    const edited = addTableColumn(removeTableRow(addTableRow(updateTableCell(parsed!, 0, 1, "Review")), 1))
    expect(serializeMarkdownTable(edited)).toBe(
      [
        "| Name | Status | Count | Column 4 |",
        "| :--- | :---: | ---: | --- |",
        "| Alpha | Review | 3 |  |",
        "|  |  |  |  |",
      ].join("\n"),
    )
  })
})

describe("parseCalloutBlock", () => {
  it("parses standard, custom-titled, and foldable Obsidian callouts", () => {
    expect(
      parseCalloutBlock(["> [!warning]+ Watch Out", "> Line one", "> Line two"]),
    ).toEqual({
      kind: "warning",
      title: "Watch Out",
      foldable: "+",
      body: "Line one\nLine two",
    })

    expect(parseCalloutBlock(["> [!tip]", "> Useful hint"])).toEqual({
      kind: "tip",
      title: "Tip",
      foldable: null,
      body: "Useful hint",
    })

    expect(parseCalloutBlock(["> Regular blockquote"])).toBeNull()
  })
})

describe("MarkdownEditor full-height click area", () => {
  it("stretches CodeMirror editable content across the full container height and keeps host click fallback", () => {
    const source = editorSources["./components/MarkdownEditor.tsx"]
    expect(source).toBeDefined()
    expect(source).toContain('"--koma-editor-min-height"')
    expect(source).toContain('minHeight: "var(--koma-editor-min-height)"')
    expect(source).toContain('boxSizing: "border-box"')
    expect(source).toContain("onMouseDown=")
    expect(source).toContain("view.focus()")
    expect(source).toContain("Prec.highest(")
    expect(source).toContain("event.stopPropagation()")
    expect(source).toMatch(/TOOLBAR_ITEMS\.map[\s\S]*?tabIndex=\{-1\}/)

    const livePreviewSource = editorSources["./components/livePreviewExtension.ts"] ?? ""
    expect(livePreviewSource).toContain("input.tabIndex = -1")
    expect(livePreviewSource).toContain("btn.tabIndex = -1")
  })
})

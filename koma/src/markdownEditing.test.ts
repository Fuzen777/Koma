import { describe, expect, it } from "vitest"
import {
  addTableColumn,
  addTableRow,
  findBareUrlsInText,
  getChangelogLineIcon,
  insertCalloutTemplate,
  insertChangelogCategory,
  insertChangelogEntry,
  insertCodeBlock,
  insertLink,
  insertTableTemplate,
  isInlineWrapped,
  lineBreakFolds,
  normalizeExternalHref,
  parseCalloutBlock,
  parseMarkdownTable,
  removeTableRow,
  serializeMarkdownTable,
  setChangelogLineIcon,
  toggleChecklistItemAt,
  toggleInlineWrap,
  toggleLinePrefix,
  updateTableCell,
} from "./markdownEditing"

const editorSources = import.meta.glob<string>(
  [
    "./components/MarkdownEditor.tsx",
    "./components/MarkdownBody.tsx",
    "./components/livePreviewExtension.ts",
  ],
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

  it("tells bold from italic, alone and combined", () => {
    expect(isInlineWrapped("**bold**", 2, 6, "**")).toBe(true)
    expect(isInlineWrapped("**bold**", 2, 6, "*")).toBe(false)
    expect(isInlineWrapped("**bold**", 0, 8, "*")).toBe(false)
    expect(isInlineWrapped("***both***", 3, 7, "**")).toBe(true)
    expect(isInlineWrapped("***both***", 3, 7, "*")).toBe(true)
    expect(isInlineWrapped("a `code` b", 3, 7, "`")).toBe(true)
    expect(isInlineWrapped("plain", 0, 5, "**")).toBe(false)

    const both = toggleInlineWrap("**bold**", 2, 6, "*")
    expect(both).toEqual({ text: "***bold***", from: 3, to: 7 })
    expect(toggleInlineWrap(both.text, both.from, both.to, "**").text).toBe("*bold*")
  })

  it("folds line breaks and the spaces around them into one space", () => {
    const text = "One \n\n  two\nthree"
    let folded = text
    for (const { from, to, insert } of lineBreakFolds(text).reverse()) {
      folded = folded.slice(0, from) + insert + folded.slice(to)
    }
    expect(folded).toBe("One two three")
    expect(lineBreakFolds("one line")).toEqual([])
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

  it("inserts changelog entries and category headings with clean blank lines", () => {
    expect(insertChangelogEntry("", 0, 0)).toEqual({
      text: "- **Label** - ",
      from: 4,
      to: 9,
    })
    expect(insertChangelogEntry("Intro", 5, 5)).toEqual({
      text: "Intro\n- **Label** - ",
      from: 10,
      to: 15,
    })
    expect(insertChangelogEntry("Dark Mode", 0, 9)).toEqual({
      text: "- **Dark Mode** - ",
      from: 18,
      to: 18,
    })

    expect(insertChangelogCategory("", 0, 0, "Features")).toEqual({
      text: "### Features\n\n",
      from: 14,
      to: 14,
    })
    expect(insertChangelogCategory("- **A** - One", 13, 13, "Fixed")).toEqual({
      text: "- **A** - One\n\n### Fixed\n\n",
      from: 26,
      to: 26,
    })
    expect(insertChangelogCategory("- **A** - One", 0, 0, "Improved")).toEqual({
      text: "### Improved\n\n- **A** - One",
      from: 14,
      to: 14,
    })
  })

  it("extracts, appends, replaces, and clears trailing changelog icon comments", () => {
    const line = "- **Icons** - Added icons."
    expect(getChangelogLineIcon(line, 5)).toBeNull()

    const appended = setChangelogLineIcon(line, 5, 5, "app-window")
    expect(appended.text).toBe("- **Icons** - Added icons. <!-- icon: app-window -->")
    expect(getChangelogLineIcon(appended.text, 5)).toBe("app-window")

    const replaced = setChangelogLineIcon(appended.text, 5, 5, "Eye-Off")
    expect(replaced.text).toBe("- **Icons** - Added icons. <!-- icon: eye-off -->")
    expect(getChangelogLineIcon(replaced.text, 5)).toBe("eye-off")

    const multi = `### Features\n${replaced.text}\n- **Other** - Plain.`
    expect(getChangelogLineIcon(multi, 16)).toBe("eye-off")
    expect(setChangelogLineIcon(multi, 16, 16, null).text).toBe(
      "### Features\n- **Icons** - Added icons.\n- **Other** - Plain.",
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
    expect(source).toMatch(/activeToolbarItems\.map[\s\S]*?tabIndex=\{-1\}/)
    expect(source).toMatch(/insertChangelogEntry[\s\S]*?tabIndex=\{-1\}|tabIndex=\{-1\}[\s\S]*?insertChangelogEntry/)
    expect(source).toMatch(/CHANGELOG_CATEGORY_BUTTONS\.map[\s\S]*?tabIndex=\{-1\}/)
    expect(source).toMatch(/insertIcon[\s\S]*?tabIndex=\{-1\}|tabIndex=\{-1\}[\s\S]*?insertIcon/)

    const livePreviewSource = editorSources["./components/livePreviewExtension.ts"] ?? ""
    expect(livePreviewSource).toContain("input.tabIndex = -1")
    expect(livePreviewSource).toContain("btn.tabIndex = -1")
    expect(livePreviewSource).toContain('name === "Autolink"')
    expect(livePreviewSource).toContain("findBareUrlsInText")
    expect(source).toContain("mousedown(event)")
    expect(source).toContain("koma-cm-mod-held")
    const bodySource = editorSources["./components/MarkdownBody.tsx"] ?? ""
    expect(bodySource).toContain("normalizeExternalHref")
  })
})

describe("external link normalization and bare URL detection", () => {
  it("normalizes safe external schemes and rejects unsafe or invalid targets", () => {
    expect(normalizeExternalHref("https://example.com/docs")).toBe("https://example.com/docs")
    expect(normalizeExternalHref("http://example.com")).toBe("http://example.com")
    expect(normalizeExternalHref("www.example.com/path")).toBe("https://www.example.com/path")
    expect(normalizeExternalHref("<https://example.com>")).toBe("https://example.com")
    expect(normalizeExternalHref("mailto:dev@example.com")).toBe("mailto:dev@example.com")
    expect(normalizeExternalHref("javascript:alert(1)")).toBeNull()
    expect(normalizeExternalHref("file:///C:/secret.txt")).toBeNull()
    expect(normalizeExternalHref("/relative/path")).toBeNull()
    expect(normalizeExternalHref("not a url")).toBeNull()
  })

  it("finds bare URLs without swallowing trailing punctuation or breaking balanced parens", () => {
    const text =
      "See https://example.com/a, (www.example.org/b), https://en.wikipedia.org/wiki/Rust_(programming_language). Also mailto:team@example.com! Ignore foo.www.bar.com."
    const found = findBareUrlsInText(text)
    expect(found.map((entry) => entry.href)).toEqual([
      "https://example.com/a",
      "https://www.example.org/b",
      "https://en.wikipedia.org/wiki/Rust_(programming_language)",
      "mailto:team@example.com",
    ])
  })
})

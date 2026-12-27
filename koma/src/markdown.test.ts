import { describe, expect, it } from "vitest"
import { renderMarkdownToHtml } from "./markdown"

describe("renderMarkdownToHtml", () => {
  it("renders interactive mention chips in prose while skipping inline code, fenced blocks, and emails", () => {
    const md = [
      "See @KOTO-014 and (@TSUN-002) plus email dev@KOTO-999.local.",
      "",
      "Inline code `@KOTO-015` stays literal.",
      "",
      "```ts",
      "const ref = '@KOTO-016'",
      "```",
      "",
      "~~~",
      "@KOTO-017",
      "~~~",
    ].join("\n")

    const html = renderMarkdownToHtml(md, { sanitize: false })

    expect(html).toContain('data-task-mention="KOTO-014"')
    expect(html).toContain('data-task-mention="TSUN-002"')
    expect(html).not.toContain('data-task-mention="KOTO-999"')
    expect(html).not.toContain('data-task-mention="KOTO-015"')
    expect(html).not.toContain('data-task-mention="KOTO-016"')
    expect(html).not.toContain('data-task-mention="KOTO-017"')
    expect(html).toContain("<code>@KOTO-015</code>")
  })

  it("assigns sequential checklist indexes and toggles disabled state cleanly", () => {
    const md = ["- [ ] First item", "- [x] Done item"].join("\n")

    const readOnlyHtml = renderMarkdownToHtml(md, { sanitize: false })
    expect(readOnlyHtml).toContain('data-checklist-index="0" disabled')
    expect(readOnlyHtml).toContain('data-checklist-index="1" checked disabled')

    const interactiveHtml = renderMarkdownToHtml(md, {
      sanitize: false,
      interactiveChecklists: true,
    })
    expect(interactiveHtml).toContain('data-checklist-index="0"')
    expect(interactiveHtml).toContain('data-checklist-index="1" checked')
    expect(interactiveHtml).not.toContain("disabled")
  })

  it("renders Obsidian callouts (including foldable details) and Mermaid placeholders", () => {
    const md = [
      "> [!warning]+ Heads Up",
      "> Check @KOMA-040 before merging.",
      "",
      "```mermaid",
      "flowchart LR",
      "  A --> B",
      "```",
    ].join("\n")

    const html = renderMarkdownToHtml(md, { sanitize: false })
    expect(html).toContain('<details class="koma-callout" data-callout="warning" open>')
    expect(html).toContain('<summary class="koma-callout-title">Heads Up</summary>')
    expect(html).toContain('data-task-mention="KOMA-040"')
    expect(html).toContain('class="koma-mermaid-host"')
    expect(html).toContain('data-mermaid-source="')
  })

  it("renders inline single-line callouts tightly and keeps collapsed details closed", () => {
    const md = [
      "> [!note]- Technical Details",
      "> File details here.",
      "",
      "> [!tip] **Now:** Verified locally — ready for @KOMA-195.",
    ].join("\n")

    const html = renderMarkdownToHtml(md, { sanitize: false })
    expect(html).toContain('<details class="koma-callout" data-callout="note">')
    expect(html).toContain('<summary class="koma-callout-title">Technical Details</summary>')
    expect(html).toContain('<div class="koma-callout koma-callout-inline" data-callout="tip">')
    expect(html).toContain("<strong>Now:</strong>")
    expect(html).toContain('data-task-mention="KOMA-195"')
    expect(html).not.toContain('data-callout="tip"><div class="koma-callout-title"><strong>Now:</strong> Verified locally — ready for <button type="button" class="koma-mention-chip" data-task-mention="KOMA-195">@KOMA-195</button>.</div><div class="koma-callout-body">')
  })
})

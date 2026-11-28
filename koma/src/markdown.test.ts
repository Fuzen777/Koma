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
})

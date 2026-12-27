import DOMPurify from "dompurify"
import { Marked, type Tokens } from "marked"
import { parseCalloutBlock } from "./markdownEditing"

const MENTION_REGEX =
  /(^|[^A-Za-z0-9._%+-])@([A-Za-z0-9]+-\d+)(?![A-Za-z0-9-])/g

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/**
 * Replaces `@ID-###` tokens in already HTML-escaped inline text with interactive button chips.
 */
export function linkifyTaskMentions(escapedText: string): string {
  return escapedText.replace(
    MENTION_REGEX,
    (_full, prefix: string, taskId: string) =>
      `${prefix}<button type="button" class="koma-mention-chip" data-task-mention="${taskId}">@${taskId}</button>`,
  )
}

let parseDepth = 0
let checklistCounter = 0
let interactiveChecklists = false

const komaMarked = new Marked({
  gfm: true,
  breaks: true,
})

komaMarked.use({
  renderer: {
    text(token: Tokens.Text | Tokens.Escape) {
      if ("tokens" in token && token.tokens) {
        return this.parser.parseInline(token.tokens)
      }
      const isEscaped = "escaped" in token && Boolean(token.escaped)
      const safe = isEscaped ? token.text : escapeHtml(token.text)
      return linkifyTaskMentions(safe)
    },
    checkbox({ checked }: Tokens.Checkbox) {
      const index = checklistCounter
      checklistCounter += 1
      return `<input type="checkbox" class="koma-checklist-box" data-checklist-index="${index}"${checked ? " checked" : ""}${interactiveChecklists ? "" : " disabled"} />`
    },
    blockquote(token: Tokens.Blockquote) {
      const callout = parseCalloutBlock(token.raw.split("\n"))
      if (!callout) {
        const body = this.parser.parse(token.tokens)
        return `<blockquote>\n${body}</blockquote>\n`
      }
      const titleHtml = komaMarked.parseInline(callout.title, { async: false })
      const bodyHtml = callout.body.trim()
        ? komaMarked.parse(callout.body, { async: false })
        : ""
      if (callout.foldable) {
        const openAttr = callout.foldable === "+" ? " open" : ""
        return `<details class="koma-callout" data-callout="${escapeHtml(callout.kind)}"${openAttr}><summary class="koma-callout-title">${titleHtml}</summary><div class="koma-callout-body">${bodyHtml}</div></details>\n`
      }
      if (!bodyHtml) {
        return `<div class="koma-callout koma-callout-inline" data-callout="${escapeHtml(callout.kind)}"><div class="koma-callout-title">${titleHtml}</div></div>\n`
      }
      return `<div class="koma-callout" data-callout="${escapeHtml(callout.kind)}"><div class="koma-callout-title">${titleHtml}</div><div class="koma-callout-body">${bodyHtml}</div></div>\n`
    },
    code({ text, lang }: Tokens.Code) {
      const language = (lang ?? "").trim().toLowerCase()
      if (language === "mermaid") {
        const encoded = encodeURIComponent(text)
        return `<div class="koma-mermaid-host" data-mermaid-source="${encoded}"><pre class="koma-mermaid-fallback"><code>${escapeHtml(text)}</code></pre></div>\n`
      }
      const classAttr = language ? ` class="language-${escapeHtml(language)}"` : ""
      return `<pre><code${classAttr}>${escapeHtml(text)}\n</code></pre>\n`
    },
  },
})

export function renderMarkdownToHtml(
  markdown: string,
  options?: { sanitize?: boolean; interactiveChecklists?: boolean },
): string {
  if (!markdown.trim()) {
    return ""
  }

  let rendered: string
  parseDepth += 1
  if (parseDepth === 1) {
    checklistCounter = 0
    interactiveChecklists = Boolean(options?.interactiveChecklists)
  }
  try {
    rendered = komaMarked.parse(markdown, { async: false })
  } finally {
    parseDepth -= 1
    if (parseDepth === 0) {
      interactiveChecklists = false
    }
  }

  const shouldSanitize = options?.sanitize !== false
  if (
    shouldSanitize &&
    typeof window !== "undefined" &&
    typeof DOMPurify.sanitize === "function"
  ) {
    return DOMPurify.sanitize(rendered, {
      ADD_TAGS: ["button", "input", "details", "summary"],
      ADD_ATTR: [
        "type",
        "class",
        "data-task-mention",
        "data-checklist-index",
        "checked",
        "disabled",
        "data-callout",
        "open",
        "data-mermaid-source",
      ],
    })
  }
  return rendered
}

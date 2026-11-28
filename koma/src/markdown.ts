import DOMPurify from "dompurify"
import { Marked, type Tokens } from "marked"

const MENTION_REGEX =
  /(^|[^A-Za-z0-9._%+-])@([A-Za-z0-9]+-\d+)(?![A-Za-z0-9-])/g

function escapeHtml(raw: string): string {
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
  },
})

export function renderMarkdownToHtml(
  markdown: string,
  options?: { sanitize?: boolean },
): string {
  if (!markdown.trim()) {
    return ""
  }
  const rendered = komaMarked.parse(markdown, { async: false })
  const shouldSanitize = options?.sanitize !== false
  if (
    shouldSanitize &&
    typeof window !== "undefined" &&
    typeof DOMPurify.sanitize === "function"
  ) {
    return DOMPurify.sanitize(rendered, {
      ADD_TAGS: ["button"],
      ADD_ATTR: ["type", "class", "data-task-mention"],
    })
  }
  return rendered
}

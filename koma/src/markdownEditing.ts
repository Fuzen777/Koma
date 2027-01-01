export interface TextTransformResult {
  text: string
  from: number
  to: number
}

export const CALLOUT_TYPES = [
  "note",
  "info",
  "tip",
  "example",
  "warning",
  "danger",
  "caution",
  "important",
  "quote",
  "abstract",
] as const

export type CalloutType = (typeof CALLOUT_TYPES)[number]

export interface ParsedCallout {
  kind: string
  title: string
  foldable: "+" | "-" | null
  body: string
}

export type TableAlignment = "left" | "center" | "right" | null

export interface MarkdownTable {
  headers: string[]
  alignments: TableAlignment[]
  rows: string[][]
}

/** Whether a run of marker characters holds `marker`: `***` is bold and italic, `**` only bold. */
function runHasMarker(run: number, marker: string): boolean {
  return marker === "*" ? run === 1 || run === 3 : run >= marker.length
}

/** Where the markers of a wrapped range are: just outside it, or at its own ends. */
function findInlineWrap(
  text: string,
  start: number,
  end: number,
  marker: string,
): "outside" | "inside" | null {
  const char = marker[0]
  const runFrom = (index: number, step: 1 | -1) => {
    let length = 0
    while (text[index + length * step] === char) {
      length += 1
    }
    return length
  }
  if (runHasMarker(Math.min(runFrom(start - 1, -1), runFrom(end, 1)), marker)) {
    return "outside"
  }
  if (
    end - start >= marker.length * 2 &&
    runHasMarker(Math.min(runFrom(start, 1), runFrom(end - 1, -1)), marker)
  ) {
    return "inside"
  }
  return null
}

/** Whether the selected text is already wrapped in `marker`, so toggling it would remove it. */
export function isInlineWrapped(text: string, from: number, to: number, marker: string): boolean {
  return from < to && findInlineWrap(text, from, to, marker) !== null
}

/** Edits that turn every line break, with the spaces around it, into one space. */
export function lineBreakFolds(text: string): Array<{ from: number; to: number; insert: string }> {
  return [...text.matchAll(/[ \t]*\n\s*/g)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
    insert: " ",
  }))
}

/**
 * Toggles an inline Markdown wrapper (`**`, `*`, `~~`, `` ` ``) around `from..to` without
 * altering surrounding Markdown.
 */
export function toggleInlineWrap(
  text: string,
  from: number,
  to: number,
  marker: string,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const mLen = marker.length
  const selected = text.slice(start, end)

  const wrap = findInlineWrap(text, start, end, marker)

  // Case 1: markers sit immediately outside the current selection (or collapsed caret).
  if (wrap === "outside") {
    const next = text.slice(0, start - mLen) + selected + text.slice(end + mLen)
    return { text: next, from: start - mLen, to: end - mLen }
  }

  // Case 2: selection itself starts and ends with the marker.
  if (wrap === "inside") {
    const inner = selected.slice(mLen, selected.length - mLen)
    const next = text.slice(0, start) + inner + text.slice(end)
    return { text: next, from: start, to: start + inner.length }
  }

  const next = text.slice(0, start) + marker + selected + marker + text.slice(end)
  return {
    text: next,
    from: start + mLen,
    to: end + mLen,
  }
}

/** Toggles a line-start Markdown prefix (`# `, `- `, `- [ ] `, `> `) across covered lines. */
export function toggleLinePrefix(
  text: string,
  from: number,
  to: number,
  prefix: string,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))

  const blockStart = text.lastIndexOf("\n", start - 1) + 1
  const rawBlockEnd = text.indexOf("\n", end)
  const blockEnd = rawBlockEnd === -1 ? text.length : rawBlockEnd

  const lines = text.slice(blockStart, blockEnd).split("\n")
  const allHavePrefix = lines.every((line) => line.startsWith(prefix))
  const isHeading = /^#{1,6}\s$/.test(prefix)

  const updatedLines = lines.map((line) => {
    if (allHavePrefix) {
      return line.slice(prefix.length)
    }
    if (isHeading) {
      const stripped = line.replace(/^#{1,6}\s+/, "")
      return `${prefix}${stripped}`
    }
    return line.startsWith(prefix) ? line : `${prefix}${line}`
  })

  const replacement = updatedLines.join("\n")
  const next = text.slice(0, blockStart) + replacement + text.slice(blockEnd)

  if (start === end) {
    const delta = replacement.length - (blockEnd - blockStart)
    const nextCaret = Math.max(blockStart, start + delta)
    return { text: next, from: nextCaret, to: nextCaret }
  }

  return { text: next, from: blockStart, to: blockStart + replacement.length }
}

export function insertCodeBlock(
  text: string,
  from: number,
  to: number,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const selected = text.slice(start, end)
  const leading = start > 0 && text[start - 1] !== "\n" ? "\n" : ""
  const trailing = end < text.length && text[end] !== "\n" ? "\n" : ""
  const open = `${leading}\`\`\`\n`
  const close = `\n\`\`\`${trailing}`
  const next = text.slice(0, start) + open + selected + close + text.slice(end)
  const innerStart = start + open.length
  return { text: next, from: innerStart, to: innerStart + selected.length }
}

export function insertLink(
  text: string,
  from: number,
  to: number,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const selected = text.slice(start, end) || "link"
  const prefix = `[${selected}](`
  const url = "https://"
  const suffix = ")"
  const next = text.slice(0, start) + prefix + url + suffix + text.slice(end)
  const urlStart = start + prefix.length
  return { text: next, from: urlStart, to: urlStart + url.length }
}

/**
 * Inserts a changelog bullet in canonical `- **Label** - ` format.
 * Wraps the current selection as the label when non-empty; otherwise selects `"Label"`.
 */
export function insertChangelogEntry(
  text: string,
  from: number,
  to: number,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const selected = text.slice(start, end).trim()
  const before = text.slice(0, start)
  const after = text.slice(end)
  const leading = before.length > 0 && !before.endsWith("\n") ? "\n" : ""

  if (selected.length > 0) {
    const inserted = `${leading}- **${selected}** - `
    const next = before + inserted + after
    const caret = start + inserted.length
    return { text: next, from: caret, to: caret }
  }

  const label = "Label"
  const prefix = `${leading}- **`
  const suffix = "** - "
  const next = before + prefix + label + suffix + after
  const labelStart = start + prefix.length
  return { text: next, from: labelStart, to: labelStart + label.length }
}

const TRAILING_ICON_COMMENT_RE = /\s*<!--\s*icon:\s*([a-z0-9-]+)\s*-->\s*$/i

/** Returns the trailing changelog `<!-- icon: <name> -->` slug on the line containing `pos`, or `null`. */
export function getChangelogLineIcon(text: string, pos: number): string | null {
  const clamped = Math.max(0, Math.min(text.length, pos))
  const lineStart = text.lastIndexOf("\n", clamped - 1) + 1
  const rawEnd = text.indexOf("\n", clamped)
  const lineEnd = rawEnd === -1 ? text.length : rawEnd
  const line = text.slice(lineStart, lineEnd)
  const match = TRAILING_ICON_COMMENT_RE.exec(line)
  return match ? match[1].toLowerCase() : null
}

/** Appends, replaces, or removes a trailing `<!-- icon: <name> -->` comment on the line containing `from`. */
export function setChangelogLineIcon(
  text: string,
  from: number,
  _to: number,
  icon: string | null,
): TextTransformResult {
  const clamped = Math.max(0, Math.min(text.length, from))
  const lineStart = text.lastIndexOf("\n", clamped - 1) + 1
  const rawEnd = text.indexOf("\n", clamped)
  const lineEnd = rawEnd === -1 ? text.length : rawEnd
  const line = text.slice(lineStart, lineEnd)
  const stripped = line.replace(TRAILING_ICON_COMMENT_RE, "").trimEnd()
  const cleanIcon = icon?.trim().toLowerCase() || null
  const updated = cleanIcon
    ? stripped.length > 0
      ? `${stripped} <!-- icon: ${cleanIcon} -->`
      : `<!-- icon: ${cleanIcon} -->`
    : stripped
  const next = text.slice(0, lineStart) + updated + text.slice(lineEnd)
  const caret = lineStart + updated.length
  return { text: next, from: caret, to: caret }
}

/**
 * Inserts a `### <category>` heading with clean blank-line separation for changelog drafts.
 */
export function insertChangelogCategory(
  text: string,
  from: number,
  to: number,
  category: string,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const before = text.slice(0, start)
  const after = text.slice(end)
  const leading =
    before.length === 0 || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n"
  const heading = `### ${category.trim()}`
  const trailing =
    after.length === 0 ? "\n\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n"
  const next = before + leading + heading + trailing + after
  const caretOffset = after.startsWith("\n\n") ? 2 : trailing.length
  const caret = start + leading.length + heading.length + caretOffset
  return { text: next, from: caret, to: caret }
}

export function insertTableTemplate(
  text: string,
  from: number,
  to: number,
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const before = text.slice(0, start)
  const after = text.slice(end)
  const leading = before.length === 0 ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n"
  const trailing = after.length === 0 ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n"
  const firstCol = "Column 1"
  const table = `| ${firstCol} | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |`
  const next = before + leading + table + trailing + after
  const colStart = start + leading.length + 2
  return { text: next, from: colStart, to: colStart + firstCol.length }
}

export function insertCalloutTemplate(
  text: string,
  from: number,
  to: number,
  kind: CalloutType = "note",
): TextTransformResult {
  const start = Math.max(0, Math.min(from, to))
  const end = Math.max(start, Math.min(text.length, Math.max(from, to)))
  const selected = text.slice(start, end).trim()
  const before = text.slice(0, start)
  const after = text.slice(end)
  const leading = before.length === 0 ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n"
  const trailing = after.length === 0 ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n"
  const bodyLines = (selected || "Details")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n")
  const header = `> [!${kind}] Title\n`
  const next = before + leading + header + bodyLines + trailing + after
  const bodyStart = start + leading.length + header.length + 2
  const bodyLength = selected ? selected.length : "Details".length
  return { text: next, from: bodyStart, to: bodyStart + bodyLength }
}

const FENCE_LINE_RE = /^\s{0,3}(`{3,}|~{3,})/
const TASK_ITEM_RE = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])(?=\s|$)/

/**
 * Toggles the `checkboxIndex`-th task-list item in raw Markdown source outside fenced code blocks,
 * leaving every other byte in `markdown` untouched.
 */
export function toggleChecklistItemAt(markdown: string, checkboxIndex: number): string {
  if (checkboxIndex < 0) {
    return markdown
  }
  const lines = markdown.split("\n")
  let activeFence: { char: "`" | "~"; len: number } | null = null
  let currentIndex = 0

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const fenceMatch = FENCE_LINE_RE.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      const ch = marker[0] as "`" | "~"
      if (!activeFence) {
        activeFence = { char: ch, len: marker.length }
      } else if (activeFence.char === ch && marker.length >= activeFence.len) {
        activeFence = null
      }
      continue
    }
    if (activeFence) {
      continue
    }
    const taskMatch = TASK_ITEM_RE.exec(line)
    if (!taskMatch) {
      continue
    }
    if (currentIndex === checkboxIndex) {
      const nextState = taskMatch[2] === " " ? "x" : " "
      lines[i] =
        taskMatch[1] + nextState + taskMatch[3] + line.slice(taskMatch[0].length)
      return lines.join("\n")
    }
    currentIndex += 1
  }

  return markdown
}

function splitTableRow(rawLine: string): string[] | null {
  const trimmed = rawLine.trim()
  if (!trimmed.includes("|")) {
    return null
  }
  const inner = trimmed.replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
  const cells: string[] = []
  let current = ""
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (ch === "\\" && inner[i + 1] === "|") {
      current += "\\|"
      i += 1
    } else if (ch === "|") {
      cells.push(current.trim())
      current = ""
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function parseSeparatorAlignment(cell: string): TableAlignment | "invalid" {
  const trimmed = cell.trim()
  if (!/^:?-{3,}:?$/.test(trimmed)) {
    return "invalid"
  }
  const left = trimmed.startsWith(":")
  const right = trimmed.endsWith(":")
  if (left && right) return "center"
  if (left) return "left"
  if (right) return "right"
  return null
}

/** Parses a GFM Markdown table into headers, column alignments, and body rows. */
export function parseMarkdownTable(lines: ReadonlyArray<string>): MarkdownTable | null {
  const nonEmpty = lines.map((line) => line.trimEnd()).filter((line) => line.trim().length > 0)
  if (nonEmpty.length < 2) {
    return null
  }
  const headers = splitTableRow(nonEmpty[0])
  const separator = splitTableRow(nonEmpty[1])
  if (!headers || !separator || separator.length !== headers.length || headers.length === 0) {
    return null
  }
  const alignments: TableAlignment[] = []
  for (const cell of separator) {
    const parsed = parseSeparatorAlignment(cell)
    if (parsed === "invalid") {
      return null
    }
    alignments.push(parsed)
  }

  const rows: string[][] = []
  for (let i = 2; i < nonEmpty.length; i += 1) {
    const row = splitTableRow(nonEmpty[i])
    if (!row) {
      return null
    }
    const normalized = Array.from({ length: headers.length }, (_, col) => row[col] ?? "")
    rows.push(normalized)
  }

  return { headers, alignments, rows }
}

function sanitizeTableCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/(?<!\\)\|/g, "\\|").trim()
}

export function serializeMarkdownTable(table: MarkdownTable): string {
  const colCount = table.headers.length
  const alignments = Array.from({ length: colCount }, (_, idx) => table.alignments[idx] ?? null)
  const sepCells = alignments.map((align) => {
    switch (align) {
      case "left":
        return ":---"
      case "center":
        return ":---:"
      case "right":
        return "---:"
      case null:
        return "---"
    }
  })

  const formatRow = (cells: ReadonlyArray<string>) =>
    `| ${Array.from({ length: colCount }, (_, idx) => cells[idx] ?? "").join(" | ")} |`

  return [
    formatRow(table.headers),
    formatRow(sepCells),
    ...table.rows.map((row) => formatRow(row)),
  ].join("\n")
}

export function updateTableCell(
  table: MarkdownTable,
  rowIndex: number,
  colIndex: number,
  value: string,
): MarkdownTable {
  const clean = sanitizeTableCell(value)
  if (rowIndex === -1) {
    return {
      ...table,
      headers: table.headers.map((cell, idx) => (idx === colIndex ? clean : cell)),
    }
  }
  return {
    ...table,
    rows: table.rows.map((row, rIdx) =>
      rIdx === rowIndex
        ? row.map((cell, cIdx) => (cIdx === colIndex ? clean : cell))
        : row,
    ),
  }
}

export function addTableRow(table: MarkdownTable): MarkdownTable {
  return {
    ...table,
    rows: [...table.rows, table.headers.map(() => "")],
  }
}

export function removeTableRow(table: MarkdownTable, rowIndex: number): MarkdownTable {
  return {
    ...table,
    rows: table.rows.filter((_, idx) => idx !== rowIndex),
  }
}

export function addTableColumn(table: MarkdownTable): MarkdownTable {
  const colNum = table.headers.length + 1
  return {
    headers: [...table.headers, `Column ${colNum}`],
    alignments: [...table.alignments, null],
    rows: table.rows.map((row) => [...row, ""]),
  }
}

const CALLOUT_HEADER_RE = /^\[!([A-Za-z0-9_-]+)\]([+-])?(?:\s+(.*))?$/

function defaultCalloutTitle(kind: string): string {
  const clean = kind.replace(/[-_]+/g, " ").trim()
  return clean ? clean[0].toUpperCase() + clean.slice(1).toLowerCase() : "Note"
}

/**
 * Parses an Obsidian-style blockquote callout (`> [!note]+ Title\n> Body`) into structured parts.
 * Accepts either raw `>`-prefixed blockquote lines or already stripped blockquote lines.
 */
export function parseCalloutBlock(rawLines: ReadonlyArray<string>): ParsedCallout | null {
  if (rawLines.length === 0) {
    return null
  }
  const stripped = rawLines.map((line) => line.replace(/^\s*>\s?/, ""))
  const match = CALLOUT_HEADER_RE.exec(stripped[0].trim())
  if (!match) {
    return null
  }
  const kind = match[1].toLowerCase()
  const foldable = match[2] === "+" || match[2] === "-" ? match[2] : null
  const customTitle = match[3]?.trim() ?? ""
  return {
    kind,
    title: customTitle || defaultCalloutTitle(kind),
    foldable,
    body: stripped.slice(1).join("\n").trimEnd(),
  }
}

const MAILTO_RE = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i
const BARE_URL_RE = /(?:https?:\/\/|mailto:[^\s@]+@[^\s@]+\.[^\s@]+|www\.)[^\s<>]*/gi
const TRAILING_PUNCT_RE = /[.,;:!?'"]$/

/**
 * Validates and normalizes an external link target for opening through the system shell.
 * Accepts `http://`, `https://`, `mailto:`, and `www.` (normalized to `https://www.`).
 * Rejects unsafe or relative schemes (`javascript:`, `file:`, `data:`, etc.).
 */
export function normalizeExternalHref(raw: string): string | null {
  let candidate = raw.trim()
  if (candidate.startsWith("<") && candidate.endsWith(">")) {
    candidate = candidate.slice(1, -1).trim()
  }
  if (!candidate || /\s/.test(candidate)) {
    return null
  }
  if (/^mailto:/i.test(candidate)) {
    return MAILTO_RE.test(candidate) ? candidate : null
  }
  const withScheme = /^www\./i.test(candidate) ? `https://${candidate}` : candidate
  if (!/^https?:\/\//i.test(withScheme)) {
    return null
  }
  try {
    const parsed = new URL(withScheme)
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return null
    }
    return withScheme
  } catch {
    return null
  }
}

function trimBareUrlCandidate(raw: string): string {
  let trimmed = raw
  while (trimmed.length > 0) {
    if (TRAILING_PUNCT_RE.test(trimmed) || /[\]}>]$/.test(trimmed)) {
      trimmed = trimmed.slice(0, -1)
      continue
    }
    if (trimmed.endsWith(")")) {
      const openCount = (trimmed.match(/\(/g) ?? []).length
      const closeCount = (trimmed.match(/\)/g) ?? []).length
      if (closeCount > openCount) {
        trimmed = trimmed.slice(0, -1)
        continue
      }
    }
    break
  }
  return trimmed
}

export interface BareUrlMatch {
  from: number
  to: number
  raw: string
  href: string
}

/**
 * Finds bare `http://`, `https://`, `www.`, and `mailto:` links inside raw Markdown text,
 * excluding trailing sentence punctuation and preserving balanced parentheses.
 */
export function findBareUrlsInText(text: string): BareUrlMatch[] {
  const matches: BareUrlMatch[] = []
  BARE_URL_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = BARE_URL_RE.exec(text)) !== null) {
    const start = match.index
    const prev = start > 0 ? text[start - 1] : ""
    const startsWithWww = /^www\./i.test(match[0])
    if (prev && (/[A-Za-z0-9]/.test(prev) || (startsWithWww && prev === "."))) {
      continue
    }
    const raw = trimBareUrlCandidate(match[0])
    if (!raw) {
      continue
    }
    const href = normalizeExternalHref(raw)
    if (!href) {
      continue
    }
    matches.push({ from: start, to: start + raw.length, raw, href })
  }
  return matches
}

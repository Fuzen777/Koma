export interface DiffLine {
  kind: "same" | "added" | "removed"
  text: string
}

export interface InlineDiffSpan {
  text: string
  changed: boolean
}

export interface EnhancedDiffLine extends DiffLine {
  spans?: InlineDiffSpan[]
}

export type FocusedDiffEntry =
  | { kind: "line"; line: EnhancedDiffLine; index: number }
  | { kind: "collapsed"; count: number }

const SECTION_START = "<!-- koma:start -->"
const SECTION_END = "<!-- koma:end -->"

/**
 * Line-by-line difference between two texts (longest common subsequence), in reading order:
 * removed lines come before the added lines that replace them.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  // common[i][j]: length of the longest common subsequence of a[i..] and b[j..].
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i] })
      i += 1
      j += 1
    } else if (common[i + 1][j] >= common[i][j + 1]) {
      lines.push({ kind: "removed", text: a[i] })
      i += 1
    } else {
      lines.push({ kind: "added", text: b[j] })
      j += 1
    }
  }
  for (; i < a.length; i += 1) {
    lines.push({ kind: "removed", text: a[i] })
  }
  for (; j < b.length; j += 1) {
    lines.push({ kind: "added", text: b[j] })
  }
  return lines
}

function tokenizeLine(text: string): string[] {
  return text.match(/\s+|[A-Za-z0-9_-]+|[^\sA-Za-z0-9_-]+/g) ?? []
}

function pushSpan(spans: InlineDiffSpan[], text: string, changed: boolean): void {
  if (!text) {
    return
  }
  const last = spans[spans.length - 1]
  if (last && last.changed === changed) {
    last.text += text
  } else {
    spans.push({ text, changed })
  }
}

function pairInlineSpans(
  removedText: string,
  addedText: string,
): { removed: InlineDiffSpan[]; added: InlineDiffSpan[] } | null {
  const a = tokenizeLine(removedText)
  const b = tokenizeLine(addedText)
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const removedSpans: InlineDiffSpan[] = []
  const addedSpans: InlineDiffSpan[] = []
  let sharedNonWhitespace = 0
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      if (a[i].trim().length > 0) {
        sharedNonWhitespace += 1
      }
      pushSpan(removedSpans, a[i], false)
      pushSpan(addedSpans, b[j], false)
      i += 1
      j += 1
    } else if (common[i + 1][j] >= common[i][j + 1]) {
      pushSpan(removedSpans, a[i], true)
      i += 1
    } else {
      pushSpan(addedSpans, b[j], true)
      j += 1
    }
  }
  for (; i < a.length; i += 1) {
    pushSpan(removedSpans, a[i], true)
  }
  for (; j < b.length; j += 1) {
    pushSpan(addedSpans, b[j], true)
  }
  if (sharedNonWhitespace === 0) {
    return null
  }
  return { removed: removedSpans, added: addedSpans }
}

/** Pairs adjacent removed/added lines and annotates token-level changes when they share context. */
export function annotateInlineDiffs(lines: ReadonlyArray<DiffLine>): EnhancedDiffLine[] {
  const result: EnhancedDiffLine[] = lines.map((line) => ({ ...line }))
  let index = 0
  while (index < result.length) {
    if (result[index].kind !== "removed") {
      index += 1
      continue
    }
    const removedStart = index
    while (index < result.length && result[index].kind === "removed") {
      index += 1
    }
    const addedStart = index
    while (index < result.length && result[index].kind === "added") {
      index += 1
    }
    const pairs = Math.min(addedStart - removedStart, index - addedStart)
    for (let offset = 0; offset < pairs; offset += 1) {
      const removedLine = result[removedStart + offset]
      const addedLine = result[addedStart + offset]
      const inline = pairInlineSpans(removedLine.text, addedLine.text)
      if (inline) {
        removedLine.spans = inline.removed
        addedLine.spans = inline.added
      }
    }
  }
  return result
}

/** Keeps changed lines plus `contextLines` of context, collapsing stretches of 2+ unchanged lines. */
export function collapseUnchangedLines(
  lines: ReadonlyArray<EnhancedDiffLine>,
  contextLines = 1,
): FocusedDiffEntry[] {
  const changedIndices = lines
    .map((line, index) => (line.kind !== "same" ? index : -1))
    .filter((index) => index >= 0)
  if (changedIndices.length === 0) {
    return lines.map((line, index) => ({ kind: "line", line, index }))
  }

  const visible = new Array<boolean>(lines.length).fill(false)
  for (const changed of changedIndices) {
    const start = Math.max(0, changed - contextLines)
    const end = Math.min(lines.length - 1, changed + contextLines)
    for (let i = start; i <= end; i += 1) {
      visible[i] = true
    }
  }

  // Never collapse a single hidden line: showing it directly takes the same height.
  for (let i = 0; i < visible.length; i += 1) {
    if (!visible[i]) {
      const prevVisible = i === 0 || visible[i - 1]
      const nextVisible = i === visible.length - 1 || visible[i + 1]
      if (prevVisible && nextVisible) {
        visible[i] = true
      }
    }
  }

  const entries: FocusedDiffEntry[] = []
  let i = 0
  while (i < lines.length) {
    if (visible[i]) {
      entries.push({ kind: "line", line: lines[i], index: i })
      i += 1
    } else {
      let hiddenCount = 0
      while (i < lines.length && !visible[i]) {
        hiddenCount += 1
        i += 1
      }
      entries.push({ kind: "collapsed", count: hiddenCount })
    }
  }
  return entries
}

function startsWithBullet(text: string): boolean {
  const trimmed = text.trimStart()
  return trimmed.startsWith("- ") || trimmed.startsWith("* ")
}

/**
 * Replaces the project's saved `agent_notes` at the tail of Koma's `AGENTS.md` section with
 * `editedNotes`, using the same bullet/paragraph joining rule as `koma-core::agents_md`.
 */
export function withEditedAgentNotes(
  section: string,
  savedNotes: string | null | undefined,
  editedNotes: string,
): string {
  const normalized = section.replace(/\r\n/g, "\n")
  if (!normalized.startsWith(`${SECTION_START}\n`) || !normalized.endsWith(`\n${SECTION_END}`)) {
    return section
  }
  let body = normalized.slice(SECTION_START.length + 1, normalized.length - SECTION_END.length - 1)
  const trimmedSaved = savedNotes?.replace(/\r\n/g, "\n").trim() ?? ""
  if (trimmedSaved) {
    if (body === trimmedSaved) {
      body = ""
    } else if (body.endsWith(`\n\n${trimmedSaved}`)) {
      body = body.slice(0, body.length - trimmedSaved.length - 2)
    } else if (body.endsWith(`\n${trimmedSaved}`)) {
      body = body.slice(0, body.length - trimmedSaved.length - 1)
    }
  }
  const trimmedEdited = editedNotes.replace(/\r\n/g, "\n").trim()
  if (trimmedEdited) {
    const lastLine =
      body
        .split("\n")
        .reverse()
        .find((line) => line.trim().length > 0) ?? ""
    const separator = startsWithBullet(trimmedEdited) && startsWithBullet(lastLine) ? "\n" : "\n\n"
    body = body ? `${body}${separator}${trimmedEdited}` : trimmedEdited
  }
  return `${SECTION_START}\n${body}\n${SECTION_END}`
}

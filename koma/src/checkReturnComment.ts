import type { CheckResult } from "./bindings/CheckResult"
import type { CheckTier } from "./bindings/CheckTier"
import type { Comment } from "./bindings/Comment"
import type { TaskCheckStatus } from "./bindings/TaskCheckStatus"

export interface ResolvedCheckReturnItem {
  tier: CheckTier
  header?: string
  text: string
  note?: string
}

export interface ResolvedCheckReturn {
  checkId?: string
  checkTitle: string
  runId?: string
  result: CheckResult
  evidence?: string
  failedItems: ResolvedCheckReturnItem[]
  isLegacy: boolean
}

const LEGACY_HEADER_RE = /^\*\*Sent Back by Check:\*\*\s+(.+?)\s+\((Failed|Partial|Passed)\)\s*$/i
const FAILED_ITEMS_HEADING_RE = /^\*\*Failed items:\*\*\s*$/i
const FAILED_ITEM_LINE_RE = /^-\s+\[(Main|Sub)\]\s+(.*)$/i
const SUBHEADER_PREFIX_RE = /^\[([^\]]+)\]\s+(.*)$/
const NOTE_CONT_RE = /^\s{2,}>\s?(.*)$/

function parseResult(raw: string): CheckResult {
  const lower = raw.toLowerCase()
  if (lower === "partial") {
    return "partial"
  }
  if (lower === "passed") {
    return "passed"
  }
  return "failed"
}

function matchCheckIdByTitle(
  checkTitle: string,
  linkedChecks?: ReadonlyArray<TaskCheckStatus>,
): string | undefined {
  if (!linkedChecks || linkedChecks.length === 0) {
    return undefined
  }
  const target = checkTitle.trim().toLowerCase()
  return linkedChecks.find((check) => check.title.trim().toLowerCase() === target)?.check_id
}

function parseLegacyFailedItems(lines: ReadonlyArray<string>): ResolvedCheckReturnItem[] {
  const items: ResolvedCheckReturnItem[] = []
  let current: {
    tier: CheckTier
    header?: string
    text: string
    noteLines: string[]
  } | null = null

  const flush = () => {
    if (!current) {
      return
    }
    const joinedNote = current.noteLines.join("\n").trim()
    items.push({
      tier: current.tier,
      header: current.header,
      text: current.text,
      note: joinedNote.length > 0 ? joinedNote : undefined,
    })
    current = null
  }

  for (const rawLine of lines) {
    const itemMatch = FAILED_ITEM_LINE_RE.exec(rawLine.trim())
    if (itemMatch) {
      flush()
      const tier: CheckTier = itemMatch[1].toLowerCase() === "sub" ? "sub" : "main"
      let rest = itemMatch[2].trim()
      let header: string | undefined
      const headerMatch = SUBHEADER_PREFIX_RE.exec(rest)
      if (headerMatch) {
        header = headerMatch[1].trim() || undefined
        rest = headerMatch[2].trim()
      }
      const sepIndex = rest.indexOf(" — ")
      if (sepIndex !== -1) {
        const text = rest.slice(0, sepIndex).trim()
        const note = rest.slice(sepIndex + 3).trim()
        current = { tier, header, text, noteLines: note ? [note] : [] }
      } else {
        current = { tier, header, text: rest, noteLines: [] }
      }
      continue
    }

    if (current) {
      const noteMatch = NOTE_CONT_RE.exec(rawLine)
      if (noteMatch) {
        current.noteLines.push(noteMatch[1])
      } else if (rawLine.trim().length > 0 && current.noteLines.length > 0) {
        current.noteLines.push(rawLine.trim())
      }
    }
  }
  flush()
  return items
}

/**
 * Extracts structured Sent Back by Check data from a comment, preferring `comment.check_return`
 * and falling back to parsing legacy `**Sent Back by Check:**` Markdown comments.
 */
export function resolveCheckReturnComment(
  comment: Comment,
  linkedChecks?: ReadonlyArray<TaskCheckStatus>,
): ResolvedCheckReturn | null {
  if (comment.check_return) {
    const data = comment.check_return
    return {
      checkId: data.check_id,
      checkTitle: data.check_title,
      runId: data.run_id,
      result: data.result,
      evidence: data.evidence?.trim() || undefined,
      failedItems: (data.failed_items ?? []).map((item) => ({
        tier: item.tier,
        header: item.header?.trim() || undefined,
        text: item.text,
        note: item.note?.trim() || undefined,
      })),
      isLegacy: false,
    }
  }

  const lines = comment.body.replace(/\r\n/g, "\n").split("\n")
  const firstIndex = lines.findIndex((line) => line.trim().length > 0)
  if (firstIndex === -1) {
    return null
  }
  const headerMatch = LEGACY_HEADER_RE.exec(lines[firstIndex].trim())
  if (!headerMatch) {
    return null
  }

  const checkTitle = headerMatch[1].trim()
  const result = parseResult(headerMatch[2])
  const afterHeader = lines.slice(firstIndex + 1)
  const failedHeadingIndex = afterHeader.findIndex((line) =>
    FAILED_ITEMS_HEADING_RE.test(line.trim()),
  )

  const evidenceLines =
    failedHeadingIndex === -1 ? afterHeader : afterHeader.slice(0, failedHeadingIndex)
  const evidence = evidenceLines.join("\n").trim() || undefined
  const failedItems =
    failedHeadingIndex === -1
      ? []
      : parseLegacyFailedItems(afterHeader.slice(failedHeadingIndex + 1))

  return {
    checkId: matchCheckIdByTitle(checkTitle, linkedChecks),
    checkTitle,
    result,
    evidence,
    failedItems,
    isLegacy: true,
  }
}

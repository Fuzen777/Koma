import type { Check } from "./bindings/Check"
import type { CheckGroup } from "./bindings/CheckGroup"
import type { CheckItem } from "./bindings/CheckItem"
import type { CheckItemStatus } from "./bindings/CheckItemStatus"
import type { CheckResult } from "./bindings/CheckResult"
import type { CheckRun } from "./bindings/CheckRun"
import type { CheckSections } from "./bindings/CheckSections"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { RecordRunItemInput } from "./bindings/RecordRunItemInput"

export interface TierCoverage {
  total: number
  passed: number
  failed: number
  untested: number
}

export interface CheckCoverage {
  main: TierCoverage
  sub: TierCoverage
  total: number
  tested: number
  untested: number
  anyFailed: boolean
  allMainPassed: boolean
  allPassed: boolean
  derivedResult: CheckResult
}

const FENCE_LINE_RE = /^\s{0,3}(`{3,}|~{3,})/
const BULLET_RE = /^[-*+]\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/
const NUMBERED_RE = /^\d+[.)]\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/

/** Parses checkable step lines from legacy freeform Markdown outside fenced code blocks. */
export function parseLegacyStepLines(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/)
  const extracted: string[] = []
  let activeFence: { char: "`" | "~"; len: number } | null = null

  for (const raw of lines) {
    const trimmed = raw.trimStart()
    const fenceMatch = FENCE_LINE_RE.exec(trimmed)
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
    const line = trimmed.trimEnd()
    if (!line) {
      continue
    }
    const bulletMatch = BULLET_RE.exec(line)
    if (bulletMatch) {
      const text = bulletMatch[2].trim()
      if (text) {
        extracted.push(text)
      }
      continue
    }
    const numberedMatch = NUMBERED_RE.exec(line)
    if (numberedMatch) {
      const text = numberedMatch[2].trim()
      if (text) {
        extracted.push(text)
      }
    }
  }

  if (extracted.length === 0) {
    const fallback = markdown.trim()
    if (fallback) {
      extracted.push(fallback)
    }
  }
  return extracted
}

/** Converts legacy freeform Markdown steps into deterministic `CheckItem[]` entries. */
export function parseLegacyCheckItems(steps: string): CheckItem[] {
  return parseLegacyStepLines(steps).map((text, index) => ({
    id: `legacy-${index + 1}`,
    text,
  }))
}

export function hasStructuredItems(sections: CheckSections | null | undefined): boolean {
  if (!sections) {
    return false
  }
  const hasAny = (groups: ReadonlyArray<CheckGroup>) =>
    groups.some((group) => group.items.some((item) => item.text.trim().length > 0))
  return hasAny(sections.main) || hasAny(sections.sub)
}

/**
 * Returns the check's structured sections when defined, or synthesizes a single Main group from
 * legacy Markdown `steps` so every check can be ticked interactively.
 */
export function getEffectiveSections(check: Check): {
  sections: CheckSections
  isLegacy: boolean
} {
  if (hasStructuredItems(check.sections) && check.sections) {
    return { sections: check.sections, isLegacy: false }
  }
  const legacyItems = parseLegacyCheckItems(check.steps)
  return {
    sections: {
      main: legacyItems.length > 0 ? [{ items: legacyItems }] : [],
      sub: [],
    },
    isLegacy: true,
  }
}

/** Flattens every item in a check's sections in display order (`main` then `sub`). */
export function flattenSectionItems(sections: CheckSections): Array<{
  item: CheckItem
  tier: "main" | "sub"
  header?: string
}> {
  const out: Array<{ item: CheckItem; tier: "main" | "sub"; header?: string }> = []
  for (const group of sections.main) {
    for (const item of group.items) {
      out.push({ item, tier: "main", header: group.header })
    }
  }
  for (const group of sections.sub) {
    for (const item of group.items) {
      out.push({ item, tier: "sub", header: group.header })
    }
  }
  return out
}

/**
 * Converts a legacy v1 check's `steps` and `expected` into structured Main items. Pairs numbered
 * or bulleted `expected` lines 1-to-1 when counts match (or attaches single-step `expected`),
 * keeping unmatched `expected` text intact in `remainingExpected` so nothing is lost.
 */
export function convertLegacyCheckToSections(check: Pick<Check, "steps" | "expected">): {
  sections: CheckSections
  remainingExpected: string
} {
  const stepLines = parseLegacyStepLines(check.steps)
  const expectedLines = check.expected.trim() ? parseLegacyStepLines(check.expected) : []

  let items: CheckItem[]
  let remainingExpected = ""

  if (stepLines.length > 0 && expectedLines.length === stepLines.length) {
    items = stepLines.map((text, index) => ({
      id: `m-${index + 1}`,
      text,
      expected: expectedLines[index],
    }))
  } else if (stepLines.length === 1 && check.expected.trim()) {
    items = [
      {
        id: "m-1",
        text: stepLines[0],
        expected: check.expected.trim(),
      },
    ]
  } else {
    items = stepLines.map((text, index) => ({
      id: `m-${index + 1}`,
      text,
    }))
    remainingExpected = check.expected.trim()
  }

  return {
    sections: {
      main: items.length > 0 ? [{ items }] : [],
      sub: [],
    },
    remainingExpected,
  }
}

function finalizeCoverage(main: TierCoverage, sub: TierCoverage): CheckCoverage {
  const total = main.total + sub.total
  const untested = main.untested + sub.untested
  const tested = total - untested
  const anyFailed = main.failed + sub.failed > 0
  const allMainPassed = main.total > 0 && main.passed === main.total
  const allPassed =
    total > 0 &&
    !anyFailed &&
    main.passed === main.total &&
    sub.passed === sub.total
  const derivedResult: CheckResult = anyFailed
    ? "failed"
    : allMainPassed
      ? "passed"
      : "partial"
  return {
    main,
    sub,
    total,
    tested,
    untested,
    anyFailed,
    allMainPassed,
    allPassed,
    derivedResult,
  }
}

/** Computes live tier counts and derived run outcome for the interactive runner. */
export function computeCheckCoverage(
  sections: CheckSections,
  itemStates: Readonly<Record<string, CheckItemStatus>>,
): CheckCoverage {
  const main: TierCoverage = { total: 0, passed: 0, failed: 0, untested: 0 }
  const sub: TierCoverage = { total: 0, passed: 0, failed: 0, untested: 0 }

  for (const { item, tier } of flattenSectionItems(sections)) {
    const bucket = tier === "main" ? main : sub
    bucket.total += 1
    const status = itemStates[item.id] ?? "untested"
    bucket[status] += 1
  }

  return finalizeCoverage(main, sub)
}

/** Computes historical coverage strictly from a run's immutable `item_results` snapshot. */
export function computeRunCoverage(run: CheckRun | null | undefined): CheckCoverage | null {
  const results = run?.item_results
  if (!results || results.length === 0) {
    return null
  }
  const main: TierCoverage = { total: 0, passed: 0, failed: 0, untested: 0 }
  const sub: TierCoverage = { total: 0, passed: 0, failed: 0, untested: 0 }
  for (const entry of results) {
    const bucket = entry.tier === "main" ? main : sub
    bucket.total += 1
    bucket[entry.status] += 1
  }
  return finalizeCoverage(main, sub)
}

/** Most recent human run that recorded per-item coverage snapshots. */
export function latestHumanRunWithItems(check: Check): CheckRun | null {
  for (let i = check.runs.length - 1; i >= 0; i -= 1) {
    const run = check.runs[i]
    if (run.author_type === "human" && run.item_results && run.item_results.length > 0) {
      return run
    }
  }
  return null
}

/** Most recent agent run for a check (for compact Bot status pills). */
export function latestAgentRun(check: Check): CheckRun | null {
  for (let i = check.runs.length - 1; i >= 0; i -= 1) {
    const run = check.runs[i]
    if (run.author_type === "agent") {
      return run
    }
  }
  return null
}

/** Most recent human run for a check. */
export function latestHumanRun(check: Check): CheckRun | null {
  for (let i = check.runs.length - 1; i >= 0; i -= 1) {
    const run = check.runs[i]
    if (run.author_type === "human") {
      return run
    }
  }
  return null
}

/** Whether the check's latest human run left at least one item untested. */
export function hasUntestedItemsInLatestHumanRun(summary: CheckSummary): boolean {
  const run = latestHumanRunWithItems(summary.check)
  const coverage = computeRunCoverage(run)
  return coverage !== null && coverage.untested > 0
}

/** Tri-state untested filter mode for the Checks queue rail. */
export type ChecksUntestedFilter = "off" | "main" | "all"

/**
 * Matches checks against the tri-state **Has Untested Items** filter:
 * - `off`: matches every check.
 * - `main`: checks with untested Main items (including Waiting on You or never-run-by-human checks).
 * - `all`: checks with untested Main or Sub items (including Waiting on You or never-run-by-human checks).
 * Items marked `failed` count as tested (not untested).
 */
export function matchesUntestedFilter(
  summary: CheckSummary,
  mode: ChecksUntestedFilter,
): boolean {
  if (mode === "off") {
    return true
  }
  if (summary.outstanding_for.length > 0) {
    return true
  }
  const run = latestHumanRunWithItems(summary.check)
  const coverage = computeRunCoverage(run)
  if (!coverage) {
    return true
  }
  return mode === "main" ? coverage.main.untested > 0 : coverage.untested > 0
}

/** Ghost-hint map (`item_id` -> `"failed"` or `"untested"`) from the previous human run. */
export function buildLastHumanItemHints(check: Check): Map<string, "failed" | "untested"> {
  const hints = new Map<string, "failed" | "untested">()
  const run = latestHumanRunWithItems(check)
  if (!run?.item_results) {
    return hints
  }
  for (const item of run.item_results) {
    if (item.status === "failed" || item.status === "untested") {
      hints.set(item.item_id, item.status)
    }
  }
  return hints
}

/** Builds `RecordRunItemInput[]` snapshot inputs for the core / stand-in API. */
export function buildRunItemInputs(
  sections: CheckSections,
  itemStates: Readonly<Record<string, CheckItemStatus>>,
  itemNotes: Readonly<Record<string, string>>,
  quickValidated = false,
): RecordRunItemInput[] {
  return flattenSectionItems(sections).map(({ item, tier, header }) => {
    const status: CheckItemStatus = quickValidated ? "untested" : (itemStates[item.id] ?? "untested")
    const rawNote = quickValidated ? "" : (itemNotes[item.id] ?? "").trim()
    return {
      item_id: item.id,
      tier,
      header,
      text: item.text,
      expected: item.expected,
      status,
      note: status === "failed" && rawNote ? rawNote : undefined,
    }
  })
}

/** Strips empty groups/items and assigns stable unique IDs before saving structured sections. */
export function normalizeCheckSections(sections: CheckSections): CheckSections {
  const used = new Set<string>()
  const normalizeTier = (groups: ReadonlyArray<CheckGroup>, prefix: "m" | "s"): CheckGroup[] => {
    let nextIdx = 1
    const result: CheckGroup[] = []
    for (const group of groups) {
      const header = group.header?.trim() || undefined
      const items: CheckItem[] = []
      for (const item of group.items) {
        const text = item.text.trim()
        if (!text) {
          continue
        }
        const expected = item.expected?.trim() || undefined
        const candidate = item.id.trim()
        let id: string
        if (candidate && !used.has(candidate.toLowerCase())) {
          id = candidate
          used.add(candidate.toLowerCase())
        } else {
          do {
            id = `${prefix}-${nextIdx}`
            nextIdx += 1
          } while (used.has(id.toLowerCase()))
          used.add(id.toLowerCase())
        }
        items.push({ id, text, expected })
      }
      if (items.length > 0) {
        result.push({ header, items })
      }
    }
    return result
  }

  return {
    main: normalizeTier(sections.main, "m"),
    sub: normalizeTier(sections.sub, "s"),
  }
}

/** Generates a unique item ID when adding a new item inside the Check Editor. */
export function nextEditorItemId(sections: CheckSections, tier: "main" | "sub"): string {
  const used = new Set(flattenSectionItems(sections).map(({ item }) => item.id.toLowerCase()))
  const prefix = tier === "main" ? "m" : "s"
  let index = 1
  while (used.has(`${prefix}-${index}`)) {
    index += 1
  }
  return `${prefix}-${index}`
}

/** Builds a concise Markdown tooltip summary of a check's section item counts. */
export function formatCoverageTooltip(
  coverage: CheckCoverage,
  labels: {
    main: string
    sub: string
    passed: string
    failed: string
    untested: string
  },
): string {
  const part = (name: string, tier: TierCoverage) => {
    const pieces = [`${name}: ${tier.passed}/${tier.total} ${labels.passed}`]
    if (tier.failed > 0) {
      pieces.push(`${tier.failed} ${labels.failed}`)
    }
    if (tier.untested > 0) {
      pieces.push(`${tier.untested} ${labels.untested}`)
    }
    return pieces.join(", ")
  }
  if (coverage.sub.total === 0) {
    return part(labels.main, coverage.main)
  }
  return `${part(labels.main, coverage.main)} · ${part(labels.sub, coverage.sub)}`
}

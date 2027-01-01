import { useSyncExternalStore } from "react"
import type { CheckItemStatus } from "./bindings/CheckItemStatus"
import type { CheckResult } from "./bindings/CheckResult"
import type { CheckSections } from "./bindings/CheckSections"

/** An unrecorded run of a check: kept on this PC until the run is recorded or reset. */
export interface CheckDraft {
  states: Readonly<Record<string, CheckItemStatus>>
  notes: Readonly<Record<string, string>>
  evidence: string
  /** The result chosen by hand, or null while it follows the ticks. */
  resultOverride: CheckResult | null
  /** When it was last changed (ISO), or null for a run not started. */
  updatedAt: string | null
}

export type CheckDrafts = Readonly<Record<string, CheckDraft>>

export const EMPTY_CHECK_DRAFT: CheckDraft = {
  states: {},
  notes: {},
  evidence: "",
  resultOverride: null,
  updatedAt: null,
}

const STORAGE_KEY = "koma.check-drafts"

export function checkDraftKey(projectUid: string, checkId: string): string {
  return `${projectUid}/${checkId}`
}

function sectionItemIds(sections: CheckSections): Set<string> {
  return new Set(
    [...sections.main, ...sections.sub].flatMap((group) => group.items.map((item) => item.id)),
  )
}

/** Whether a draft holds anything for the check as it is now; items since removed don't count. */
export function isCheckStarted(draft: CheckDraft | undefined, sections: CheckSections): boolean {
  if (!draft) {
    return false
  }
  if (draft.evidence.trim() || draft.resultOverride) {
    return true
  }
  const itemIds = sectionItemIds(sections)
  return Object.entries(draft.states).some(
    ([itemId, status]) => status !== "untested" && itemIds.has(itemId),
  )
}

function isBlank(draft: CheckDraft): boolean {
  return (
    !draft.evidence.trim() &&
    !draft.resultOverride &&
    Object.values(draft.states).every((status) => status === "untested") &&
    Object.values(draft.notes).every((note) => !note.trim())
  )
}

/** Drafts after one changes; one left with nothing in it is dropped. */
export function withCheckDraft(
  drafts: CheckDrafts,
  key: string,
  change: (previous: CheckDraft) => CheckDraft,
  now: string,
): CheckDrafts {
  const next = change(drafts[key] ?? EMPTY_CHECK_DRAFT)
  const { [key]: _previous, ...others } = drafts
  return isBlank(next) ? others : { ...others, [key]: { ...next, updatedAt: now } }
}

/**
 * The unrecorded run of a check, unless a pass was logged on an ongoing task since: the check then
 * starts over (`CheckSummary.pass_at`).
 */
export function currentCheckDraft(
  draft: CheckDraft | undefined,
  passAt: string | undefined,
): CheckDraft | undefined {
  return draft?.updatedAt && passAt && Date.parse(passAt) > Date.parse(draft.updatedAt)
    ? undefined
    : draft
}

/** True when a task went back to Review after the draft's last change, so its ticks may be outdated. */
export function isDraftOutdated(
  draft: CheckDraft,
  reviewSince: ReadonlyArray<string | null | undefined>,
): boolean {
  if (!draft.updatedAt) {
    return false
  }
  const changedAt = Date.parse(draft.updatedAt)
  return reviewSince.some((entered) => entered && Date.parse(entered) > changedAt)
}

function readStored(): CheckDrafts {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed as Record<string, Partial<CheckDraft>>).map(([key, draft]) => [
        key,
        { ...EMPTY_CHECK_DRAFT, ...draft },
      ]),
    )
  } catch {
    return {}
  }
}

let current: CheckDrafts | null = null
const listeners = new Set<() => void>()

function snapshot(): CheckDrafts {
  current ??= readStored()
  return current
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function changeCheckDraft(key: string, change: (previous: CheckDraft) => CheckDraft): void {
  current = withCheckDraft(snapshot(), key, change, new Date().toISOString())
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    // Without storage the draft still lasts until the app closes.
  }
  listeners.forEach((listener) => listener())
}

export function clearCheckDraft(key: string): void {
  changeCheckDraft(key, () => EMPTY_CHECK_DRAFT)
}

/** Every unrecorded run on this PC, by `checkDraftKey`. */
export function useCheckDrafts(): CheckDrafts {
  return useSyncExternalStore(subscribe, snapshot)
}

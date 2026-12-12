import type { CheckResult } from "./bindings/CheckResult"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { TaskCheckStatus } from "./bindings/TaskCheckStatus"

/** What recording a run does to the tasks the check gates. */
export type CheckRunMove = "none" | "done" | "back"

/** One gated task that still has other outstanding checks besides the current one. */
export interface BlockedGatedTask {
  taskId: string
  otherCheckTitles: string[]
}

/** Breakdown of gated tasks by whether other checks still keep them out of Done. */
export interface OtherOutstandingChecks {
  readyTaskIds: string[]
  blockedTasks: BlockedGatedTask[]
  otherCheckTitles: string[]
}

/** Copy passed into `pendingDoneBadge` from `strings.ts` so the helper stays pure and testable. */
export interface PendingDoneBadgeCopy {
  checkSingular: string
  checkPlural: string
  of: string
  ready: string
  skipSinglePrefix: string
  skipMultiPrefix: string
  partialReadyPrefix: string
  partialSkippedPrefix: string
}

/** Pill label and hover explanation shown beside Record & Mark Done when other checks remain. */
export interface PendingDoneBadge {
  label: string
  tooltip: string
}

/**
 * The move a result suggests, drawn as the primary button: Passed marks the gated tasks Done,
 * Failed sends them back, and Partial suggests neither, since it can mean either.
 */
export function suggestedMove(result: CheckResult): CheckRunMove {
  if (result === "passed") {
    return "done"
  }
  if (result === "failed") {
    return "back"
  }
  return "none"
}

/** The comment a sent-back task gets: which check bounced it, the result, and the evidence. */
export function sentBackComment(
  heading: string,
  checkTitle: string,
  resultLabel: string,
  evidence: string,
): string {
  const lead = `**${heading}:** ${checkTitle} (${resultLabel})`
  const detail = evidence.trim()
  return detail ? `${lead}\n\n${detail}` : lead
}

/** Waiting checks per project, for the sidebar and the Checks tab. */
export function waitingCountsByProject(
  outstanding: ReadonlyArray<OutstandingCheck>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of outstanding) {
    counts.set(item.project_uid, (counts.get(item.project_uid) ?? 0) + 1)
  }
  return counts
}

function appendUniqueTitle(titles: string[], title: string): void {
  if (!titles.includes(title)) {
    titles.push(title)
  }
}

/**
 * Splits a check's gated tasks into those ready for Done once this check passes and those still
 * waiting on other outstanding checks, using the project's `CheckSummary` list.
 */
export function otherOutstandingChecksFromSummaries(
  checkId: string,
  gatedTaskIds: ReadonlyArray<string>,
  summaries: ReadonlyArray<CheckSummary>,
  resolveCanonicalId?: (id: string) => string,
): OtherOutstandingChecks {
  const normalize = (id: string) => (resolveCanonicalId ? resolveCanonicalId(id) : id).toLowerCase()
  const currentId = checkId.toLowerCase()
  const otherSummaries = summaries.filter((summary) => summary.check.id.toLowerCase() !== currentId)

  const readyTaskIds: string[] = []
  const blockedTasks: BlockedGatedTask[] = []
  const otherCheckTitles: string[] = []

  for (const taskId of gatedTaskIds) {
    const targetKey = normalize(taskId)
    const taskOtherTitles: string[] = []
    for (const summary of otherSummaries) {
      if (summary.outstanding_for.some((id) => normalize(id) === targetKey)) {
        appendUniqueTitle(taskOtherTitles, summary.check.title)
        appendUniqueTitle(otherCheckTitles, summary.check.title)
      }
    }
    if (taskOtherTitles.length === 0) {
      readyTaskIds.push(taskId)
    } else {
      blockedTasks.push({ taskId, otherCheckTitles: taskOtherTitles })
    }
  }

  return { readyTaskIds, blockedTasks, otherCheckTitles }
}

/**
 * Computes `OtherOutstandingChecks` for a single task from its `TaskCheckStatus` list in the
 * task drawer.
 */
export function otherOutstandingChecksFromTaskChecks(
  checkId: string,
  taskId: string,
  taskChecks: ReadonlyArray<TaskCheckStatus>,
): OtherOutstandingChecks {
  const currentId = checkId.toLowerCase()
  const otherCheckTitles: string[] = []
  for (const check of taskChecks) {
    if (check.check_id.toLowerCase() !== currentId && check.outstanding) {
      appendUniqueTitle(otherCheckTitles, check.title)
    }
  }
  if (otherCheckTitles.length === 0) {
    return { readyTaskIds: [taskId], blockedTasks: [], otherCheckTitles: [] }
  }
  return {
    readyTaskIds: [],
    blockedTasks: [{ taskId, otherCheckTitles }],
    otherCheckTitles,
  }
}

/** Whether every linked check on a task has cleared (no check remains outstanding). */
export function allTaskChecksPassed(
  checks: ReadonlyArray<Pick<TaskCheckStatus, "outstanding">> | undefined,
): boolean {
  return !(checks ?? []).some((check) => check.outstanding)
}

/**
 * Builds the amber pill label and tooltip beside Record & Mark Done when any gated task still
 * depends on other outstanding checks; returns null when all gated tasks are ready.
 */
export function pendingDoneBadge(
  other: OtherOutstandingChecks | undefined,
  copy: PendingDoneBadgeCopy,
): PendingDoneBadge | null {
  if (!other || other.blockedTasks.length === 0) {
    return null
  }
  const formatBlocked = () =>
    other.blockedTasks.map((b) => `${b.taskId} (${b.otherCheckTitles.join(", ")})`).join("; ")

  if (other.readyTaskIds.length > 0) {
    const total = other.readyTaskIds.length + other.blockedTasks.length
    return {
      label: `${other.readyTaskIds.length} ${copy.of} ${total} ${copy.ready}`,
      tooltip: `${copy.partialReadyPrefix} (${other.readyTaskIds.join(", ")}). ${copy.partialSkippedPrefix} ${formatBlocked()}.`,
    }
  }

  const count = other.otherCheckTitles.length
  const label = `+${count} ${count === 1 ? copy.checkSingular : copy.checkPlural}`
  const tooltip =
    other.blockedTasks.length === 1
      ? `${copy.skipSinglePrefix} ${other.otherCheckTitles.join(", ")}.`
      : `${copy.skipMultiPrefix} ${formatBlocked()}.`
  return { label, tooltip }
}

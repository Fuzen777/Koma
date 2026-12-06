import type { CheckResult } from "./bindings/CheckResult"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"

/** What recording a run does to the tasks the check gates. */
export type CheckRunMove = "none" | "done" | "back"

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

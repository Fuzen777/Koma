import { describe, expect, it } from "vitest"
import type { CheckSummary } from "./bindings/CheckSummary"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import type { TaskCheckStatus } from "./bindings/TaskCheckStatus"
import {
  allTaskChecksPassed,
  otherOutstandingChecksFromSummaries,
  otherOutstandingChecksFromTaskChecks,
  pendingDoneBadge,
  sentBackComment,
  suggestedMove,
  waitingCountsByProject,
} from "./checkRunActions"

describe("suggestedMove", () => {
  it("suggests Done for Passed, Send Back for Failed and neither for Partial", () => {
    expect(suggestedMove("passed")).toBe("done")
    expect(suggestedMove("failed")).toBe("back")
    expect(suggestedMove("partial")).toBe("none")
  })
})

describe("sentBackComment", () => {
  it("names the check and result, then the evidence", () => {
    expect(sentBackComment("Sent Back by Check", "Drag a Link", "Failed", " Nothing happened. ")).toBe(
      "**Sent Back by Check:** Drag a Link (Failed)\n\nNothing happened.",
    )
  })

  it("leaves out empty evidence", () => {
    expect(sentBackComment("Sent Back by Check", "Drag a Link", "Partial", "  ")).toBe(
      "**Sent Back by Check:** Drag a Link (Partial)",
    )
  })
})

describe("waitingCountsByProject", () => {
  it("counts waiting checks per project", () => {
    const item = (project_uid: string, check_id: string): OutstandingCheck => ({
      project_uid,
      project_name: project_uid,
      check_id,
      title: check_id,
      task_ids: ["T-1"],
      last_run: null,
    })
    const counts = waitingCountsByProject([item("a", "1"), item("a", "2"), item("b", "1")])
    expect(counts.get("a")).toBe(2)
    expect(counts.get("b")).toBe(1)
    expect(counts.get("c")).toBeUndefined()
  })
})

function makeSummary(id: string, title: string, outstandingFor: string[]): CheckSummary {
  return {
    check: {
      schema_version: 1,
      id,
      title,
      steps: "",
      expected: "",
      tasks: outstandingFor,
      runs: [],
      created_at: "2026-12-12T00:00:00Z",
      updated_at: "2026-12-12T00:00:00Z",
    },
    last_run: null,
    outstanding_for: outstandingFor,
  }
}

function makeTaskCheck(checkId: string, title: string, outstanding: boolean): TaskCheckStatus {
  return {
    check_id: checkId,
    title,
    last_run: null,
    outstanding,
  }
}

const badgeCopy = {
  checkSingular: "Check",
  checkPlural: "Checks",
  of: "of",
  ready: "Ready",
  skipSinglePrefix: "Mark Done will be skipped until other checks pass:",
  skipMultiPrefix: "Mark Done will be skipped until each task's other checks pass:",
  partialReadyPrefix: "Only ready tasks will be marked Done",
  partialSkippedPrefix: "Skipped until other checks pass:",
}

describe("otherOutstandingChecksFromSummaries", () => {
  it("treats a single task with no other outstanding checks as ready", () => {
    const summaries = [makeSummary("check-a", "Check A", ["KOMA-1"])]
    expect(otherOutstandingChecksFromSummaries("check-a", ["KOMA-1"], summaries)).toEqual({
      readyTaskIds: ["KOMA-1"],
      blockedTasks: [],
      otherCheckTitles: [],
    })
  })

  it("collects one or more other outstanding checks for a blocked task", () => {
    const summaries = [
      makeSummary("check-a", "Check A", ["KOMA-1"]),
      makeSummary("check-b", "Check B", ["KOMA-1"]),
      makeSummary("check-c", "Check C", ["KOMA-1"]),
    ]
    expect(otherOutstandingChecksFromSummaries("check-a", ["KOMA-1"], summaries)).toEqual({
      readyTaskIds: [],
      blockedTasks: [{ taskId: "KOMA-1", otherCheckTitles: ["Check B", "Check C"] }],
      otherCheckTitles: ["Check B", "Check C"],
    })
  })

  it("separates ready and blocked tasks for a shared check and deduplicates titles", () => {
    const summaries = [
      makeSummary("shared", "Shared Check", ["KOMA-1", "KOMA-2", "KOMA-3"]),
      makeSummary("check-b", "Check B", ["KOMA-2", "KOMA-3"]),
      makeSummary("check-c", "Check C", ["KOMA-3"]),
    ]
    expect(
      otherOutstandingChecksFromSummaries("shared", ["KOMA-1", "KOMA-2", "KOMA-3"], summaries),
    ).toEqual({
      readyTaskIds: ["KOMA-1"],
      blockedTasks: [
        { taskId: "KOMA-2", otherCheckTitles: ["Check B"] },
        { taskId: "KOMA-3", otherCheckTitles: ["Check B", "Check C"] },
      ],
      otherCheckTitles: ["Check B", "Check C"],
    })
  })

  it("matches historical aliases through resolveCanonicalId", () => {
    const summaries = [
      makeSummary("check-a", "Check A", ["KOMA-1"]),
      makeSummary("check-b", "Check B", ["OLD-1"]),
    ]
    const resolve = (id: string) => (id === "OLD-1" ? "KOMA-1" : id)
    expect(otherOutstandingChecksFromSummaries("check-a", ["KOMA-1"], summaries, resolve)).toEqual({
      readyTaskIds: [],
      blockedTasks: [{ taskId: "KOMA-1", otherCheckTitles: ["Check B"] }],
      otherCheckTitles: ["Check B"],
    })
  })
})

describe("otherOutstandingChecksFromTaskChecks", () => {
  it("excludes the current check case-insensitively and ignores passed checks", () => {
    const checks = [
      makeTaskCheck("Check-A", "Check A", true),
      makeTaskCheck("check-b", "Check B", false),
    ]
    expect(otherOutstandingChecksFromTaskChecks("check-a", "KOMA-1", checks)).toEqual({
      readyTaskIds: ["KOMA-1"],
      blockedTasks: [],
      otherCheckTitles: [],
    })
  })

  it("reports other outstanding checks on the task", () => {
    const checks = [
      makeTaskCheck("check-a", "Check A", true),
      makeTaskCheck("check-b", "Check B", true),
      makeTaskCheck("check-c", "Check C", false),
    ]
    expect(otherOutstandingChecksFromTaskChecks("check-a", "KOMA-1", checks)).toEqual({
      readyTaskIds: [],
      blockedTasks: [{ taskId: "KOMA-1", otherCheckTitles: ["Check B"] }],
      otherCheckTitles: ["Check B"],
    })
  })
})

describe("allTaskChecksPassed", () => {
  it("returns true when undefined, empty, or all checks are cleared", () => {
    expect(allTaskChecksPassed(undefined)).toBe(true)
    expect(allTaskChecksPassed([])).toBe(true)
    expect(
      allTaskChecksPassed([
        makeTaskCheck("check-a", "Check A", false),
        makeTaskCheck("check-b", "Check B", false),
      ]),
    ).toBe(true)
  })

  it("returns false when any check (including the current one after Partial/Failed) is outstanding", () => {
    expect(
      allTaskChecksPassed([
        makeTaskCheck("check-a", "Check A", true),
        makeTaskCheck("check-b", "Check B", false),
      ]),
    ).toBe(false)
  })
})

describe("pendingDoneBadge", () => {
  it("returns null when no gated tasks are blocked", () => {
    expect(pendingDoneBadge(undefined, badgeCopy)).toBeNull()
    expect(
      pendingDoneBadge({ readyTaskIds: ["KOMA-1"], blockedTasks: [], otherCheckTitles: [] }, badgeCopy),
    ).toBeNull()
  })

  it("formats singular and plural badges when all gated tasks have remaining checks", () => {
    expect(
      pendingDoneBadge(
        {
          readyTaskIds: [],
          blockedTasks: [{ taskId: "KOMA-1", otherCheckTitles: ["Check B"] }],
          otherCheckTitles: ["Check B"],
        },
        badgeCopy,
      ),
    ).toEqual({
      label: "+1 Check",
      tooltip: "Mark Done will be skipped until other checks pass: Check B.",
    })

    expect(
      pendingDoneBadge(
        {
          readyTaskIds: [],
          blockedTasks: [
            { taskId: "KOMA-1", otherCheckTitles: ["Check B"] },
            { taskId: "KOMA-2", otherCheckTitles: ["Check C"] },
          ],
          otherCheckTitles: ["Check B", "Check C"],
        },
        badgeCopy,
      ),
    ).toEqual({
      label: "+2 Checks",
      tooltip:
        "Mark Done will be skipped until each task's other checks pass: KOMA-1 (Check B); KOMA-2 (Check C).",
    })
  })

  it("formats a ready fraction badge when some gated tasks are ready and others are blocked", () => {
    expect(
      pendingDoneBadge(
        {
          readyTaskIds: ["KOMA-1"],
          blockedTasks: [{ taskId: "KOMA-2", otherCheckTitles: ["Check B", "Check C"] }],
          otherCheckTitles: ["Check B", "Check C"],
        },
        badgeCopy,
      ),
    ).toEqual({
      label: "1 of 2 Ready",
      tooltip:
        "Only ready tasks will be marked Done (KOMA-1). Skipped until other checks pass: KOMA-2 (Check B, Check C).",
    })
  })
})

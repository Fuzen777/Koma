import { describe, expect, it } from "vitest"
import type { OutstandingCheck } from "./bindings/OutstandingCheck"
import { sentBackComment, suggestedMove, waitingCountsByProject } from "./checkRunActions"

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

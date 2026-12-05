import { describe, expect, it } from "vitest"
import { askDoneGate, setDoneGateHandler } from "./doneGate"

describe("done gate", () => {
  it("goes ahead without a host and asks the host when one is mounted", async () => {
    setDoneGateHandler(null)
    await expect(askDoneGate({ taskId: "KOMA-1", taskTitle: "T", checks: ["C"] })).resolves.toBe(true)
    setDoneGateHandler(async (request) => request.checks.length === 0)
    await expect(askDoneGate({ taskId: "KOMA-1", taskTitle: "T", checks: ["C"] })).resolves.toBe(false)
    setDoneGateHandler(null)
  })
})

import { describe, expect, it } from "vitest"
import { askDoneGate, setDoneGateHandler } from "./doneGate"

const request = {
  projectUid: "p",
  taskId: "KOMA-1",
  taskTitle: "T",
  checks: [{ id: "c", title: "C", steps: "", expected: "" }],
}

describe("done gate", () => {
  it("goes ahead without a host and asks the host when one is mounted", async () => {
    setDoneGateHandler(null)
    await expect(askDoneGate(request)).resolves.toBe(true)
    setDoneGateHandler(async (request) => request.checks.length === 0)
    await expect(askDoneGate(request)).resolves.toBe(false)
    setDoneGateHandler(null)
  })
})

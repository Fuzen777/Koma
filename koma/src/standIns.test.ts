import { describe, expect, it } from "vitest"
import {
  listProjectsSummary,
  listTasks,
  listTemplates,
  readyTasks,
  syncStatusAll,
} from "./api"

describe("stand-in workspace fixtures", () => {
  it("provides realistic multi-project data with review and divergence indicators", async () => {
    const projects = await listProjectsSummary()
    expect(projects.map((p) => p.name)).toEqual(["Tsundoku", "Kotodama", "Enshrouded Mods"])
    expect(projects.some((p) => p.review_count > 0)).toBe(true)
    expect(projects.some((p) => p.divergence_count > 0)).toBe(true)

    const tasks = await listTasks({})
    expect(tasks.length).toBeGreaterThan(0)
    for (const rec of tasks) {
      expect(rec.task.priority).toBeGreaterThanOrEqual(1)
      expect(rec.task.priority).toBeLessThanOrEqual(10)
    }

    const ready = await readyTasks(null, null)
    expect(ready.length).toBeGreaterThan(0)
    expect(ready.every((t) => t.status_group === "triage" || t.status_group === "pending")).toBe(
      true,
    )

    const templates = await listTemplates(null)
    expect(templates.length).toBeGreaterThanOrEqual(2)

    const syncs = await syncStatusAll()
    expect(syncs.some((s) => s.divergences.length > 0)).toBe(true)
  })
})

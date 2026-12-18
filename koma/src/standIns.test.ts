import { describe, expect, it } from "vitest"
import {
  createTask,
  listProjectsSummary,
  listTasks,
  listTemplates,
  readyTasks,
  syncStatusAll,
  upsertProjectTemplate,
} from "./api"

const apiSources = import.meta.glob<string>("./api.ts", {
  query: "?raw",
  import: "default",
  eager: true,
})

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

  it("forwards subproject in createTask and falls back to the template default", async () => {
    const apiSource = apiSources["./api.ts"] ?? ""
    expect(apiSource).toMatch(/export async function createTask[\s\S]*subproject:\s*input\.subproject/)

    const projects = await listProjectsSummary()
    const koto = projects.find((p) => p.prefix === "KOTO")!
    const beforeAndroidPending =
      koto.subproject_counts?.find((c) => c.subproject === "android")?.pending ?? 0

    const byId = await createTask({
      project_uid: koto.uid,
      title: "Fix Android audio focus",
      status: "pending",
      subproject: "android",
    })
    expect(byId.task.subproject).toBe("android")

    const byName = await createTask({
      project_uid: koto.uid,
      title: "Fix Desktop tray icon",
      status: "pending",
      subproject: "Desktop App",
    })
    expect(byName.task.subproject).toBe("desktop")

    await upsertProjectTemplate(koto.uid, {
      id: "android-default",
      name: "Android Default",
      title_prefix: null,
      default_type: "feature",
      default_status: "pending",
      default_priority: null,
      default_labels: [],
      body: "",
      default_subproject: "android",
    })

    const fromTemplate = await createTask({
      project_uid: koto.uid,
      title: "Follow template subproject",
      template_id: "android-default",
      status: "pending",
    })
    expect(fromTemplate.task.subproject).toBe("android")

    const overrideTemplate = await createTask({
      project_uid: koto.uid,
      title: "Override template subproject",
      template_id: "android-default",
      status: "pending",
      subproject: "desktop",
    })
    expect(overrideTemplate.task.subproject).toBe("desktop")

    const updatedProjects = await listProjectsSummary()
    const updatedKoto = updatedProjects.find((p) => p.uid === koto.uid)!
    const afterAndroidPending =
      updatedKoto.subproject_counts?.find((c) => c.subproject === "android")?.pending ?? 0
    expect(afterAndroidPending).toBe(beforeAndroidPending + 2)
  })
})

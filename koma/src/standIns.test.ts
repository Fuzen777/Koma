import { describe, expect, it } from "vitest"
import {
  createCheck,
  createTask,
  getBundledSkillStatus,
  getTask,
  installBundledSkill,
  listProjectsSummary,
  listTasks,
  listTemplates,
  readyTasks,
  recordCheckRun,
  restoreSkillBackup,
  syncStatusAll,
  updateOutdatedSkills,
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

  it("strips agent-ready atomically when recordCheckRun sends a task back", async () => {
    const projects = await listProjectsSummary()
    const koto = projects.find((p) => p.prefix === "KOTO")!
    const task = await createTask({
      project_uid: koto.uid,
      title: "Review audio check",
      status: "review",
      labels: ["agent-ready", "quick-win"],
    })
    const check = await createCheck(koto.uid, {
      title: "Audio Playback",
      tasks: [task.task.id],
    })

    await recordCheckRun(koto.uid, check.id, {
      result: "failed",
      evidence: "Distorted output",
      author: "Fuzen",
      author_type: "human",
      send_back_tasks: [task.task.id],
    })

    const updated = await getTask(task.task.id, koto.uid)
    expect(updated.task.status).toBe("pending")
    expect(updated.task.labels).toEqual(["quick-win"])
    expect(updated.task.comments.at(-1)?.body).toBe(
      "**Sent Back by Check:** Audio Playback (Failed)\n\nDistorted output",
    )
  })

  it("manages bundled koma-grill skill status, update-only refresh, install, and backup restore", async () => {
    const initial = await getBundledSkillStatus()
    expect(initial.skill_id).toBe("koma-grill")
    expect(initial.targets.map((t) => [t.target, t.state])).toEqual([
      ["agents", "not_installed"],
      ["claude", "outdated"],
      ["cursor", "not_installed"],
    ])

    // Update all refreshes outdated Claude copy with backup, leaving missing targets untouched.
    const refreshed = await updateOutdatedSkills()
    expect(refreshed.targets.find((t) => t.target === "claude")?.state).toBe("up_to_date")
    expect(refreshed.targets.find((t) => t.target === "claude")?.backup_path).toBeDefined()
    expect(refreshed.targets.find((t) => t.target === "agents")?.state).toBe("not_installed")
    expect(refreshed.targets.find((t) => t.target === "cursor")?.state).toBe("not_installed")

    const installedAgents = await installBundledSkill("agents")
    expect(installedAgents.state).toBe("up_to_date")

    const restoredClaude = await restoreSkillBackup("claude")
    expect(restoredClaude.state).toBe("outdated")
    expect(restoredClaude.current_content).toContain("Custom user note")
  })

  it("excludes concerns from project summary and subproject counts while updating last_activity", async () => {
    const before = (await listProjectsSummary()).find((p) => p.prefix === "KOTO")!
    const beforeAndroid = before.subproject_counts?.find((c) => c.subproject === "android")
    expect(beforeAndroid).toBeDefined()

    const created = await createTask({
      project_uid: before.uid,
      title: "Track possible regression",
      type: "concern",
      status: "review",
      subproject: "android",
    })

    const after = (await listProjectsSummary()).find((p) => p.uid === before.uid)!
    const afterAndroid = after.subproject_counts?.find((c) => c.subproject === "android")
    expect(after.open_count).toBe(before.open_count)
    expect(after.triage_count).toBe(before.triage_count)
    expect(after.active_count).toBe(before.active_count)
    expect(after.review_count).toBe(before.review_count)
    expect(afterAndroid).toEqual(beforeAndroid)
    expect(Date.parse(after.last_activity ?? "")).toBeGreaterThanOrEqual(
      Date.parse(created.task.updated_at),
    )
  })
})

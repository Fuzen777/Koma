import { describe, expect, it } from "vitest"
import {
  addComment,
  addTaskFile,
  createCheck,
  createTask,
  deleteSubproject,
  getBundledSkillStatus,
  getTask,
  getTaskDetail,
  initProject,
  installBundledSkill,
  listProjectsSummary,
  listTasks,
  listTemplates,
  previewDeleteSubproject,
  readyTasks,
  recordCheckRun,
  removeTaskFile,
  restoreSkillBackup,
  relinkProjectPath,
  previewSmartRelink,
  applySmartRelink,
  inspectLegacyTasksFolders,
  removeLegacyTasksFolders,
  updateOutdatedSkills,
  updateProjectConfig,
  upsertProjectTemplate,
} from "./api"

const apiSources = import.meta.glob<string>("./api.ts", {
  query: "?raw",
  import: "default",
  eager: true,
})

describe("stand-in workspace fixtures", () => {
  it("provides realistic multi-project data with review and relink workflows", async () => {
    const projects = await listProjectsSummary()
    expect(projects.map((p) => p.name)).toEqual(["Tsundoku", "Kotodama", "Enshrouded Mods"])
    expect(projects.some((p) => p.review_count > 0)).toBe(true)
    expect(projects.some((p) => !p.path_exists)).toBe(true)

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

    const candidates = await previewSmartRelink(null, true)
    expect(candidates.length).toBeGreaterThan(0)
    const missingProj = projects.find((p) => !p.path_exists)!
    const relinked = await relinkProjectPath(missingProj.uid, "D:/Projects/Enshrouded Mods")
    expect(relinked.path_exists).toBe(true)
    const batch = await applySmartRelink([
      { project_uid: missingProj.uid, new_path: "D:/Projects/Enshrouded" },
    ])
    expect(batch.relinked_count).toBe(1)

    const legacyBefore = await inspectLegacyTasksFolders()
    expect(legacyBefore.project_count).toBeGreaterThanOrEqual(0)
    const removed = await removeLegacyTasksFolders()
    expect(removed.removed_count).toBe(legacyBefore.project_count)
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

  it("swaps agent-ready for sent-back atomically when recordCheckRun sends a task back", async () => {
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
    expect(updated.task.labels).toEqual(["quick-win", "sent-back"])
    const lastComment = updated.task.comments.at(-1)
    expect(lastComment?.body).toBe(
      "**Sent Back by Check:** Audio Playback (Failed)\n\nDistorted output",
    )
    expect(lastComment?.check_return).toMatchObject({
      check_id: check.id,
      check_title: "Audio Playback",
      result: "failed",
      evidence: "Distorted output",
    })
  })

  it("manages bundled agent skills status, update-only refresh, single/suite install, and backup restore", async () => {
    const initial = await getBundledSkillStatus()
    expect(initial.skills.map((s) => s.id)).toEqual(["koma-grill", "koma-work", "koma-cycle"])
    expect(initial.targets.map((t) => [t.target, t.installed_count, t.outdated_count])).toEqual([
      ["agents", 0, 0],
      ["claude", 1, 1],
      ["cursor", 0, 0],
    ])

    // Update all refreshes outdated Claude koma-grill copy with backup, leaving missing skills/targets untouched.
    const refreshed = await updateOutdatedSkills()
    const claudeAfter = refreshed.targets.find((t) => t.target === "claude")!
    const claudeGrill = claudeAfter.skills.find((s) => s.skill_id === "koma-grill")!
    expect(claudeGrill.state).toBe("up_to_date")
    expect(claudeGrill.backup_path).toBeDefined()
    expect(claudeAfter.skills.find((s) => s.skill_id === "koma-work")?.state).toBe("not_installed")
    expect(refreshed.targets.find((t) => t.target === "agents")?.installed_count).toBe(0)
    expect(refreshed.targets.find((t) => t.target === "cursor")?.installed_count).toBe(0)

    // Single-skill install leaves sibling skills untouched; suite install installs all 3.
    const singleAgents = await installBundledSkill("agents", "koma-cycle")
    expect(singleAgents.installed_count).toBe(1)
    expect(singleAgents.skills.find((s) => s.skill_id === "koma-cycle")?.state).toBe("up_to_date")
    expect(singleAgents.skills.find((s) => s.skill_id === "koma-work")?.state).toBe("not_installed")

    const suiteAgents = await installBundledSkill("agents")
    expect(suiteAgents.installed_count).toBe(3)
    expect(suiteAgents.up_to_date_count).toBe(3)

    const restoredClaude = await restoreSkillBackup("claude", "koma-grill")
    const restoredGrill = restoredClaude.skills.find((s) => s.skill_id === "koma-grill")!
    expect(restoredGrill.state).toBe("outdated")
    expect(restoredGrill.current_content).toContain("Custom user note")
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
    expect(afterAndroid).toMatchObject({
      subproject: beforeAndroid?.subproject,
      triage: beforeAndroid?.triage,
      pending: beforeAndroid?.pending,
      active: beforeAndroid?.active,
      review: beforeAndroid?.review,
      agent_ready: beforeAndroid?.agent_ready,
      agent_unready: beforeAndroid?.agent_unready,
    })
    expect(Date.parse(afterAndroid?.last_activity ?? "")).toBeGreaterThanOrEqual(
      Date.parse(created.task.updated_at),
    )
    expect(Date.parse(after.last_activity ?? "")).toBeGreaterThanOrEqual(
      Date.parse(created.task.updated_at),
    )
  })

  it("previews and deletes subprojects across clear, move, and delete modes", async () => {
    const project = await initProject("D:/Work/SubDelTest", "SubDelTest", "SDT")
    const updated = await updateProjectConfig(project.uid, {
      ...project.config,
      subprojects: [
        { id: "alpha", name: "Alpha", folder: "apps/alpha" },
        { id: "beta", name: "Beta" },
        { id: "gamma", name: "Gamma" },
      ],
      templates: [
        ...project.config.templates,
        {
          id: "alpha-tpl",
          name: "Alpha Template",
          title_prefix: null,
          default_type: "feature",
          default_status: "pending",
          default_priority: null,
          default_labels: [],
          body: "",
          discard_untouched_body: false,
          enforce_structure: false,
          allow_empty_headers: false,
          default_subproject: "alpha",
        },
      ],
    })
    expect(updated.config.subprojects).toHaveLength(3)

    const openTask = await createTask({
      project_uid: project.uid,
      title: "Open alpha",
      status: "pending",
      subproject: "alpha",
    })
    const parkedTask = await createTask({
      project_uid: project.uid,
      title: "Parked alpha",
      status: "parked",
      subproject: "alpha",
    })
    const doneTask = await createTask({
      project_uid: project.uid,
      title: "Done alpha",
      status: "done",
      subproject: "alpha",
    })

    const preview = await previewDeleteSubproject(project.uid, "alpha")
    expect(preview).toEqual({
      subproject_id: "alpha",
      total_tasks: 3,
      open_tasks: 1,
      parked_tasks: 1,
      done_tasks: 1,
      non_done_files_count: 0,
      done_files_count: 0,
    })

    const deleted = await deleteSubproject(project.uid, {
      subproject_id: "alpha",
      tasks: { kind: "delete", include_done: false, delete_files: false },
    })
    expect(deleted.tasks_deleted).toBe(2)
    expect(deleted.tasks_reassigned).toBe(1)
    expect(deleted.templates_updated).toBe(1)
    expect(
      deleted.project.config.templates.find((t) => t.id === "alpha-tpl")?.default_subproject,
    ).toBeUndefined()

    const remaining = await listTasks({ project_uid: project.uid, include_archived: true })
    expect(remaining.some((t) => t.task.id === openTask.task.id)).toBe(false)
    expect(remaining.some((t) => t.task.id === parkedTask.task.id)).toBe(false)
    expect(remaining.find((t) => t.task.id === doneTask.task.id)?.task.subproject).toBeUndefined()

    await createTask({
      project_uid: project.uid,
      title: "Gamma task",
      status: "pending",
      subproject: "gamma",
    })
    const moved = await deleteSubproject(project.uid, {
      subproject_id: "gamma",
      tasks: { kind: "move", target: "beta" },
    })
    expect(moved.tasks_reassigned).toBe(1)
    const cleared = await deleteSubproject(project.uid, {
      subproject_id: "beta",
      tasks: { kind: "clear" },
    })
    expect(cleared.tasks_reassigned).toBe(1)
    expect(cleared.project.config.subprojects).toEqual([])
  })

  it("links files to comments, preserves comment_id, and detaches selectively", async () => {
    const project = await initProject("D:/Work/CommentFileTest", "CommentFileTest", "CFT")
    const task = await createTask({
      project_uid: project.uid,
      title: "Comment attachments",
      status: "pending",
    })

    const withComment = await addComment(task.task.id, project.uid, {
      author: "Fuzen",
      author_type: "human",
      body: "Attached spec and screenshot.",
      files: [{ path: "docs/spec.md", title: "Spec" }, { new_file: "notes.md" }],
    })
    const commentId = withComment.task.comments[0].id
    expect(withComment.task.files).toHaveLength(2)

    await addTaskFile(task.task.id, project.uid, { path: "docs/spec.md" })
    const detail = await getTaskDetail(task.task.id, project.uid)
    expect(detail.files).toHaveLength(3)
    expect(detail.files?.filter((file) => file.comment_id === commentId)).toHaveLength(2)

    const afterDetach = await removeTaskFile(task.task.id, project.uid, "docs/spec.md", commentId)
    expect(afterDetach.task.files).toHaveLength(2)
    expect(
      afterDetach.task.files?.some((file) => file.path === "docs/spec.md" && !file.comment_id),
    ).toBe(true)
  })
})

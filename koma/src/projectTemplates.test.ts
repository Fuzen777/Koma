import { beforeEach, describe, expect, it } from "vitest"
import {
  addTemplateTasks,
  createTask,
  createTemplateProject,
  initProject,
  listProjectsSummary,
  listTasks,
  listTemplateProjects,
} from "./api"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import {
  forgetProjectTemplate,
  recordNavigation,
  createInitialNavigationState,
  selectProjectRoute,
  selectProjectTemplateRoute,
} from "./navigation"
import { initialTicks, savedTaskGroups, templateTaskGroups } from "./projectTemplates"
import { strings } from "./strings"
import { parseLastTemplate } from "./templatesViewState"

const newTask = (project_uid: string, title: string, extra: Record<string, unknown> = {}) =>
  createTask({
    project_uid,
    title,
    description: "",
    type: null,
    status: null,
    priority: null,
    labels: null,
    template_id: null,
    parent: null,
    blocked_by: null,
    ...extra,
  })

const tasksOf = (project_uid: string) => listTasks({ project_uid, include_archived: true })

describe("project templates", () => {
  let template: ProjectSummary
  let project: ProjectSummary

  beforeEach(async () => {
    template = await createTemplateProject("App")
    project = await initProject("D:\\Apps\\Minato", "Minato", "MINA")
  })

  it("stay out of the lists of projects and tasks", async () => {
    await newTask(template.uid, "Hidden")
    expect((await listProjectsSummary()).map((item) => item.uid)).not.toContain(template.uid)
    expect((await listTemplateProjects()).map((item) => item.uid)).toContain(template.uid)
    const everywhere = await listTasks({ include_archived: true })
    expect(everywhere.some((row) => row.project_uid === template.uid)).toBe(false)
  })

  it("offer tasks, with those already added unticked and what the project lacks", async () => {
    const first = await newTask(template.uid, "First")
    const odd = await newTask(template.uid, "Odd", { labels: ["only-here"] })
    await addTemplateTasks(template.uid, project.uid, [first.task.id])
    const groups = templateTaskGroups(
      template,
      await tasksOf(template.uid),
      project,
      await tasksOf(project.uid),
      [],
    )
    const choices = groups.flatMap((group) => group.choices)
    expect(choices.map((choice) => choice.present)).toEqual([
      strings.projectTemplates.alreadyAdded,
      null,
    ])
    expect(choices[1].missing).toEqual([strings.projectTemplates.noLabel("only-here")])
    expect(initialTicks(groups)).toEqual([odd.internal_uid])
  })

  it("never offer a synced task the project already has", async () => {
    const [record] = [await newTask(template.uid, "Audit")]
    const synced = { ...record, task: { ...record.task, synced: "audit" } }
    const own = { ...synced, internal_uid: "own", project_uid: project.uid }
    const offered = (ids: string[]) =>
      templateTaskGroups(template, [synced], project, [own], ids)[0].choices[0]
    expect(offered(["audit"])).toMatchObject({ disabled: true })
    // Its synced template is gone: both are normal tasks.
    expect(offered([])).toMatchObject({ disabled: false, present: null })
  })

  it("start with open tasks ticked when made from a project", async () => {
    const open = await newTask(project.uid, "Open")
    await newTask(project.uid, "Parked", { status: "parked" })
    const groups = savedTaskGroups(await tasksOf(project.uid))
    expect(groups.map((group) => group.choices.length)).toEqual([1, 1])
    expect(initialTicks(groups)).toEqual([open.internal_uid])
  })

  it("give a new project their tasks, linked to each other", async () => {
    const first = await newTask(template.uid, "First")
    await newTask(template.uid, "Second", { blocked_by: [first.task.id] })
    const made = await initProject("D:\\Apps\\Kaze", "Kaze", "KAZE", template.uid)
    expect(made.config.is_template).toBeFalsy()
    const copies = await tasksOf(made.uid)
    expect(copies.map((row) => row.task.id)).toEqual(["KAZE-001", "KAZE-002"])
    expect(copies[1].task.blocked_by).toEqual(["KAZE-001"])
  })
})

describe("pages of a deleted template", () => {
  it("are left, in Back too", () => {
    let state = createInitialNavigationState()
    for (const go of [selectProjectRoute, selectProjectTemplateRoute]) {
      state = recordNavigation(state, go(state, "gone"))
    }
    const next = forgetProjectTemplate(state, "gone")
    expect(next.route).toEqual({ kind: "templates" })
    expect(next.history?.back).toEqual([{ kind: "command-center" }])
  })
})

describe("the template last open", () => {
  it("is read back, and dropped when it makes no sense", () => {
    const last = { section: "tasks", id: "bug", projectUid: "p1" }
    expect(parseLastTemplate(JSON.stringify(last))).toEqual(last)
    expect(parseLastTemplate('{"section":"gone","id":"x"}')).toBeNull()
    expect(parseLastTemplate("{broken")).toBeNull()
    expect(parseLastTemplate(null)).toBeNull()
  })
})

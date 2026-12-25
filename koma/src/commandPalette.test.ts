import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { buildPaletteItems } from "./commandPalette"

const PROJECT: ProjectSummary = {
  uid: "proj-tsun",
  path: "C:\\Tsundoku",
  name: "Tsundoku",
  prefix: "TSUN",
  next_id: 2,
  is_pinned: false,
  is_archived: false,
  subproject_counts: [],
  last_activity: null,
  open_last_activity: null,
  triage_last_activity: null,
  pending_last_activity: null,
  active_last_activity: null,
  review_last_activity: null,
  inheritance: "legacy",
  last_branch: "main",
  open_count: 1,
  review_count: 0,
  triage_count: 1,
  pending_count: 0,
  active_count: 0,
  agent_ready_count: 0,
  agent_unready_count: 0,
  divergence_count: 0,
  config: {
    schema_version: 1,
    name: "Tsundoku",
    prefix: "TSUN",
    next_id: 2,
    default_template: null,
    types: [],
    statuses: [],
    labels: [],
    templates: [],
  },
}

const MOVED_TASK: TaskRecord = {
  internal_uid: "uid-1",
  project_uid: "proj-tsun",
  project_name: "Tsundoku",
  project_prefix: "TSUN",
  status_group: "triage",
  sync_state: "synced",
  task: {
    schema_version: 1,
    id: "TSUN-001",
    aliases: ["KOTO-014"],
    title: "Fix chapter extraction",
    description: "Details mentioning ytdlp",
    type: "bug",
    status: "triage",
    priority: 8,
    labels: [],
    order: 1000,
    parent: null,
    blocked_by: [],
    comments: [],
    created_at: "2026-11-27T10:00:00Z",
    updated_at: "2026-11-27T10:00:00Z",
    closed_at: null,
  },
}

describe("buildPaletteItems", () => {
  const commandLabels = {
    newTask: "New Task",
    commandCenter: "Go to Command Center",
    changelog: "Open Changelog",
    templates: "Go to Templates",
    settings: "Go to Settings",
    rescan: "Rescan Watched Projects",
  }

  it("matches tasks by historical alias, deduplicates FTS hits, and surfaces commands/projects", () => {
    const aliasItems = buildPaletteItems({
      query: "KOTO-014",
      projects: [PROJECT],
      allTasks: [MOVED_TASK],
      ftsTasks: [MOVED_TASK],
      newTaskShortcutLabel: "Ctrl+Shift+N",
      commandLabels,
    })

    const tasksOnly = aliasItems.filter((item) => item.kind === "task")
    expect(tasksOnly).toHaveLength(1)
    expect(tasksOnly[0]).toMatchObject({
      kind: "task",
      matchedAlias: "KOTO-014",
    })

    const newTaskItems = buildPaletteItems({
      query: "New",
      projects: [PROJECT],
      allTasks: [MOVED_TASK],
      ftsTasks: [],
      newTaskShortcutLabel: "Ctrl+Shift+N",
      commandLabels,
    })
    expect(newTaskItems[0]).toMatchObject({
      kind: "command",
      action: "new-task",
      hint: "Ctrl+Shift+N",
    })
  })
})

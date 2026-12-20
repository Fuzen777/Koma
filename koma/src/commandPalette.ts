import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"

export type PaletteItem =
  | {
      kind: "command"
      id: string
      label: string
      hint?: string
      action: "new-task" | "command-center" | "changelog" | "templates" | "settings" | "rescan"
    }
  | {
      kind: "project"
      id: string
      project: ProjectSummary
    }
  | {
      kind: "task"
      id: string
      record: TaskRecord
      matchedAlias: string | null
    }

const DEFAULT_TASK_RESULT_LIMIT = 15

function findMatchedAlias(record: TaskRecord, query: string): string | null {
  const q = query.trim().toLowerCase()
  if (!q) {
    return null
  }
  if (record.task.id.toLowerCase().includes(q)) {
    return null
  }
  return record.task.aliases.find((alias) => alias.toLowerCase().includes(q)) ?? null
}

/**
 * Merges command shortcuts, matching projects, and FTS5 + alias task matches into an ordered palette list.
 */
export function buildPaletteItems(params: {
  query: string
  projects: ReadonlyArray<ProjectSummary>
  allTasks: ReadonlyArray<TaskRecord>
  ftsTasks: ReadonlyArray<TaskRecord>
  newTaskShortcutLabel: string
  commandLabels: {
    newTask: string
    commandCenter: string
    changelog: string
    templates: string
    settings: string
    rescan: string
  }
}): PaletteItem[] {
  const { query, projects, allTasks, ftsTasks, newTaskShortcutLabel, commandLabels } = params
  const q = query.trim().toLowerCase()
  const items: PaletteItem[] = []

  const commands: Array<Extract<PaletteItem, { kind: "command" }>> = [
    {
      kind: "command",
      id: "cmd-new-task",
      label: commandLabels.newTask,
      hint: newTaskShortcutLabel,
      action: "new-task",
    },
    {
      kind: "command",
      id: "cmd-command-center",
      label: commandLabels.commandCenter,
      action: "command-center",
    },
    {
      kind: "command",
      id: "cmd-changelog",
      label: commandLabels.changelog,
      action: "changelog",
    },
    {
      kind: "command",
      id: "cmd-templates",
      label: commandLabels.templates,
      action: "templates",
    },
    {
      kind: "command",
      id: "cmd-settings",
      label: commandLabels.settings,
      action: "settings",
    },
    {
      kind: "command",
      id: "cmd-rescan",
      label: commandLabels.rescan,
      action: "rescan",
    },
  ]

  for (const cmd of commands) {
    if (!q || cmd.label.toLowerCase().includes(q)) {
      items.push(cmd)
    }
  }

  for (const project of projects) {
    if (
      !q ||
      project.name.toLowerCase().includes(q) ||
      project.prefix.toLowerCase().includes(q)
    ) {
      items.push({
        kind: "project",
        id: `proj-${project.uid}`,
        project,
      })
    }
  }

  const seenUids = new Set<string>()
  const taskCandidates: TaskRecord[] = []

  if (!q) {
    const sorted = [...allTasks]
      .filter((t) => t.status_group !== "done")
      .sort((a, b) => b.task.priority - a.task.priority || a.task.id.localeCompare(b.task.id))
    for (const rec of sorted.slice(0, 8)) {
      seenUids.add(rec.internal_uid)
      taskCandidates.push(rec)
    }
  } else {
    // Include instant ID/alias/title matches plus FTS5 full-text matches without duplicates.
    for (const rec of allTasks) {
      const idHit = rec.task.id.toLowerCase().includes(q)
      const aliasHit = rec.task.aliases.some((alias) => alias.toLowerCase().includes(q))
      const titleHit = rec.task.title.toLowerCase().includes(q)
      if (idHit || aliasHit || titleHit) {
        if (!seenUids.has(rec.internal_uid)) {
          seenUids.add(rec.internal_uid)
          taskCandidates.push(rec)
        }
      }
    }
    for (const rec of ftsTasks) {
      if (!seenUids.has(rec.internal_uid)) {
        seenUids.add(rec.internal_uid)
        taskCandidates.push(rec)
      }
    }
  }

  for (const rec of taskCandidates.slice(0, DEFAULT_TASK_RESULT_LIMIT)) {
    items.push({
      kind: "task",
      id: `task-${rec.internal_uid}`,
      record: rec,
      matchedAlias: findMatchedAlias(rec, q),
    })
  }

  return items
}

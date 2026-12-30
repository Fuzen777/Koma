import { useEffect, useMemo, useState } from "react"
import { FolderGit2, Layers, Plus, RefreshCw, ScrollText, Settings, FileText } from "lucide-react"
import { CommandPalette as SharedCommandPalette, type CommandPaletteItem } from "@fuzen/ui/react"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { buildPaletteItems, type PaletteItem } from "../commandPalette"
import { useFloatingPresence } from "../floatingPresence"
import { useTasks } from "../queries"
import { strings } from "../strings"
import { formatStatusLabel } from "../taskUtils"
import { PriorityBadge } from "./PriorityBadge"
import { StatusPill } from "./StatusPill"
import { TaskId } from "./TaskReference"

interface CommandPaletteProps {
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  /** The app's own binding, such as `ctrl+n`. */
  newTaskShortcut: string
  onClose: () => void
  onNewTask: () => void
  onSelectCommandCenter: () => void
  onSelectChangelog: () => void
  onSelectTemplates: () => void
  onSelectSettings: () => void
  onRescanProjects: () => void
  onSelectProject: (projectUid: string) => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
  onCopyTaskId: (taskId: string) => void
}

function CommandIcon({
  action,
}: {
  action: Extract<PaletteItem, { kind: "command" }>["action"]
}) {
  switch (action) {
    case "new-task":
      return <Plus className="size-3.5 text-accent" aria-hidden="true" />
    case "command-center":
      return <Layers className="size-3.5" aria-hidden="true" />
    case "changelog":
      return <ScrollText className="size-3.5" aria-hidden="true" />
    case "templates":
      return <FileText className="size-3.5" aria-hidden="true" />
    case "settings":
      return <Settings className="size-3.5" aria-hidden="true" />
    case "rescan":
      return <RefreshCw className="size-3.5" aria-hidden="true" />
  }
}

/** Koma's actions, projects and tasks in Fuzen-Kit's palette. Koma searches by itself, tasks included. */
export function CommandPalette({
  projects,
  allTasks,
  newTaskShortcut,
  onClose,
  onNewTask,
  onSelectCommandCenter,
  onSelectChangelog,
  onSelectTemplates,
  onSelectSettings,
  onRescanProjects,
  onSelectProject,
  onOpenTask,
  onCopyTaskId,
}: CommandPaletteProps) {
  const isOpen = useFloatingPresence()
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
    }, 120)
    return () => window.clearTimeout(timer)
  }, [query])

  const { data: ftsTasks = [] } = useTasks(
    {
      search: debouncedQuery || null,
      include_archived: true,
      limit: 15,
    },
    debouncedQuery.length > 0,
  )

  const items = useMemo(
    () =>
      buildPaletteItems({
        query,
        projects,
        allTasks,
        ftsTasks,
        newTaskShortcut,
        commandLabels: {
          newTask: strings.commandPalette.actionNewTask,
          commandCenter: strings.commandPalette.actionCommandCenter,
          changelog: strings.commandPalette.actionChangelog,
          templates: strings.commandPalette.actionTemplates,
          settings: strings.commandPalette.actionSettings,
          rescan: strings.commandPalette.actionRescan,
        },
      }),
    [query, projects, allTasks, ftsTasks, newTaskShortcut],
  )

  const projectConfigMap = useMemo(
    () => new Map(projects.map((p) => [p.uid, p.config])),
    [projects],
  )

  const runCommand: Record<Extract<PaletteItem, { kind: "command" }>["action"], () => void> = {
    "new-task": onNewTask,
    "command-center": onSelectCommandCenter,
    changelog: onSelectChangelog,
    templates: onSelectTemplates,
    settings: onSelectSettings,
    rescan: onRescanProjects,
  }

  const toSharedItem = (item: PaletteItem): CommandPaletteItem => {
    if (item.kind === "command") {
      return {
        id: item.id,
        label: item.label,
        group: strings.commandPalette.actionsHeading,
        icon: <CommandIcon action={item.action} />,
        shortcut: item.shortcut,
        runLabel: strings.commandPalette.run,
        onRun: runCommand[item.action],
      }
    }
    if (item.kind === "project") {
      return {
        id: item.id,
        label: item.project.name,
        group: strings.commandPalette.projectsHeading,
        icon: <FolderGit2 className="size-3.5" aria-hidden="true" />,
        content: (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{item.project.name}</span>
            <span data-tone="neutral" className="fui-badge shrink-0 font-mono!">
              {item.project.prefix}
            </span>
          </span>
        ),
        meta: `${item.project.open_count} ${strings.statuses.open.toLowerCase()}`,
        runLabel: strings.commandPalette.open,
        onRun: () => onSelectProject(item.project.uid),
      }
    }
    const { task, project_uid: projectUid, project_name: projectName, status_group: statusGroup } = item.record
    const projectConfig = projectConfigMap.get(projectUid)
    return {
      id: item.id,
      label: task.title,
      group: strings.commandPalette.tasksHeading,
      content: (
        <span className="flex min-w-0 items-center gap-2">
          <TaskId
            id={task.id}
            projectUid={projectUid}
            tintPrefix
            className="shrink-0 font-mono text-xs font-medium text-accent"
          />
          <span className="truncate">{task.title}</span>
          {item.matchedAlias ? (
            <span data-tone="neutral" className="fui-badge shrink-0 font-mono!">
              {strings.commandPalette.aliasPrefix} {item.matchedAlias}
            </span>
          ) : null}
        </span>
      ),
      meta: (
        <>
          <span>{projectName}</span>
          <StatusPill
            label={formatStatusLabel(projectConfig, task.status)}
            group={statusGroup}
            statusId={task.status}
            projectConfig={projectConfig}
          />
          <PriorityBadge priority={task.priority} />
        </>
      ),
      runLabel: strings.commandPalette.open,
      onRun: () => onOpenTask(task.id, projectUid),
      actions: [
        {
          id: "copy-id",
          label: strings.commandPalette.copyId,
          shortcut: "ctrl+c",
          onRun: () => onCopyTaskId(task.id),
        },
      ],
    }
  }

  return (
    <SharedCommandPalette
      open={isOpen}
      onClose={onClose}
      label={strings.commandPalette.dialogLabel}
      placeholder={strings.commandPalette.placeholder}
      emptyText={strings.commandPalette.emptyState}
      clearLabel={strings.commandPalette.clearSearch}
      query={query}
      onQueryChange={setQuery}
      items={items.map(toSharedItem)}
    />
  )
}

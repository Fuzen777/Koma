import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { motion } from "motion/react"
import { FolderGit2, Layers, Plus, RefreshCw, ScrollText, Search, Settings, FileText, X } from "lucide-react"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { buildPaletteItems, type PaletteItem } from "../commandPalette"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useTasks } from "../queries"
import { strings } from "../strings"
import { formatStatusLabel } from "../taskUtils"
import { PriorityBadge } from "./PriorityBadge"
import { StatusPill } from "./StatusPill"
import { TaskId, TaskReference } from "./TaskReference"

interface CommandPaletteProps {
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  newTaskShortcutLabel: string
  onClose: () => void
  onNewTask: () => void
  onSelectCommandCenter: () => void
  onSelectChangelog: () => void
  onSelectTemplates: () => void
  onSelectSettings: () => void
  onRescanProjects: () => void
  onSelectProject: (projectUid: string) => void
  onOpenTask: (idOrAlias: string, projectUid: string | null) => void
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
      return <Layers className="size-3.5 text-fg-muted" aria-hidden="true" />
    case "changelog":
      return <ScrollText className="size-3.5 text-fg-muted" aria-hidden="true" />
    case "templates":
      return <FileText className="size-3.5 text-fg-muted" aria-hidden="true" />
    case "settings":
      return <Settings className="size-3.5 text-fg-muted" aria-hidden="true" />
    case "rescan":
      return <RefreshCw className="size-3.5 text-fg-muted" aria-hidden="true" />
  }
}

export function CommandPalette({
  projects,
  allTasks,
  newTaskShortcutLabel,
  onClose,
  onNewTask,
  onSelectCommandCenter,
  onSelectChangelog,
  onSelectTemplates,
  onSelectSettings,
  onRescanProjects,
  onSelectProject,
  onOpenTask,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
    }, 120)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown as unknown as EventListener)
    return () => window.removeEventListener("keydown", onKeyDown as unknown as EventListener)
  }, [onClose])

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
        newTaskShortcutLabel,
        commandLabels: {
          newTask: strings.commandPalette.actionNewTask,
          commandCenter: strings.commandPalette.actionCommandCenter,
          changelog: strings.commandPalette.actionChangelog,
          templates: strings.commandPalette.actionTemplates,
          settings: strings.commandPalette.actionSettings,
          rescan: strings.commandPalette.actionRescan,
        },
      }),
    [query, projects, allTasks, ftsTasks, newTaskShortcutLabel],
  )

  const projectConfigMap = useMemo(
    () => new Map(projects.map((p) => [p.uid, p.config])),
    [projects],
  )

  const clampedIndex =
    items.length > 0 ? Math.min(highlightedIndex, items.length - 1) : 0

  const executeItem = (item: PaletteItem) => {
    onClose()
    if (item.kind === "command") {
      switch (item.action) {
        case "new-task":
          onNewTask()
          break
        case "command-center":
          onSelectCommandCenter()
          break
        case "changelog":
          onSelectChangelog()
          break
        case "templates":
          onSelectTemplates()
          break
        case "settings":
          onSelectSettings()
          break
        case "rescan":
          onRescanProjects()
          break
      }
      return
    }
    if (item.kind === "project") {
      onSelectProject(item.project.uid)
      return
    }
    onOpenTask(item.record.task.id, item.record.project_uid)
  }

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      onClose()
      return
    }
    if (items.length === 0) {
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setHighlightedIndex((clampedIndex + 1) % items.length)
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setHighlightedIndex((clampedIndex - 1 + items.length) % items.length)
    } else if (event.key === "Enter") {
      event.preventDefault()
      executeItem(items[clampedIndex])
    }
  }

  const sectionTitleFor = (kind: PaletteItem["kind"]): string => {
    switch (kind) {
      case "command":
        return strings.commandPalette.actionsHeading
      case "project":
        return strings.commandPalette.projectsHeading
      case "task":
        return strings.commandPalette.tasksHeading
    }
  }

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label={strings.commandPalette.dialogLabel}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop px-4 pt-[12vh]"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setHighlightedIndex(0)
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={strings.commandPalette.placeholder}
            className="min-w-0 flex-1 border-none bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              aria-label={strings.actions.clearFilters}
              onClick={() => {
                setQuery("")
                setHighlightedIndex(0)
                inputRef.current?.focus()
              }}
              className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-input hover:text-fg"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="koma-scroll min-h-0 flex-1 overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-fg-muted">
              {strings.commandPalette.emptyState}
            </p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {items.map((item, idx) => {
                const prevKind = idx > 0 ? items[idx - 1].kind : null
                const showHeader = item.kind !== prevKind
                const selected = idx === clampedIndex

                return (
                  <div key={item.id}>
                    {showHeader ? (
                      <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
                        {sectionTitleFor(item.kind)}
                      </div>
                    ) : null}

                    <TaskReference
                      as="button"
                      type="button"
                      taskId={item.kind === "task" ? item.record.task.id : null}
                      projectUid={item.kind === "task" ? item.record.project_uid : null}
                      record={item.kind === "task" ? item.record : undefined}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => executeItem(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        selected
                          ? "bg-active text-fg"
                          : "text-fg-secondary hover:bg-input hover:text-fg"
                      }`}
                    >
                      {item.kind === "command" ? (
                        <>
                          <span className="flex items-center gap-2">
                            <CommandIcon action={item.action} />
                            <span className="font-medium text-fg">{item.label}</span>
                          </span>
                          {item.hint ? (
                            <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                              {item.hint}
                            </kbd>
                          ) : null}
                        </>
                      ) : item.kind === "project" ? (
                        <>
                          <span className="flex min-w-0 items-center gap-2">
                            <FolderGit2 className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                            <span className="truncate font-medium text-fg">{item.project.name}</span>
                            <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                              {item.project.prefix}
                            </span>
                          </span>
                          <span className="tabular-nums text-[11px] text-fg-muted">
                            {item.project.open_count} {strings.statuses.open.toLowerCase()}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="flex min-w-0 items-center gap-2">
                            <TaskId
                              id={item.record.task.id}
                              projectUid={item.record.project_uid}
                              tintPrefix
                              className="shrink-0 font-mono text-[11px] font-medium text-accent"
                            />
                            <span className="truncate font-medium text-fg">
                              {item.record.task.title}
                            </span>
                            {item.matchedAlias ? (
                              <span className="shrink-0 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                                {strings.commandPalette.aliasPrefix} {item.matchedAlias}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-fg-muted">
                              {item.record.project_name}
                            </span>
                            <StatusPill
                              label={formatStatusLabel(
                                projectConfigMap.get(item.record.project_uid),
                                item.record.task.status,
                              )}
                              group={item.record.status_group}
                              statusId={item.record.task.status}
                              projectConfig={projectConfigMap.get(item.record.project_uid)}
                            />
                            <PriorityBadge priority={item.record.task.priority} />
                          </span>
                        </>
                      )}
                    </TaskReference>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-line px-4 py-2 text-[11px] text-fg-muted">
          <span>{strings.commandPalette.footerHint}</span>
        </footer>
      </motion.div>
    </motion.div>
  )
}

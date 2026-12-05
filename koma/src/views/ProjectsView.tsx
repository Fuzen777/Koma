import { useMemo, useState } from "react"
import {
  FolderOpen,
  FolderPlus,
  GripVertical,
  Kanban,
  Plus,
  RefreshCw,
  Settings2,
} from "lucide-react"
import { formatApiError, pickDirectory } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { SortableList } from "../components/SortableList"
import { getLastActivityByProject, getProjectGroupCounts } from "../projectStats"
import {
  useAddWatchedRoot,
  useInitProject,
  usePinProject,
  useSaveSettings,
  useScanWatchedRoots,
  useSettings,
} from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"

interface ProjectsViewProps {
  projects: ProjectSummary[]
  tasks: ReadonlyArray<TaskRecord>
  onOpenBoard: (projectUid: string) => void
  onNewTask: (projectUid: string) => void
  onConfigure: (projectUid: string) => void
  onReorderProjects: (activeUid: string, overUid: string) => void
}

const GROUP_KEYS = ["triage", "pending", "active", "review"] as const

const iconButtonClass =
  "flex size-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"

const secondaryButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

function ProjectTile({
  project,
  lastActivity,
  onOpenBoard,
  onNewTask,
  onConfigure,
}: {
  project: ProjectSummary
  lastActivity: string | undefined
  onOpenBoard: () => void
  onNewTask: () => void
  onConfigure: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(project.uid)
  const counts = getProjectGroupCounts(project)

  return (
    <div
      {...rowProps}
      className={`group relative flex flex-col gap-3 rounded-xl border border-line bg-card p-4 transition-colors hover:border-line-strong ${
        isDragging ? "shadow-lg" : ""
      }`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          {...handleProps}
          aria-label={`${strings.projectsPage.dragHandle}: ${project.name}`}
          title={strings.projectsPage.dragHandle}
          className="-ml-1.5 flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onOpenBoard}
          title={project.path}
          className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
        >
          <span className="flex max-w-full items-center gap-2">
            <span className="truncate text-sm font-semibold text-fg">{project.name}</span>
            <span className="shrink-0 rounded bg-input px-1.5 py-0.5 font-mono text-[10px] text-fg-secondary">
              {project.prefix}
            </span>
          </span>
          <span className="max-w-full truncate font-mono text-[11px] text-fg-muted">
            {project.path}
          </span>
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {GROUP_KEYS.map((key) => (
          <div
            key={key}
            className="flex flex-col items-start rounded-lg border border-line bg-surface px-2 py-1.5"
          >
            <span className="tabular-nums text-sm font-semibold text-fg">{counts[key]}</span>
            <span className="text-[11px] text-fg-muted">
              {strings.projectsPage.groupCounts[key]}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="tabular-nums text-xs text-fg-muted">
          {lastActivity
            ? `${strings.projectsPage.lastActivity} ${formatShortDate(lastActivity)}`
            : strings.projectsPage.noActivity}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenBoard}
            aria-label={strings.projectsPage.openBoard}
            title={strings.projectsPage.openBoard}
            className={iconButtonClass}
          >
            <Kanban className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onNewTask}
            aria-label={strings.projectsPage.newTask}
            title={strings.projectsPage.newTask}
            className={iconButtonClass}
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onConfigure}
            aria-label={strings.projectsPage.configure}
            title={strings.projectsPage.configure}
            className={iconButtonClass}
          >
            <Settings2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}

/** Grid of tracked projects plus everything about adding and finding them. */
export function ProjectsView({
  projects,
  tasks,
  onOpenBoard,
  onNewTask,
  onConfigure,
  onReorderProjects,
}: ProjectsViewProps) {
  const { data: settings } = useSettings()
  const addWatchedRoot = useAddWatchedRoot()
  const pinProject = usePinProject()
  const initProject = useInitProject()
  const saveSettings = useSaveSettings()
  const scanRoots = useScanWatchedRoots()
  const { pushToast } = useToast()

  const [initOpen, setInitOpen] = useState(false)
  const [initPath, setInitPath] = useState("")
  const [initName, setInitName] = useState("")
  const [initPrefix, setInitPrefix] = useState("")

  const lastActivity = useMemo(() => getLastActivityByProject(tasks), [tasks])

  const reportError = (title: string, error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const handleAddWatchedFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addWatchedFolder)
      if (!selected) {
        return
      }
      await addWatchedRoot.mutateAsync(selected)
      pushToast({
        tone: "success",
        title: strings.notices.projectsRefreshedTitle,
        message: strings.notices.projectsRefreshedBody,
      })
    } catch (error) {
      reportError(strings.projectsPage.title, error)
    }
  }

  const handleRemoveWatchedRoot = async (rootToRemove: string) => {
    if (!settings) {
      return
    }
    try {
      await saveSettings.mutateAsync({
        ...settings,
        watched_roots: settings.watched_roots.filter((r) => r !== rootToRemove),
      })
    } catch (error) {
      reportError(strings.projectsPage.title, error)
    }
  }

  const handlePinFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addProjectFolder)
      if (!selected) {
        return
      }
      const proj = await pinProject.mutateAsync(selected)
      pushToast({
        tone: "success",
        title: strings.settings.pinSuccessTitle,
        message: `${proj.name} (${proj.prefix})`,
      })
    } catch (error) {
      reportError(strings.settings.pinFailedTitle, error)
    }
  }

  const handleChooseInitFolder = async () => {
    const selected = await pickDirectory(strings.settings.chooseFolder)
    if (!selected) {
      return
    }
    setInitPath(selected)
    if (!initName.trim()) {
      const base = selected.split(/[\\/]/).filter(Boolean).pop() ?? ""
      setInitName(base)
      if (!initPrefix.trim() && base) {
        setInitPrefix(base.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase())
      }
    }
  }

  const handleInitSubmit = async () => {
    if (!initPath.trim() || !initName.trim() || !initPrefix.trim()) {
      return
    }
    try {
      const created = await initProject.mutateAsync({
        rootPath: initPath.trim(),
        name: initName.trim(),
        prefix: initPrefix.trim(),
      })
      setInitOpen(false)
      setInitPath("")
      setInitName("")
      setInitPrefix("")
      pushToast({
        tone: "success",
        title: strings.settings.initSuccessTitle,
        message: `${created.name} (${created.prefix})`,
      })
    } catch (error) {
      reportError(strings.settings.initFailedTitle, error)
    }
  }

  const watchedRoots = settings?.watched_roots ?? []

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg">{strings.projectsPage.title}</h1>
          <p className="mt-1 text-sm text-fg-secondary">{strings.projectsPage.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scanRoots.isPending}
            onClick={() => void scanRoots.mutateAsync()}
            className={secondaryButtonClass}
          >
            <RefreshCw
              className={`size-3.5 ${scanRoots.isPending ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{strings.settings.rescanAll}</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePinFolder()}
            className={secondaryButtonClass}
          >
            <FolderPlus className="size-3.5" aria-hidden="true" />
            <span>{strings.settings.addProjectFolder}</span>
          </button>
          <button
            type="button"
            aria-expanded={initOpen}
            onClick={() => setInitOpen((prev) => !prev)}
            className={secondaryButtonClass}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{strings.settings.initializeNewProject}</span>
          </button>
        </div>
      </div>

      {initOpen ? (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-52 flex-1 flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.folderPathLabel}
              </span>
              <input
                type="text"
                value={initPath}
                onChange={(event) => setInitPath(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleChooseInitFolder()}
              className={secondaryButtonClass}
            >
              {strings.settings.chooseFolder}
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectNameLabel}
              </span>
              <input
                type="text"
                value={initName}
                onChange={(event) => setInitName(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.settings.initProjectPrefixLabel}
              </span>
              <input
                type="text"
                value={initPrefix}
                onChange={(event) => setInitPrefix(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setInitOpen(false)}
              className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary hover:bg-input hover:text-fg"
            >
              {strings.actions.cancel}
            </button>
            <button
              type="button"
              disabled={
                !initPath.trim() || !initName.trim() || !initPrefix.trim() || initProject.isPending
              }
              onClick={() => void handleInitSubmit()}
              className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent hover:bg-accent-fill-hover disabled:opacity-40"
            >
              {strings.settings.initSubmit}
            </button>
          </div>
        </section>
      ) : null}

      {projects.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <FolderOpen className="size-6 text-fg-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-fg">{strings.projectsPage.emptyTitle}</h2>
          <p className="text-xs text-fg-secondary">{strings.projectsPage.emptyBody}</p>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          <SortableList
            itemIds={projects.map((proj) => proj.uid)}
            withKeyboard
            layout="grid"
            onReorder={onReorderProjects}
          >
            {projects.map((proj) => (
              <ProjectTile
                key={proj.uid}
                project={proj}
                lastActivity={lastActivity.get(proj.uid)}
                onOpenBoard={() => onOpenBoard(proj.uid)}
                onNewTask={() => onNewTask(proj.uid)}
                onConfigure={() => onConfigure(proj.uid)}
              />
            ))}
          </SortableList>
        </div>
      )}

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-fg">
              {strings.projectsPage.watchedFoldersHeading}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              {strings.projectsPage.watchedFoldersHint}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleAddWatchedFolder()}
            className={secondaryButtonClass}
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{strings.settings.addWatchedFolder}</span>
          </button>
        </div>

        <ul className="flex flex-col gap-1.5">
          {watchedRoots.length === 0 ? (
            <li className="text-xs text-fg-muted">{strings.views.watchedFoldersEmpty}</li>
          ) : (
            watchedRoots.map((root) => (
              <li
                key={root}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5"
              >
                <span className="truncate font-mono text-xs text-fg-secondary">{root}</span>
                <button
                  type="button"
                  aria-label={`${strings.settings.removeFolder} ${root}`}
                  onClick={() => void handleRemoveWatchedRoot(root)}
                  className="text-xs text-fg-muted transition-colors hover:text-danger"
                >
                  {strings.settings.removeFolder}
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  )
}

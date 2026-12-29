import { useState, type CSSProperties, type ReactNode } from "react"
import { AnimatePresence } from "motion/react"
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDownUp,
  CheckCircle2,
  CloudDownload,
  FolderOpen,
  FolderSearch,
  Globe,
  GripVertical,
  Kanban,
  Link2,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Settings2,
} from "lucide-react"
import { formatApiError, pickDirectory } from "../api"
import type { ProjectSort } from "../bindings/ProjectSort"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { GitStatusRow } from "../components/GitStatusRow"
import { ProjectIcon } from "../components/ProjectIcon"
import { ProjectSourceActions } from "../components/ProjectSourceActions"
import { SegmentedControl } from "../components/SegmentedControl"
import { SmartRelinkModal } from "../components/SmartRelinkModal"
import { SortableList } from "../components/SortableList"
import { useGitSync } from "../gitSync"
import { getProjectColor } from "../projectColor"
import { canDragReorderProject } from "../projectOrder"
import { useProjectSources } from "../projectSources"
import {
  getNonEmptyGroups,
  getProjectGroupCounts,
  type ProjectGroupKey,
} from "../projectStats"
import {
  useRelinkProjectPath,
  useRemoveProject,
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
  onOpenBoard: (projectUid: string) => void
  onNewTask: (projectUid: string) => void
  onConfigure: (projectUid: string) => void
  onReorderProjects: (activeUid: string, overUid: string) => void
  onSetArchived: (project: ProjectSummary, archived: boolean) => void
  onOpenGlobal: () => void
  pinnedProjectUids: ReadonlyArray<string>
  projectSort: ProjectSort
  excludePinnedFromSort: boolean
  onTogglePinned: (projectUid: string) => void
  onSetProjectSort: (sort: ProjectSort) => void
  onSetExcludePinnedFromSort: (exclude: boolean) => void
}

type ProjectsTab = "active" | "archive"

/** Pill and bar colors per status group; full class names so Tailwind emits them. */
const GROUP_PILL_CLASS: Record<ProjectGroupKey, string> = {
  triage: "border-group-triage-border bg-group-triage-soft text-group-triage",
  pending: "border-group-pending-border bg-group-pending-soft text-group-pending",
  active: "border-group-active-border bg-group-active-soft text-group-active",
  review: "border-group-review-border bg-group-review-soft text-group-review",
}

const GROUP_BAR_CLASS: Record<ProjectGroupKey, string> = {
  triage: "bg-group-triage",
  pending: "bg-group-pending",
  active: "bg-group-active",
  review: "bg-group-review",
}

/** Open tasks as colored pills over a thin segmented bar, or an All Clear line when nothing is open. */
function ProjectGroupSummary({ project, hasTasks }: { project: ProjectSummary; hasTasks: boolean }) {
  const groups = getNonEmptyGroups(getProjectGroupCounts(project))
  if (groups.length === 0) {
    return (
      <div className="flex min-h-7 items-center gap-2 text-xs">
        {hasTasks ? (
          <>
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
            <span className="font-medium text-success">{strings.projectsPage.allClear}</span>
            <span className="truncate text-fg-muted">{strings.projectsPage.allClearHint}</span>
          </>
        ) : (
          <span className="text-fg-muted">{strings.projectsPage.noActivity}</span>
        )}
      </div>
    )
  }
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
        {groups.map(({ key, count }) => (
          <span
            key={key}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 ${GROUP_PILL_CLASS[key]}`}
          >
            <span className="tabular-nums text-sm font-semibold">{count}</span>
            <span className="text-[11px]">{strings.projectsPage.groupCounts[key]}</span>
          </span>
        ))}
      </div>
      <div
        role="img"
        aria-label={`${strings.projectsPage.groupBarLabel}: ${groups
          .map(({ key, count }) => `${count} ${strings.projectsPage.groupCounts[key]}`)
          .join(", ")}`}
        className="flex h-1 gap-0.5 overflow-hidden rounded-full opacity-60"
      >
        {groups.map(({ key, count }) => (
          <span
            key={key}
            className={GROUP_BAR_CLASS[key]}
            style={{ width: `${(count / total) * 100}%` }}
          />
        ))}
      </div>
    </div>
  )
}

const iconButtonClass =
  "flex size-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"

const secondaryButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

interface TileAction {
  id: string
  label: string
  icon: ReactNode
  onClick: () => void
}

function ProjectTileCard({
  project,
  gitRow,
  lastActivity,
  roundFileIcons,
  dragHandle,
  headerTrailing,
  onOpenBoard,
  actions,
  footerEnd,
}: {
  project: ProjectSummary
  gitRow?: ReactNode
  lastActivity: string | undefined
  roundFileIcons: boolean
  dragHandle?: ReactNode
  headerTrailing?: ReactNode
  onOpenBoard?: () => void
  actions: TileAction[]
  footerEnd?: ReactNode
}) {
  const heading = (
    <span className="flex w-full min-w-0 items-center gap-3">
      <ProjectIcon
        config={project.config}
        projectUid={project.uid}
        className="size-[18px]"
        slotClassName="size-9"
        lucideSlotClassName="rounded-lg border border-line bg-input"
        roundedFileIcon={roundFileIcons}
      />
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="flex max-w-full items-center gap-2">
          <span className="truncate text-sm font-semibold text-fg">{project.name}</span>
          <span className="shrink-0 rounded bg-input px-1.5 py-0.5 font-mono text-[10px] text-fg-secondary">
            {project.prefix}
          </span>
          {!project.path_exists ? (
            <span
              title={strings.projectsPage.missingFolderHint}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning"
            >
              <AlertTriangle className="size-2.5" aria-hidden="true" />
              <span>{strings.projectsPage.missingFolderBadge}</span>
            </span>
          ) : null}
        </span>
        <span className="max-w-full truncate font-mono text-[11px] text-fg-muted">
          {project.path}
        </span>
      </span>
    </span>
  )

  return (
    <>
      <div className="flex items-center gap-2">
        {dragHandle}
        {onOpenBoard ? (
          <button
            type="button"
            onClick={onOpenBoard}
            title={project.path}
            className="flex min-w-0 flex-1 items-center text-left"
          >
            {heading}
          </button>
        ) : (
          <div title={project.path} className="flex min-w-0 flex-1 items-center">
            {heading}
          </div>
        )}
        {headerTrailing}
      </div>

      <ProjectGroupSummary project={project} hasTasks={lastActivity !== undefined} />

      <div className="mt-auto flex flex-col gap-2">
        {gitRow}
        <div className="flex items-center justify-between gap-2">
          <span className="tabular-nums text-xs text-fg-muted">
            {lastActivity
              ? `${strings.projectsPage.lastActivity} ${formatShortDate(lastActivity)}`
              : null}
          </span>
          <div className="flex items-center gap-0.5">
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={action.onClick}
                aria-label={action.label}
                title={action.label}
                className={iconButtonClass}
              >
                {action.icon}
              </button>
            ))}
            {footerEnd}
          </div>
        </div>
      </div>
    </>
  )
}

/** A thin top accent in the project's color, when it has one. */
function projectAccentStyle(project: ProjectSummary): CSSProperties | undefined {
  const color = getProjectColor(project.config)
  return color ? { boxShadow: `inset 0 3px 0 ${color}` } : undefined
}

const tileClass =
  "group relative flex flex-col gap-3 rounded-xl border border-line bg-card p-4 transition-colors hover:border-line-strong"

function ActiveProjectTile({
  project,
  gitRow,
  lastActivity,
  roundFileIcons,
  onOpenBoard,
  onNewTask,
  onConfigure,
  onRelink,
  onArchive,
  pinned,
  onTogglePinned,
  draggable,
}: {
  project: ProjectSummary
  gitRow: ReactNode
  lastActivity: string | undefined
  roundFileIcons: boolean
  onOpenBoard: () => void
  onNewTask: () => void
  onConfigure: () => void
  onRelink: () => void
  onArchive: () => void
  pinned: boolean
  onTogglePinned: () => void
  /** False while the page follows a sort: the drag handle hides. */
  draggable: boolean
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(project.uid, !draggable)
  return (
    <div
      {...rowProps}
      style={{ ...rowProps.style, ...projectAccentStyle(project) }}
      className={`${tileClass} ${isDragging ? "shadow-lg" : ""}`}
    >
      <ProjectTileCard
        project={project}
        gitRow={gitRow}
        lastActivity={lastActivity}
        roundFileIcons={roundFileIcons}
        onOpenBoard={onOpenBoard}
        headerTrailing={
          pinned ? (
            <span
              data-tooltip={strings.projectsPage.pinnedBadgeTooltip}
              className="flex shrink-0 self-start text-accent"
            >
              <Pin className="size-3.5" aria-hidden="true" />
            </span>
          ) : undefined
        }
        dragHandle={
          draggable ? (
            <button
              type="button"
              {...handleProps}
              aria-label={`${strings.projectOrder.dragHandle}: ${project.name}`}
              title={strings.projectOrder.dragHandle}
              className="-ml-1.5 flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
            >
              <GripVertical className="size-3.5" aria-hidden="true" />
            </button>
          ) : undefined
        }
        actions={[
          ...(!project.path_exists
            ? [
                {
                  id: "relink",
                  label: strings.projectsPage.relinkFolder,
                  icon: <Link2 className="size-4 text-warning" aria-hidden="true" />,
                  onClick: onRelink,
                },
              ]
            : []),
          {
            id: "pin",
            label: pinned ? strings.projectMenu.unpin : strings.projectMenu.pinToTop,
            icon: pinned ? (
              <PinOff className="size-4" aria-hidden="true" />
            ) : (
              <Pin className="size-4" aria-hidden="true" />
            ),
            onClick: onTogglePinned,
          },
          {
            id: "board",
            label: strings.projectsPage.openBoard,
            icon: <Kanban className="size-4" aria-hidden="true" />,
            onClick: onOpenBoard,
          },
          {
            id: "new-task",
            label: strings.projectsPage.newTask,
            icon: <Plus className="size-4" aria-hidden="true" />,
            onClick: onNewTask,
          },
          {
            id: "configure",
            label: strings.projectsPage.configure,
            icon: <Settings2 className="size-4" aria-hidden="true" />,
            onClick: onConfigure,
          },
          {
            id: "archive",
            label: strings.projectsPage.archiveProject,
            icon: <Archive className="size-4" aria-hidden="true" />,
            onClick: onArchive,
          },
        ]}
      />
    </div>
  )
}

function ArchivedProjectTile({
  project,
  lastActivity,
  roundFileIcons,
  onRestore,
}: {
  project: ProjectSummary
  lastActivity: string | undefined
  roundFileIcons: boolean
  onRestore: () => void
}) {
  const removeProject = useRemoveProject()
  const { pushToast } = useToast()
  const [confirming, setConfirming] = useState(false)

  const handleUnregister = async () => {
    if (!confirming) {
      setConfirming(true)
      return
    }
    try {
      await removeProject.mutateAsync(project.uid)
      pushToast({ tone: "info", title: strings.settings.unregisteredToastTitle, message: project.name })
    } catch (error) {
      setConfirming(false)
      pushToast({ tone: "error", title: strings.projectsPage.title, message: formatApiError(error) })
    }
  }

  return (
    <div style={projectAccentStyle(project)} className={tileClass}>
      <ProjectTileCard
        project={project}
        lastActivity={lastActivity}
        roundFileIcons={roundFileIcons}
        actions={[
          {
            id: "restore",
            label: strings.projectsPage.restoreProject,
            icon: <ArchiveRestore className="size-4" aria-hidden="true" />,
            onClick: onRestore,
          },
        ]}
        footerEnd={
          <button
            type="button"
            onClick={() => void handleUnregister()}
            onBlur={() => setConfirming(false)}
            disabled={removeProject.isPending}
            className={`ml-1 h-7 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              confirming
                ? "border-danger-border bg-danger-fill text-on-danger"
                : "border-line bg-input text-fg-secondary hover:border-danger-border hover:text-danger"
            }`}
          >
            {confirming ? strings.settings.confirmUnregister : strings.settings.unregisterProject}
          </button>
        }
      />
    </div>
  )
}

/** Grid of tracked projects plus everything about adding and finding them. */
export function ProjectsView({
  projects,
  onOpenBoard,
  onNewTask,
  onConfigure,
  onReorderProjects,
  onSetArchived,
  onOpenGlobal,
  pinnedProjectUids,
  projectSort,
  excludePinnedFromSort,
  onTogglePinned,
  onSetProjectSort,
  onSetExcludePinnedFromSort,
}: ProjectsViewProps) {
  const [tab, setTab] = useState<ProjectsTab>("active")
  const [relinkModalOpen, setRelinkModalOpen] = useState(false)
  const activeProjects = projects.filter((proj) => !proj.is_archived)
  const archivedProjects = projects.filter((proj) => proj.is_archived)
  const missingActiveProjects = activeProjects.filter((proj) => !proj.path_exists)
  const { data: settings } = useSettings()
  const { addWatchedFolder } = useProjectSources()
  const saveSettings = useSaveSettings()
  const scanRoots = useScanWatchedRoots()
  const relinkProjectPath = useRelinkProjectPath()
  const { pushToast } = useToast()

  const git = useGitSync()

  const handleSyncAll = async () => {
    const total = git.syncable.length
    const done = await git.runAll(git.syncable, "sync")
    pushToast(
      done === total
        ? {
            tone: "success",
            title: strings.gitSync.syncedTitle,
            message: strings.gitSync.syncedBody(done, total),
          }
        : {
            tone: "warning",
            title: strings.gitSync.partlySyncedTitle,
            message: strings.gitSync.partlySyncedBody(done, total),
          },
    )
  }

  const gitRowOf = (project: ProjectSummary) => {
    const repository = git.repositoryOf(project.uid)
    return repository ? (
      <GitStatusRow
        repository={repository}
        running={git.running[repository.root]}
        problem={git.problems[repository.root]}
        canAct={git.canAct}
        onRun={(action) => void git.run(repository, action)}
      />
    ) : null
  }

  const reportError = (title: string, error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const handleRelinkSingle = async (project: ProjectSummary) => {
    const picked = await pickDirectory(strings.projectsPage.relinkDialogTitle)
    if (!picked) {
      return
    }
    try {
      await relinkProjectPath.mutateAsync({ projectUid: project.uid, newPath: picked })
      pushToast({
        tone: "success",
        title: strings.projectsPage.relinkSuccessTitle,
        message: `${project.name} → ${picked}`,
      })
    } catch (error) {
      reportError(strings.projectsPage.relinkFailedTitle, error)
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
  const watchedRoots = settings?.watched_roots ?? []
  const roundFileIcons = settings?.sidebar_round_file_icons ?? true

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div>
        <h1 className="text-xl font-semibold text-fg">{strings.projectsPage.title}</h1>
        <p className="mt-1 text-sm text-fg-secondary">{strings.projectsPage.subtitle}</p>
      </div>
      <ProjectSourceActions
          showWatchedFolder={false}
          onOpenSmartRelink={() => setRelinkModalOpen(true)}
          leading={
            <>
              <button
                type="button"
                disabled={scanRoots.isPending}
                onClick={() => void scanRoots.mutateAsync()}
                data-tooltip={strings.settings.rescanAllHint}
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
                onClick={onOpenGlobal}
                data-tooltip={strings.globalSettings.tileBody}
                className={secondaryButtonClass}
              >
                <Globe className="size-3.5" aria-hidden="true" />
                <span>{strings.globalSettings.headerButton}</span>
              </button>
              {git.canAct && git.syncable.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={git.isBusy}
                    onClick={() => void git.runAll(git.syncable, "fetch")}
                    className={secondaryButtonClass}
                  >
                    <CloudDownload className="size-3.5" aria-hidden="true" />
                    <span>{strings.gitSync.fetchAll}</span>
                  </button>
                  <button
                    type="button"
                    disabled={git.isBusy}
                    onClick={() => void handleSyncAll()}
                    data-tooltip={strings.gitSync.syncAllHint}
                    className={secondaryButtonClass}
                  >
                    <ArrowDownUp className="size-3.5" aria-hidden="true" />
                    <span>{strings.gitSync.syncAll}</span>
                  </button>
                </>
              ) : null}
            </>
          }
        />

      {missingActiveProjects.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-soft px-4 py-3 text-xs">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold text-fg">
                {strings.projectsPage.missingBannerTitle(missingActiveProjects.length)}
              </span>
              <span className="text-fg-secondary">{strings.projectsPage.missingBannerBody}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRelinkModalOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
          >
            <FolderSearch className="size-3.5" aria-hidden="true" />
            <span>{strings.projectsPage.smartRelink}</span>
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label={strings.projectsPage.tabsLabel}
          hideLabel
          options={(["active", "archive"] as const).map((value) => ({
            value,
            label: `${strings.projectsPage.tabs[value]} (${
              value === "active" ? activeProjects.length : archivedProjects.length
            })`,
          }))}
          value={tab}
          onChange={setTab}
          className="text-xs"
        />
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            label={strings.projectSort.label}
            options={[
              { value: "manual" as const, label: strings.projectSort.manual },
              { value: "last_activity" as const, label: strings.projectSort.lastActivity },
              { value: "alphabetical" as const, label: strings.projectSort.alphabetical },
            ]}
            value={projectSort}
            onChange={onSetProjectSort}
            className="text-xs text-fg-muted"
          />
          <label
            data-tooltip={
              projectSort === "manual"
                ? strings.projectSort.excludePinnedManualHint
                : strings.projectSort.excludePinnedHint
            }
            className={`flex items-center gap-2 text-xs ${
              projectSort === "manual"
                ? "cursor-not-allowed text-fg-muted opacity-60"
                : "cursor-pointer text-fg-secondary hover:text-fg"
            }`}
          >
            <input
              type="checkbox"
              checked={excludePinnedFromSort}
              disabled={projectSort === "manual"}
              onChange={(event) => onSetExcludePinnedFromSort(event.target.checked)}
              className="size-3.5 rounded border-line accent-accent"
            />
            <span>{strings.projectSort.excludePinned}</span>
          </label>
        </div>
      </div>

      {tab === "active" ? (
        activeProjects.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-12 text-center">
            <FolderOpen className="size-6 text-fg-muted" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-fg">{strings.projectsPage.emptyTitle}</h2>
            <p className="text-xs text-fg-secondary">{strings.projectsPage.emptyBody}</p>
          </div>
        ) : (
          (() => {
            const pinnedSet = new Set(pinnedProjectUids)
            const pinnedActive = activeProjects.filter((proj) => pinnedSet.has(proj.uid))
            const unpinnedActive = activeProjects.filter((proj) => !pinnedSet.has(proj.uid))
            const pinnedDraggable = projectSort === "manual" || excludePinnedFromSort
            const unpinnedDraggable = projectSort === "manual"

            const renderTileGrid = (list: ProjectSummary[], canDrag: boolean) => (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
                <SortableList
                  itemIds={list.map((proj) => proj.uid)}
                  withKeyboard
                  layout="grid"
                  disabled={!canDrag || list.length < 2}
                  onReorder={onReorderProjects}
                >
                  {list.map((proj) => (
                    <ActiveProjectTile
                      key={proj.uid}
                      project={proj}
                      gitRow={gitRowOf(proj)}
                      lastActivity={proj.last_activity ?? undefined}
                      roundFileIcons={roundFileIcons}
                      onOpenBoard={() => onOpenBoard(proj.uid)}
                      onNewTask={() => onNewTask(proj.uid)}
                      onConfigure={() => onConfigure(proj.uid)}
                      onRelink={() => void handleRelinkSingle(proj)}
                      onArchive={() => onSetArchived(proj, true)}
                      pinned={pinnedSet.has(proj.uid)}
                      onTogglePinned={() => onTogglePinned(proj.uid)}
                      draggable={canDragReorderProject(proj.uid, {
                        sort: projectSort,
                        pinned: pinnedProjectUids,
                        excludePinned: excludePinnedFromSort,
                      })}
                    />
                  ))}
                </SortableList>
              </div>
            )

            if (pinnedActive.length === 0) {
              return renderTileGrid(unpinnedActive, unpinnedDraggable)
            }

            return (
              <div className="flex flex-col gap-4">
                <section className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <Pin className="size-3.5 text-fg-muted" aria-hidden="true" />
                    <h2 className="text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
                      {strings.projectsPage.pinnedSectionHeading}
                    </h2>
                    <span className="tabular-nums text-[11px] text-fg-muted">
                      {pinnedActive.length}
                    </span>
                  </div>
                  {renderTileGrid(pinnedActive, pinnedDraggable)}
                </section>
                {unpinnedActive.length > 0 ? (
                  <>
                    <div aria-hidden="true" className="border-t border-line" />
                    <section className="flex flex-col gap-2.5">
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
                          {strings.projectsPage.unpinnedSectionHeading}
                        </h2>
                        <span className="tabular-nums text-[11px] text-fg-muted">
                          {unpinnedActive.length}
                        </span>
                      </div>
                      {renderTileGrid(unpinnedActive, unpinnedDraggable)}
                    </section>
                  </>
                ) : null}
              </div>
            )
          })()
        )
      ) : archivedProjects.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <Archive className="size-6 text-fg-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-fg">{strings.projectsPage.archiveEmptyTitle}</h2>
          <p className="max-w-md text-xs text-fg-secondary">{strings.projectsPage.archiveEmptyBody}</p>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          {archivedProjects.map((proj) => (
            <ArchivedProjectTile
              key={proj.uid}
              project={proj}
              lastActivity={proj.last_activity ?? undefined}
              roundFileIcons={roundFileIcons}
              onRestore={() => onSetArchived(proj, false)}
            />
          ))}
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
          <ExpandingIconButton
            actionId="addItem"
            label={strings.settings.addWatchedFolder}
            onClick={() => void addWatchedFolder()}
          />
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

      <AnimatePresence>
        {relinkModalOpen ? (
          <SmartRelinkModal
            initialOnlyMissing={missingActiveProjects.length > 0}
            onClose={() => setRelinkModalOpen(false)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  )
}

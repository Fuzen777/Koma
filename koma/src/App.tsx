import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, ChevronRight, FolderPlus, Link2, Settings2 } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import {
  parseChangelog,
  playCompletionChime,
  releasesUpTo,
  type ChangelogRelease,
  type NotificationTarget,
  type WhatsNewMode,
} from "@fuzen/ui/core"
import { Button, WhatsNewModal, useToast as useFuzenToast } from "@fuzen/ui/react"
import changelogIcons from "virtual:fuzen-changelog-icons"
import {
  formatApiError,
  openExternalUrl,
  pickDirectory,
  saveUpdateMode,
  showMainWindow,
  subscribeKomaEvents,
  takePendingStartupSignals,
} from "./api"
import { VIEW_ENTER_MOTION } from "./motion"
import { useStartupAgentsMdCheck } from "./useStartupAgentsMdCheck"
import type { MoveTaskResult } from "./bindings/MoveTaskResult"
import type { ProjectSort } from "./bindings/ProjectSort"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SidebarActivityScope } from "./bindings/SidebarActivityScope"
import type { SubprojectDef } from "./bindings/SubprojectDef"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { ThemeMode } from "./bindings/ThemeMode"
import { setThemeMode, useEffectiveTheme } from "./colorScheme"
import {
  CardQuickActionHost,
  type CardQuickActionPopover,
} from "./components/CardQuickActionHost"
import { followUpLinks, sharedSubproject } from "./checkFollowUp"
import { CliHealthNotice } from "./components/CliHealthNotice"
import { CommandPalette } from "./components/CommandPalette"
import { DeferralPrompt } from "./components/DeferralPrompt"
import { DeleteSubprojectDialog } from "./components/DeleteSubprojectDialog"
import { BackupConflictBanner } from "./components/BackupConflictBanner"
import { NewTaskModal } from "./components/NewTaskModal"
import { OnboardingWizard } from "./components/OnboardingWizard"
import { Sidebar } from "./components/Sidebar"
import {
  AddTemplateTasksDialog,
  SaveAsTemplateDialog,
} from "./components/ProjectTemplateDialogs"
import { TaskDrawer } from "./components/TaskDrawer"
import { ProjectIcon, SubprojectIcon } from "./components/ProjectIcon"
import { TaskHoverProvider } from "./components/TaskReference"
import { NotificationHistoryDrawer } from "@fuzen/ui/react"
import { setBackdrop, useBackdropChoice, useFuzenUpdater, watchMissedNotifications, watchOpenedNotifications } from "@fuzen/ui/tauri/react"
import { UpdaterContext } from "./UpdaterContext"
import { NotificationProvider } from "./components/NotificationProvider"
import { WindowTitleBar } from "./components/WindowTitleBar"
import {
  canGoBack,
  canGoForward,
  clearDeletedSubproject,
  createInitialNavigationState,
  goBack,
  goForward,
  PROJECT_VIEW_TABS,
  recordNavigation,
  selectProjectRoute,
  selectSubprojectRoute,
  setSubprojectFilter,
  selectProjectSettingsRoute,
  selectProjectView,
  selectCheckTemplateRoute,
  selectSettingsRoute,
  selectSyncedTemplateRoute,
  selectTopLevelRoute,
  type NavigationState,
  type ProjectViewTab,
  forgetProjectTemplate,
  newFromTemplateRoute,
  selectProjectTemplateRoute,
} from "./navigation"
import {
  useAppChangelog,
  useAppMeta,
  useIsDevBuild,
  useKomaEventSync,
  useOutstandingChecks,
  useProjects,
  useRelinkProjectPath,
  useReorderProjects,
  useSetProjectArchived,
  useScanWatchedRoots,
  useSettings,
  useTasks,
  usePatchSettings,
  useUpdateProjectConfig,
  useUpdateTask,
  useTemplateProjects,
} from "./queries"
import {
  NewTaskLauncherContext,
  type CheckFollowUpRequest,
  resolveFollowUpTemplateId,
  resolveInheritedSubproject,
} from "./newTaskLauncher"
import { shouldAutoOpenOnboarding, type OnboardingStep } from "./onboarding"
import { getProjectColor, projectColorStyle } from "./projectColor"
import { tintedBadgeStyle } from "./taxonomyColors"
import {
  arrangeProjects,
  canMoveProjectPair,
  moveProjectUid,
  moveSubproject,
  orderProjects,
  togglePinnedSubproject,
} from "./projectOrder"
import {
  formatNewTaskShortcutLabel,
  resolveKeybinds,
  useGlobalShortcuts,
  type ShortcutHandlers,
} from "./shortcuts"
import { withProjectsCollapsed } from "./sidebarCollapse"
import { strings } from "./strings"
import {
  activeSubprojectForNewTask,
  findActiveSubproject,
  matchesSubprojectFilter,
} from "./subprojects"
import { getActiveTaskTarget } from "./taskHover"
import {
  evaluateWhatsNewStartup,
  hasUnseenWhatsNew,
  KOMA_APP_ICON_SVG,
  KOMA_DEV_ICON_SVG,
  KOMA_REPO_URL,
} from "./whatsNew"
import { computeProjectTabCounts, findStatusIdByGroup } from "./taskUtils"
import { TabCountBadge } from "./components/TabCountBadge"
import { useToast } from "./toast"
import {
  parseNotificationTarget,
  projectNotificationTarget,
  whatsNewNotificationTarget,
} from "./notificationTargets"
import {
  buildWorkCycleToastInput,
  shouldNotifyWorkComplete,
} from "./workCycleNotifications"
import { ArchiveView } from "./views/ArchiveView"
import { CommandCenterView } from "./views/CommandCenterView"
import { ParkedView } from "./views/ParkedView"
import { ProjectBoardView } from "./views/ProjectBoardView"
import { ProjectListView } from "./views/ProjectListView"
import { GlobalSettingsView } from "./views/GlobalSettingsView"
import { DoneGateHost } from "./components/DoneGateHost"
import { useGithubAutoSync } from "./githubSync"
import { ChecksView } from "./views/ChecksView"
import { ChangelogView } from "./views/ChangelogView"
import { waitingCountsByProject } from "./checkRunActions"
import { WaitingChecksBadge } from "./components/WaitingChecksBadge"
import { ConcernsView } from "./views/ConcernsView"
import { ProjectSettingsView } from "./views/ProjectSettingsView"
import { ProjectsView } from "./views/ProjectsView"
import { SettingsView } from "./views/SettingsView"
import { CheckActionsContext, type CheckActions } from "./checkActions"
import { SyncedActionsContext, type SyncedActions } from "./syncedActions"
import { CheckRunnerHost } from "./components/CheckRunnerHost"
import { TemplatesView } from "./views/TemplatesView"

/** One list for every render, so that what depends on it isn't recomputed. */
const NO_TASKS: TaskRecord[] = []

function projectTabLabel(tab: ProjectViewTab): string {
  switch (tab) {
    case "board":
      return strings.projectTabs.board
    case "list":
      return strings.projectTabs.list
    case "concerns":
      return strings.projectTabs.concerns
    case "checks":
      return strings.projectTabs.checks
    case "changelog":
      return strings.projectTabs.changelog
    case "parked":
      return strings.projectTabs.parked
    case "archive":
      return strings.projectTabs.archive
  }
}

function ProjectWorkspace({
  project,
  activeSubproject,
  activeTab,
  doneBoardDays,
  doneBoardLimit,
  searchFocusTrigger,
  focusCheckTarget = null,
  onReturnToParent,
  onSelectTab,
  onSelectTask,
  onNewProjectFrom,
  onNewTaskInStatus,
  onOpenProjectSettings,
  subprojectFilter,
  onSubprojectFilterChange,
}: {
  project: ProjectSummary
  activeSubproject: SubprojectDef | null
  activeTab: ProjectViewTab
  subprojectFilter: string | null
  onSubprojectFilterChange: (subprojectId: string | null) => void
  doneBoardDays: number
  doneBoardLimit: number
  searchFocusTrigger: number
  focusCheckTarget?: { checkId: string; nonce: number } | null
  onReturnToParent: () => void
  onSelectTab: (tab: ProjectViewTab) => void
  onSelectTask: (record: TaskRecord) => void
  onNewTaskInStatus: (statusId: string | null, typeId?: string) => void
  onOpenProjectSettings: (projectUid: string) => void
  onNewProjectFrom: (templateUid: string) => void
}) {
  const { pushToast } = useToast()
  const isTemplate = Boolean(project.config.is_template)
  const relinkProjectPath = useRelinkProjectPath()
  const { data: tasks = [] } = useTasks({
    project_uid: project.uid,
    include_archived: true,
  })
  const folderTasks = useMemo(
    () =>
      activeSubproject
        ? tasks.filter((rec) => matchesSubprojectFilter(rec.task.subproject, activeSubproject.id))
        : tasks,
    [tasks, activeSubproject],
  )
  /** Tasks the Custom board leaves out, shown alone in the List until cleared. */
  const [listOnly, setListOnly] = useState<{
    projectUid: string
    subprojectId: string | null
    uids: string[]
  } | null>(null)
  const activeSubprojectId = activeSubproject?.id ?? null
  const listOnlyUids =
    listOnly?.projectUid === project.uid && listOnly.subprojectId === activeSubprojectId
      ? listOnly.uids
      : null

  const projectColor = getProjectColor(project.config)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        style={projectColorStyle(projectColor)}
        className={`flex shrink-0 flex-col gap-3 border-b border-line px-6 pt-5 pb-4 ${
          projectColor ? "koma-project-header" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <ProjectIcon config={project.config} projectUid={project.uid} className="size-5" />
              {activeSubproject ? (
                <nav
                  aria-label={strings.subprojects.breadcrumbLabel}
                  className="flex min-w-0 items-center gap-1.5"
                >
                  <button
                    type="button"
                    onClick={onReturnToParent}
                    data-tooltip={strings.subprojects.backToProject}
                    className="truncate rounded px-1 py-0.5 text-xl font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fill"
                  >
                    {project.name}
                  </button>
                  <ChevronRight className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
                  <SubprojectIcon
                    projectUid={project.uid}
                    subproject={activeSubproject}
                    className="size-5"
                  />
                  <h1 className="truncate text-xl font-semibold text-fg">{activeSubproject.name}</h1>
                </nav>
              ) : (
                <h1 className="truncate text-xl font-semibold text-fg">{project.name}</h1>
              )}
              <span
                style={tintedBadgeStyle(projectColor)}
                data-tone={projectColor ? undefined : "neutral"}
                className={`fui-badge ${isTemplate ? "" : "font-mono!"}`}
              >
                {isTemplate ? strings.projectTemplates.badge : project.prefix}
              </span>
              {project.last_branch ? (
                <span data-tone="neutral" className="fui-badge font-mono!">
                  {project.last_branch}
                </span>
              ) : null}
            </div>
            <p
              className={`mt-1 truncate text-xs text-fg-muted ${isTemplate ? "" : "font-mono"}`}
            >
              {isTemplate
                ? strings.projectTemplates.boardHint
                : activeSubproject?.folder
                  ? `${project.path} · ${activeSubproject.folder}`
                  : project.path}
            </p>
          </div>

          {isTemplate ? (
            <div className="flex items-center gap-2">
              <Button onClick={() => onOpenProjectSettings(project.uid)}>
                <Settings2 className="size-3.5" aria-hidden="true" />
                <span>{strings.projectTemplates.templateSettings}</span>
              </Button>
              <Button onClick={() => onNewProjectFrom(project.uid)}>
                <FolderPlus className="size-3.5" aria-hidden="true" />
                <span>{strings.projectTemplates.newProject}</span>
              </Button>
            </div>
          ) : !project.path_exists ? (
            <div className="flex items-center gap-2">
              <span
                data-tooltip={strings.projectsPage.missingFolderHint}
                className="inline-flex items-center gap-1 rounded border border-warning-border bg-warning-soft px-2 py-1 text-xs font-medium text-warning"
              >
                <AlertTriangle className="size-3.5" aria-hidden="true" />
                <span>{strings.projectsPage.missingFolderBadge}</span>
              </span>
              <Button
                disabled={relinkProjectPath.isPending}
                onClick={() => {
                  void pickDirectory(strings.projectsPage.relinkDialogTitle).then((picked) => {
                    if (!picked) {
                      return
                    }
                    void relinkProjectPath
                      .mutateAsync({ projectUid: project.uid, newPath: picked })
                      .then(() => {
                        pushToast({
                          tone: "success",
                          title: strings.projectsPage.relinkSuccessTitle,
                          message: `${project.name} → ${picked}`,
                        })
                      })
                      .catch((error: unknown) => {
                        pushToast({
                          tone: "error",
                          title: strings.projectsPage.relinkFailedTitle,
                          message: formatApiError(error),
                        })
                      })
                  })
                }}
                size="sm"
              >
                <Link2 className="size-3.5" aria-hidden="true" />
                <span>{strings.projectsPage.relinkFolder}</span>
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <motion.div
        key={`${activeTab}:${activeSubprojectId ?? ""}`}
        {...VIEW_ENTER_MOTION}
        className="flex min-h-0 flex-1 flex-col"
      >
        {activeTab === "board" ? (
          <ProjectBoardView
            project={project}
            tasks={folderTasks}
            allProjectTasks={tasks}
            inSubprojectFolder={Boolean(activeSubproject)}
            doneBoardDays={doneBoardDays}
            doneBoardLimit={doneBoardLimit}
            searchFocusTrigger={searchFocusTrigger}
            onOpenArchive={() => onSelectTab("archive")}
            onSelectTask={onSelectTask}
            onNewTaskInStatus={onNewTaskInStatus}
            onShowHiddenTasks={(uids) => {
              setListOnly({ projectUid: project.uid, subprojectId: activeSubprojectId, uids })
              onSelectTab("list")
            }}
            subprojectFilter={activeSubproject ? null : subprojectFilter}
            onSubprojectFilterChange={onSubprojectFilterChange}
          />
        ) : activeTab === "list" ? (
          <ProjectListView
            project={project}
            tasks={folderTasks}
            allProjectTasks={tasks}
            inSubprojectFolder={Boolean(activeSubproject)}
            subprojectFilter={activeSubproject ? null : subprojectFilter}
            onSubprojectFilterChange={onSubprojectFilterChange}
            searchFocusTrigger={searchFocusTrigger}
            onSelectTask={onSelectTask}
            onlyTaskUids={listOnlyUids}
            onClearOnlyTasks={() => setListOnly(null)}
          />
        ) : activeTab === "checks" ? (
          <ChecksView
            key={project.uid}
            project={project}
            tasks={tasks}
            searchFocusTrigger={searchFocusTrigger}
            focusCheckTarget={focusCheckTarget}
            onSelectTask={onSelectTask}
          />
        ) : activeTab === "changelog" ? (
          <ChangelogView
            key={project.uid}
            project={project}
            tasks={tasks}
            searchFocusTrigger={searchFocusTrigger}
            onSelectTask={onSelectTask}
            onOpenProjectSettings={() => onOpenProjectSettings(project.uid)}
          />
        ) : activeTab === "concerns" ? (
          <ConcernsView
            project={project}
            tasks={folderTasks}
            activeSubprojectId={activeSubprojectId}
            onSelectTask={onSelectTask}
          />
        ) : activeTab === "parked" ? (
          <ParkedView
            project={project}
            tasks={folderTasks}
            allProjectTasks={tasks}
            searchFocusTrigger={searchFocusTrigger}
            onSelectTask={onSelectTask}
          />
        ) : (
          <ArchiveView
            project={project}
            tasks={folderTasks}
            searchFocusTrigger={searchFocusTrigger}
            onSelectTask={onSelectTask}
          />
        )}
      </motion.div>
    </div>
  )
}

function KomaShell({
  onRegisterNotificationTarget,
}: {
  onRegisterNotificationTarget: (handler: (target: NotificationTarget) => void) => void
}) {
  const [rawNav, setNavState] = useState(createInitialNavigationState)
  // Every navigation goes through here so Back and Forward can retrace it.
  const setNav = useCallback(
    (update: (prev: NavigationState) => NavigationState) =>
      setNavState((prev) => recordNavigation(prev, update(prev))),
    [],
  )
  const navigateBack = useCallback(() => setNavState(goBack), [])
  const navigateForward = useCallback(() => setNavState(goForward), [])

  // Alt+Left / Alt+Right and the mouse's side buttons, as in a browser.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        navigateBack()
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        navigateForward()
      }
    }
    const onMouseUp = (event: MouseEvent) => {
      if (event.button === 3) {
        event.preventDefault()
        navigateBack()
      } else if (event.button === 4) {
        event.preventDefault()
        navigateForward()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("mouseup", onMouseUp)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("mouseup", onMouseUp)
    }
  }, [navigateBack, navigateForward])
  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0)
  const [modalSession, setModalSession] = useState<{
    id: number
    statusOverride: string | null
    typeOverride: string | null
    projectUid: string | null
    parent?: string | null
    related?: string[] | null
    templateId?: string | null
    subproject?: string | null
    descriptionIntro?: string | null
    onCreated?: () => void
    onCancelled?: () => void
  } | null>(null)
  const [paletteSession, setPaletteSession] = useState<number | null>(null)
  const [drawerTarget, setDrawerTarget] = useState<{
    idOrAlias: string
    projectUid: string | null
  } | null>(null)
  const [focusCheckTarget, setFocusCheckTarget] = useState<{
    projectUid: string
    checkId: string
    nonce: number
  } | null>(null)
  const handleOpenCheck = useCallback(
    (projectUid: string, checkId: string) => {
      setDrawerTarget(null)
      setFocusCheckTarget((prev) => ({
        projectUid,
        checkId,
        nonce: (prev?.nonce ?? 0) + 1,
      }))
      setNav((prev) => ({
        ...prev,
        route: { kind: "project", projectUid, tab: "checks" },
        tabByProject: { ...prev.tabByProject, [projectUid]: "checks" },
      }))
    },
    [setNav],
  )
  const [cardPopover, setCardPopover] = useState<CardQuickActionPopover | null>(null)
  const [deleteSubprojectTarget, setDeleteSubprojectTarget] = useState<{
    project: ProjectSummary
    subproject: SubprojectDef
  } | null>(null)
  const lastProjectUidRef = useRef<string | null>(null)
  const updateTask = useUpdateTask()
  const {
    pushToast,
    recordMissed,
    history: notifHistory,
    unreadCount: notifUnreadCount,
    markRead: markNotifRead,
    markAllRead: markAllNotifsRead,
    removeHistory: removeNotifHistory,
    clearHistory: clearNotifHistory,
  } = useToast()
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false)
  const [templateDialog, setTemplateDialog] = useState<{
    kind: "add" | "save"
    project: ProjectSummary
  } | null>(null)

  const { data: unorderedProjects = [], isSuccess: projectsLoaded } = useProjects()
  useGithubAutoSync(unorderedProjects)
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const themeMode = settings?.theme ?? "auto"

  useEffect(() => {
    setThemeMode(themeMode)
  }, [themeMode])

  const [backdrop] = useBackdropChoice(useEffectiveTheme())
  useEffect(() => {
    void setBackdrop(backdrop.backdrop, backdrop.strength)
  }, [backdrop])

  const handleSetTheme = useCallback(
    (mode: ThemeMode) => {
      setThemeMode(mode)
      patchSettings.mutate({ theme: mode })
    },
    [patchSettings],
  )
  const projects = useMemo(
    () => orderProjects(unorderedProjects, settings?.project_order),
    [unorderedProjects, settings?.project_order],
  )
  const { data: templateProjects = [] } = useTemplateProjects()
  /** Every board that a route can be on: project templates are in no list of projects. */
  const boards = useMemo(() => [...projects, ...templateProjects], [projects, templateProjects])
  const projectsRef = useRef(projects)
  useEffect(() => {
    projectsRef.current = projects
  }, [projects])
  const updateProjectConfig = useUpdateProjectConfig()
  // Reconcile routes/filters pointing to subprojects deleted or archived outside the dialog (e.g. CLI/MCP).
  const nav = useMemo(() => {
    if (!projectsLoaded) {
      return rawNav
    }
    let next = rawNav
    if (next.route.kind === "project" && next.route.subproject) {
      const currentRoute = next.route
      const proj = boards.find((p) => p.uid === currentRoute.projectUid)
      if (
        proj &&
        currentRoute.subproject &&
        !findActiveSubproject(proj.config, currentRoute.subproject)
      ) {
        next = clearDeletedSubproject(next, proj.uid, currentRoute.subproject)
      }
    }
    if (next.subprojectByProject) {
      for (const [uid, subId] of Object.entries(next.subprojectByProject)) {
        if (!subId || subId.toLowerCase() === "none") {
          continue
        }
        const proj = boards.find((p) => p.uid === uid)
        if (proj && !findActiveSubproject(proj.config, subId)) {
          next = clearDeletedSubproject(next, proj.uid, subId)
        }
      }
    }
    return next
  }, [rawNav, projectsLoaded, boards])
  const reorderProjects = useReorderProjects()
  // The sidebar and the Projects page follow the chosen sort, with pinned projects on top;
  // pickers and search keep the manual order.
  const projectSort = settings?.project_sort ?? "manual"
  const projectSortExcludePinned = settings?.project_sort_exclude_pinned ?? true
  const sidebarActivityScope = settings?.sidebar_activity_scope ?? "all"
  const sidebarHideEmptyProjects = settings?.sidebar_hide_empty_projects ?? true
  const pinnedProjectUids = useMemo(
    () => settings?.top_pinned_projects ?? [],
    [settings?.top_pinned_projects],
  )
  const arrangedProjects = useMemo(
    () =>
      arrangeProjects(unorderedProjects, {
        savedOrder: settings?.project_order,
        sort: projectSort,
        pinned: pinnedProjectUids,
        excludePinned: projectSortExcludePinned,
      }),
    [
      unorderedProjects,
      settings?.project_order,
      projectSort,
      pinnedProjectUids,
      projectSortExcludePinned,
    ],
  )
  const visibleArrangedProjects = useMemo(
    () => arrangedProjects.filter((proj) => !proj.is_archived),
    [arrangedProjects],
  )
  const sidebarProjects = useMemo(
    () =>
      arrangeProjects(visibleArrangedProjects, {
        savedOrder: settings?.project_order,
        sort: projectSort,
        pinned: pinnedProjectUids,
        scope: sidebarActivityScope,
        hideEmpty: sidebarHideEmptyProjects,
        excludePinned: projectSortExcludePinned,
      }),
    [
      visibleArrangedProjects,
      settings?.project_order,
      projectSort,
      pinnedProjectUids,
      sidebarActivityScope,
      sidebarHideEmptyProjects,
      projectSortExcludePinned,
    ],
  )
  const toggleProjectPinned = useCallback(
    (projectUid: string) =>
      patchSettings.mutate({
        top_pinned_projects: pinnedProjectUids.includes(projectUid)
          ? pinnedProjectUids.filter((uid) => uid !== projectUid)
          : [...pinnedProjectUids, projectUid],
      }),
    [patchSettings, pinnedProjectUids],
  )
  const toggleSubprojectPinned = useCallback(
    (projectUid: string, subprojectId: string) => {
      if (settings) {
        patchSettings.mutate({
          pinned_subprojects: togglePinnedSubproject(
            settings.pinned_subprojects,
            projectUid,
            subprojectId,
          ),
        })
      }
    },
    [patchSettings, settings],
  )
  const setProjectSort = useCallback(
    (sort: ProjectSort) => patchSettings.mutate({ project_sort: sort }),
    [patchSettings],
  )
  const setProjectSortExcludePinned = useCallback(
    (exclude: boolean) => patchSettings.mutate({ project_sort_exclude_pinned: exclude }),
    [patchSettings],
  )
  const setSidebarActivityScope = useCallback(
    (scope: SidebarActivityScope) => patchSettings.mutate({ sidebar_activity_scope: scope }),
    [patchSettings],
  )
  const setSidebarHideEmptyProjects = useCallback(
    (hide: boolean) => patchSettings.mutate({ sidebar_hide_empty_projects: hide }),
    [patchSettings],
  )
  const resetSidebarSortFilter = useCallback(
    () =>
      patchSettings.mutate({
        project_sort: "manual",
        project_sort_exclude_pinned: true,
        sidebar_activity_scope: "all",
        sidebar_hide_empty_projects: true,
      }),
    [patchSettings],
  )
  const sidebarCollapsed = settings?.sidebar_collapsed ?? false
  const collapsedProjectUids = useMemo(
    () => settings?.sidebar_collapsed_projects ?? [],
    [settings?.sidebar_collapsed_projects],
  )
  const toggleSidebarCollapsed = useCallback(() => {
    if (!settings) {
      return
    }
    patchSettings.mutate({ sidebar_collapsed: !sidebarCollapsed })
  }, [patchSettings, settings, sidebarCollapsed])
  const toggleProjectSubprojectsCollapsed = useCallback(
    (projectUid: string) => {
      if (!settings) {
        return
      }
      patchSettings.mutate({
        sidebar_collapsed_projects: collapsedProjectUids.includes(projectUid)
          ? collapsedProjectUids.filter((uid) => uid !== projectUid)
          : [...collapsedProjectUids, projectUid],
      })
    },
    [patchSettings, settings, collapsedProjectUids],
  )
  const setProjectsCollapsed = useCallback(
    (projectUids: string[], collapse: boolean) => {
      if (!settings) {
        return
      }
      patchSettings.mutate({
        sidebar_collapsed_projects: withProjectsCollapsed(
          collapsedProjectUids,
          projectUids,
          collapse,
        ),
      })
    },
    [patchSettings, settings, collapsedProjectUids],
  )
  const handleSetSidebarWidth = useCallback(
    (nextWidth: number | null) => {
      if (!settings) {
        return
      }
      patchSettings.mutate({ sidebar_width: nextWidth ?? undefined })
    },
    [patchSettings, settings],
  )
  const setProjectArchived = useSetProjectArchived()
  // Archived projects stay reachable from the Projects page and by direct links only.
  const visibleProjects = useMemo(() => projects.filter((proj) => !proj.is_archived), [projects])
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(null)
  const onboardingShownRef = useRef(false)
  const { data: appMeta } = useAppMeta()
  const { data: devBuild = false } = useIsDevBuild()
  const changelogQuery = useAppChangelog()
  const allReleases = useMemo(
    () => (changelogQuery.data ? parseChangelog(changelogQuery.data) : []),
    [changelogQuery.data],
  )
  const [whatsNewState, setWhatsNewState] = useState<{
    open: boolean
    mode: WhatsNewMode
    previousVersion: string | null
    releases: ChangelogRelease[]
  }>({ open: false, mode: "post-update", previousVersion: null, releases: [] })
  // Capture the on-disk `last_run_version` before `useStartupAgentsMdCheck` overwrites it.
  const [initialLastRun, setInitialLastRun] = useState<string | null>(null)
  const [whatsNewEvaluated, setWhatsNewEvaluated] = useState(false)
  const whatsNewSideEffectRef = useRef(false)

  if (settings && initialLastRun === null) {
    setInitialLastRun(settings.last_run_version)
  }

  useEffect(() => {
    if (shouldAutoOpenOnboarding(projectsLoaded, projects.length, onboardingShownRef.current)) {
      onboardingShownRef.current = true
      setOnboardingStep("projects")
    }
  }, [projectsLoaded, projects.length])

  useStartupAgentsMdCheck({
    projectsLoaded,
    projectCount: projects.length,
    onReview: () => setNav((prev) => selectSettingsRoute(prev, "setup")),
  })

  // Catch Up starts from the first launch that has it: older work isn't news.
  const { mutate: patchSettingsOnce } = patchSettings
  const catchUpNeedsStart = settings !== undefined && !settings.command_center_seen_at
  const catchUpStartTriedRef = useRef(false)
  useEffect(() => {
    // Once per launch, so that a save that fails isn't repeated forever.
    if (catchUpNeedsStart && !catchUpStartTriedRef.current) {
      catchUpStartTriedRef.current = true
      patchSettingsOnce({ command_center_seen_at: new Date().toISOString() })
    }
  }, [catchUpNeedsStart, patchSettingsOnce])

  const markWhatsNewSeen = useCallback(() => {
    if (!appMeta || !settings || settings.whats_new_seen_version === appMeta.version) {
      return
    }
    patchSettings.mutate({ whats_new_seen_version: appMeta.version })
  }, [appMeta, patchSettings, settings])

  const openWhatsNewHistory = useCallback(() => {
    const current = appMeta?.version ?? ""
    setWhatsNewState({
      open: true,
      mode: "history",
      previousVersion: null,
      releases: current ? releasesUpTo(allReleases, current) : allReleases,
    })
  }, [allReleases, appMeta])

  const closeWhatsNew = useCallback(() => {
    setWhatsNewState((prev) => ({ ...prev, open: false }))
    markWhatsNewSeen()
  }, [markWhatsNewSeen])

  const fuzenToast = useFuzenToast()
  const updaterRef = useRef<ReturnType<typeof useFuzenUpdater> | null>(null)
  const whatsNewAutoOpenRef = useRef(settings?.whats_new_auto_open ?? true)
  useEffect(() => {
    whatsNewAutoOpenRef.current = settings?.whats_new_auto_open ?? true
  }, [settings?.whats_new_auto_open])

  const updater = useFuzenUpdater({
    onPersistMode: async (mode) => {
      await saveUpdateMode(mode)
      patchSettings.mutate({ update_mode: mode })
    },
    onReadyToast: (readyToast) => {
      fuzenToast.show(readyToast)
    },
    onResultToast: (resultToast, result) => {
      if (result.outcome === "updated" && whatsNewAutoOpenRef.current) {
        return
      }
      fuzenToast.show(resultToast)
    },
    onOpenWhatsNew: openWhatsNewHistory,
  })
  useEffect(() => {
    updaterRef.current = updater
  }, [updater])

  const safeApplyUpdate = useCallback(async () => {
    const current = updaterRef.current
    if (!current) return
    if (current.snapshot?.phase === "available") {
      await current.download()
    }
    await current.apply()
  }, [])

  const safeRepairInstall = useCallback(async () => {
    const current = updaterRef.current
    if (!current) return
    await current.repairInstallation()
  }, [])

  const safeSwitchToPortable = useCallback(async () => {
    const current = updaterRef.current
    if (!current) return
    await current.switchToPortable()
  }, [])

  const updaterContextValue = useMemo(
    () => ({
      controller: updater,
      openOffer: updater.openOffer,
      safeApplyUpdate,
      safeRepairInstall,
      safeSwitchToPortable,
    }),
    [updater, safeApplyUpdate, safeRepairInstall, safeSwitchToPortable],
  )

  const handleTitleBarUpdateClick = useCallback(() => {
    const phase = updater.snapshot?.phase
    if (phase === "ready") {
      void safeApplyUpdate()
      return
    }
    if (appMeta?.installStatus === "orphanedInstall" || (phase === "failed" && !updater.offerState)) {
      setNav((prev) => selectSettingsRoute(prev, "about"))
      return
    }
    updater.openOffer()
  }, [updater, safeApplyUpdate, appMeta?.installStatus, setNav])

  const [focusArrived, setFocusArrived] = useState(() => document.hasFocus())
  const deferWhatsNew = Boolean(updater.shouldDeferWhatsNew) && !focusArrived
  useEffect(() => {
    if (!deferWhatsNew) return
    const handleFocus = () => setFocusArrived(true)
    window.addEventListener("focus", handleFocus, { once: true })
    return () => window.removeEventListener("focus", handleFocus)
  }, [deferWhatsNew])

  const previewRequested =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("whatsnew")

  const startupDecision = useMemo(() => {
    if (
      deferWhatsNew ||
      !projectsLoaded ||
      !settings ||
      !appMeta ||
      !changelogQuery.isSuccess ||
      onboardingStep !== null
    ) {
      return null
    }
    if (previewRequested && allReleases.length > 0) {
      return {
        action: "open-modal" as const,
        previousVersion: allReleases[1]?.version ?? null,
        releases: allReleases,
      }
    }
    return evaluateWhatsNewStartup({
      currentVersion: appMeta.version,
      seenVersion: settings.whats_new_seen_version,
      lastRunVersion: initialLastRun ?? settings.last_run_version,
      autoOpen: settings.whats_new_auto_open,
      releases: allReleases,
    })
  }, [
    allReleases,
    appMeta,
    changelogQuery.isSuccess,
    deferWhatsNew,
    initialLastRun,
    onboardingStep,
    previewRequested,
    projectsLoaded,
    settings,
  ])

  if (!whatsNewEvaluated && startupDecision !== null) {
    setWhatsNewEvaluated(true)
    if (startupDecision.action === "open-modal") {
      setWhatsNewState({
        open: true,
        mode: "post-update",
        previousVersion: startupDecision.previousVersion,
        releases: startupDecision.releases,
      })
    }
  }

  useEffect(() => {
    if (!startupDecision || !appMeta || whatsNewSideEffectRef.current) {
      return
    }
    whatsNewSideEffectRef.current = true
    if (startupDecision.action === "seed-only") {
      patchSettings.mutate({ whats_new_seen_version: appMeta.version })
    } else if (startupDecision.action === "show-toast") {
      const { previousVersion, releases } = startupDecision
      pushToast({
        tone: "success",
        title: strings.whatsNew.updatedToastTitle(appMeta.version),
        message: strings.whatsNew.updatedToastBody(previousVersion),
        durationMs: 12000,
        target: whatsNewNotificationTarget(strings.whatsNew.openAction),
        action: {
          label: strings.whatsNew.openAction,
          onClick: () =>
            setWhatsNewState({
              open: true,
              mode: "post-update",
              previousVersion,
              releases,
            }),
        },
      })
    }
  }, [appMeta, patchSettings, pushToast, startupDecision])

  const hasUnseenChangelog = useMemo(() => {
    if (!appMeta || !settings) return false
    return hasUnseenWhatsNew({
      currentVersion: appMeta.version,
      seenVersion: settings.whats_new_seen_version,
      lastRunVersion: initialLastRun ?? settings.last_run_version,
      releases: allReleases,
    })
  }, [allReleases, appMeta, initialLastRun, settings])
  const { data: everyProjectTask = [] } = useTasks({ include_archived: true })
  const routeProjectUid =
    nav.route.kind === "project" || nav.route.kind === "project-settings"
      ? nav.route.projectUid
      : null
  const openTemplate = templateProjects.find((template) => template.uid === routeProjectUid)
  const { data: openTemplateTasks = NO_TASKS } = useTasks(
    { project_uid: openTemplate?.uid, include_archived: true },
    Boolean(openTemplate),
  )
  // On a template's board, links, mentions and shortcuts only know the template's own tasks.
  const allTasks = openTemplate ? openTemplateTasks : everyProjectTask
  const allTasksRef = useRef(allTasks)
  useEffect(() => {
    allTasksRef.current = allTasks
  }, [allTasks])

  const scanRoots = useScanWatchedRoots()

  const resolvedKeybinds = useMemo(() => resolveKeybinds(settings), [settings])
  const newTaskShortcutLabel = useMemo(
    () => formatNewTaskShortcutLabel(resolvedKeybinds),
    [resolvedKeybinds],
  )

  const copyTaskId = useCallback(
    (taskId: string) => {
      navigator.clipboard
        .writeText(taskId)
        .then(() =>
          pushToast({ tone: "success", title: strings.taskMenu.copiedIdTitle, message: taskId }),
        )
        .catch((error: unknown) => {
          pushToast({
            tone: "error",
            title: strings.taskMenu.copyFailedTitle,
            message: formatApiError(error),
          })
        })
    },
    [pushToast],
  )

  const openNewTaskRef = useRef<() => void>(() => {})
  const handleTrayNewTask = useCallback(() => openNewTaskRef.current(), [])

  useKomaEventSync(undefined, handleTrayNewTask)

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      void showMainWindow()
    })
    return () => window.cancelAnimationFrame(raf)
  }, [])

  const openCommandPalette = useCallback(() => {
    setPaletteSession((prev) => (prev === null ? 1 : prev + 1))
  }, [])

  const currentRouteSubproject = useMemo(() => {
    if (nav.route.kind !== "project") {
      return null
    }
    const { projectUid, subproject } = nav.route
    if (subproject) {
      const proj = boards.find((candidate) => candidate.uid === projectUid)
      const matched = findActiveSubproject(proj?.config, subproject)
      if (matched) {
        return matched.id
      }
    }
    return activeSubprojectForNewTask(nav.subprojectByProject?.[projectUid])
  }, [nav.route, nav.subprojectByProject, boards])

  const openNewTaskWithStatus = useCallback(
    (statusOverride: string | null, typeOverride?: string) => {
      setModalSession((prev) => ({
        id: (prev?.id ?? 0) + 1,
        statusOverride,
        typeOverride: typeOverride ?? null,
        projectUid: null,
        subproject: currentRouteSubproject,
      }))
    },
    [currentRouteSubproject],
  )

  const openNewTaskInProject = useCallback((projectUid: string, subprojectId?: string) => {
    setModalSession((prev) => ({
      id: (prev?.id ?? 0) + 1,
      statusOverride: null,
      typeOverride: null,
      projectUid,
      subproject: subprojectId ?? null,
    }))
  }, [])

  const openNewTask = useCallback(() => openNewTaskWithStatus(null), [openNewTaskWithStatus])
  useEffect(() => {
    openNewTaskRef.current = openNewTask
  }, [openNewTask])

  const followUpTemplateSetting = settings?.follow_up_template
  const newTaskLauncher = useMemo(
    () => {
      const inheritedForRecord = (record: TaskRecord) => {
        const project = boards.find((candidate) => candidate.uid === record.project_uid)
        const routeProjectUid = nav.route.kind === "project" ? nav.route.projectUid : null
        return {
          project,
          subproject: resolveInheritedSubproject(
            project?.config,
            record.task.subproject,
            routeProjectUid,
            record.project_uid,
            currentRouteSubproject,
          ),
        }
      }
      return {
        openFollowUp: (record: TaskRecord) => {
          const { project, subproject } = inheritedForRecord(record)
          setModalSession((prev) => ({
            id: (prev?.id ?? 0) + 1,
            statusOverride: null,
            typeOverride: null,
            projectUid: record.project_uid,
            parent: record.task.id,
            related: null,
            templateId: resolveFollowUpTemplateId(
              project?.config.follow_up_template,
              followUpTemplateSetting,
            ),
            subproject,
          }))
        },
        openRelated: (record: TaskRecord) => {
          const { subproject } = inheritedForRecord(record)
          setModalSession((prev) => ({
            id: (prev?.id ?? 0) + 1,
            statusOverride: null,
            typeOverride: null,
            projectUid: record.project_uid,
            parent: null,
            related: [record.task.id],
            templateId: null,
            subproject,
          }))
        },
        openCheckFollowUp: (request: CheckFollowUpRequest) => {
          const project = boards.find((candidate) => candidate.uid === request.projectUid)
          const wanted = new Set(request.taskIds.map((id) => id.toLowerCase()))
          const records = allTasks.filter(
            (record) =>
              record.project_uid === request.projectUid &&
              wanted.has(record.task.id.toLowerCase()),
          )
          setModalSession((prev) => ({
            id: (prev?.id ?? 0) + 1,
            statusOverride: null,
            typeOverride: null,
            projectUid: request.projectUid,
            ...followUpLinks(request.taskIds),
            templateId: resolveFollowUpTemplateId(
              project?.config.follow_up_template,
              followUpTemplateSetting,
            ),
            subproject: sharedSubproject(records),
            descriptionIntro: request.intro,
            onCreated: request.onCreated,
            onCancelled: request.onCancelled,
          }))
        },
      }
    },
    [allTasks, boards, followUpTemplateSetting, nav.route, currentRouteSubproject],
  )

  const focusSearch = useCallback(() => {
    setSearchFocusTrigger((prev) => prev + 1)
  }, [])

  const handleSelectTask = useCallback((record: TaskRecord) => {
    setDrawerTarget({ idOrAlias: record.task.id, projectUid: record.project_uid })
  }, [])

  const [runningCheck, setRunningCheck] = useState<{
    projectUid: string
    checkId: string
  } | null>(null)
  const checkActions = useMemo<CheckActions>(
    () => ({
      runCheck: (projectUid, checkId) => setRunningCheck({ projectUid, checkId }),
      editCheckTemplate: (templateId) => {
        setRunningCheck(null)
        setDrawerTarget(null)
        setNav((prev) => selectCheckTemplateRoute(prev, templateId))
      },
    }),
    [setNav],
  )

  const syncedActions = useMemo<SyncedActions>(
    () => ({
      editTemplate: (syncedTemplateId) => {
        setDrawerTarget(null)
        setNav((prev) => selectSyncedTemplateRoute(prev, { syncedTemplateId }))
      },
      shareTask: (record) => {
        setDrawerTarget(null)
        setNav((prev) =>
          selectSyncedTemplateRoute(prev, {
            shareTask: { taskId: record.task.id, projectUid: record.project_uid },
          }),
        )
      },
    }),
    [setNav],
  )

  const handleOpenTaskById = useCallback(
    (idOrAlias: string, projectUid: string | null) => {
      setDrawerTarget({ idOrAlias, projectUid })
    },
    [],
  )

  const handleMovedTask = useCallback(
    (result: MoveTaskResult, targetProjectUid: string) => {
      setDrawerTarget({ idOrAlias: result.new_id, projectUid: targetProjectUid })
    },
    [],
  )

  useEffect(() => {
    if (nav.route.kind === "project") {
      lastProjectUidRef.current = nav.route.projectUid
    }
  }, [nav.route])

  const templateUids = useMemo(
    () => templateProjects.map((template) => template.uid),
    [templateProjects],
  )
  const openProjectTab = useCallback(
    (tab: ProjectViewTab) => {
      setNav((prev) => {
        const targetUid =
          prev.route.kind === "project"
            ? prev.route.projectUid
            : lastProjectUidRef.current &&
                visibleArrangedProjects.some((p) => p.uid === lastProjectUidRef.current)
              ? lastProjectUidRef.current
              : (visibleArrangedProjects[0]?.uid ?? null)
        if (!targetUid) {
          return prev
        }
        const next =
          prev.route.kind === "project" && prev.route.projectUid === targetUid
            ? prev
            : selectProjectRoute(prev, targetUid)
        return selectProjectView(
          next,
          tab === "changelog" && templateUids.includes(targetUid) ? "board" : tab,
        )
      })
    },
    [setNav, visibleArrangedProjects, templateUids],
  )

  const openProjectAtSlot = useCallback(
    (index: number) => {
      const target = sidebarProjects[index]
      if (!target) {
        return
      }
      setNav((prev) => selectProjectRoute(prev, target.uid))
    },
    [setNav, sidebarProjects],
  )

  const shortcutHandlers = useMemo<ShortcutHandlers>(() => {
    const projectByUid = new Map(boards.map((p) => [p.uid, p]))
    const currentCard = () => getActiveTaskTarget(allTasks)

    return {
      "command-palette": openCommandPalette,
      "command-palette-quick": openCommandPalette,
      "new-task": openNewTask,
      "new-task-quick": openNewTask,
      "focus-search": focusSearch,
      "nav-command-center": () =>
        setNav((prev) => selectTopLevelRoute(prev, "command-center")),
      "nav-board": () => openProjectTab("board"),
      "nav-list": () => openProjectTab("list"),
      "nav-concerns": () => openProjectTab("concerns"),
      "nav-checks": () => openProjectTab("checks"),
      "nav-changelog": () => openProjectTab("changelog"),
      "nav-parked": () => openProjectTab("parked"),
      "nav-archive": () => openProjectTab("archive"),
      "nav-projects": () => setNav((prev) => selectTopLevelRoute(prev, "projects")),
      "nav-templates": () => setNav((prev) => selectTopLevelRoute(prev, "templates")),
      "nav-settings": () => setNav((prev) => selectSettingsRoute(prev)),
      "nav-project-1": () => openProjectAtSlot(0),
      "nav-project-2": () => openProjectAtSlot(1),
      "nav-project-3": () => openProjectAtSlot(2),
      "nav-project-4": () => openProjectAtSlot(3),
      "nav-project-5": () => openProjectAtSlot(4),
      "nav-project-6": () => openProjectAtSlot(5),
      "nav-project-7": () => openProjectAtSlot(6),
      "nav-project-8": () => openProjectAtSlot(7),
      "nav-project-9": () => openProjectAtSlot(8),
      "card-open": () => {
        const active = currentCard()
        if (active) {
          handleSelectTask(active.record)
        }
      },
      "card-mark-done": () => {
        const active = currentCard()
        if (!active) {
          return
        }
        const project = projectByUid.get(active.record.project_uid)
        const doneStatusId = project ? findStatusIdByGroup(project.config, "done") : null
        if (!doneStatusId || active.record.status_group === "done") {
          return
        }
        updateTask
          .mutateAsync({
            idOrAlias: active.record.task.id,
            projectUid: active.record.project_uid,
            input: { status: doneStatusId },
          })
          .catch((error: unknown) => {
            pushToast({
              tone: "error",
              title: strings.taskMenu.updateFailedTitle,
              message: formatApiError(error),
            })
          })
      },
      "card-move-to": () => {
        const active = currentCard()
        if (active) {
          setCardPopover({ kind: "move", record: active.record, anchor: active.anchor })
        }
      },
      "card-assign-type": () => {
        const active = currentCard()
        if (active) {
          setCardPopover({ kind: "type", record: active.record, anchor: active.anchor })
        }
      },
      "card-set-priority": () => {
        const active = currentCard()
        if (active) {
          setCardPopover({ kind: "priority", record: active.record, anchor: active.anchor })
        }
      },
      "card-copy-id": () => {
        const active = currentCard()
        if (!active) {
          return
        }
        copyTaskId(active.record.task.id)
      },
    }
  }, [
    allTasks,
    copyTaskId,
    focusSearch,
    handleSelectTask,
    openCommandPalette,
    openNewTask,
    openProjectAtSlot,
    openProjectTab,
    boards,
    pushToast,
    setNav,
    updateTask,
  ])

  const shortcutOptions = useMemo(
    () => ({
      modalOpen:
        paletteSession !== null ||
        modalSession !== null ||
        onboardingStep !== null ||
        cardPopover !== null,
      overlayOpen: drawerTarget !== null || notifDrawerOpen,
      hasCardTarget: () => {
        const active = getActiveTaskTarget(allTasks)
        return {
          hasTarget: active !== null,
          cardElement: active?.element ?? null,
        }
      },
    }),
    [allTasks, cardPopover, drawerTarget, modalSession, notifDrawerOpen, onboardingStep, paletteSession],
  )

  useGlobalShortcuts(shortcutHandlers, resolvedKeybinds, shortcutOptions)

  const { data: outstandingChecks = [] } = useOutstandingChecks()
  const waitingChecks = useMemo(() => waitingCountsByProject(outstandingChecks), [outstandingChecks])

  const totalReviewCount = useMemo(
    () => visibleProjects.reduce((sum, proj) => sum + proj.review_count, 0),
    [visibleProjects],
  )

  const handleArchiveProject = (project: ProjectSummary, archived: boolean) => {
    setProjectArchived.mutate(
      { projectUid: project.uid, archived },
      {
        onSuccess: () => {
          if (archived) {
            setNav((prev) =>
              prev.route.kind === "project" && prev.route.projectUid === project.uid
                ? selectTopLevelRoute(prev, "projects")
                : prev,
            )
          }
          pushToast({
            tone: archived ? "info" : "success",
            title: archived
              ? strings.projectsPage.archivedToastTitle
              : strings.projectsPage.restoredToastTitle,
            message: project.name,
            target: archived ? undefined : projectNotificationTarget(project.uid, project.name),
            action: archived
              ? {
                  label: strings.actions.undo,
                  onClick: () => handleArchiveProject(project, false),
                }
              : undefined,
          })
        },
        onError: (error) =>
          pushToast({
            tone: "error",
            title: archived
              ? strings.projectsPage.archiveFailedTitle
              : strings.projectsPage.restoreFailedTitle,
            message: formatApiError(error),
          }),
      },
    )
  }

  const handleSetSubprojectArchived = (
    projectUid: string,
    subprojectId: string,
    subprojectName: string,
    archived: boolean,
  ) => {
    const latestProject = projectsRef.current.find((candidate) => candidate.uid === projectUid)
    if (!latestProject) {
      return
    }
    const nextSubprojects = (latestProject.config.subprojects ?? []).map((sub) =>
      sub.id.toLowerCase() === subprojectId.toLowerCase()
        ? { ...sub, archived: archived ? true : undefined }
        : sub,
    )
    updateProjectConfig.mutate(
      {
        projectUid,
        config: { ...latestProject.config, subprojects: nextSubprojects },
      },
      {
        onSuccess: () => {
          if (archived) {
            setNav((prev) => clearDeletedSubproject(prev, projectUid, subprojectId))
          }
          pushToast({
            tone: archived ? "info" : "success",
            title: archived
              ? strings.subprojects.archivedToastTitle
              : strings.subprojects.unarchivedToastTitle,
            message: subprojectName,
            target: archived
              ? undefined
              : projectNotificationTarget(projectUid, subprojectName, subprojectId),
            action: archived
              ? {
                  label: strings.actions.undo,
                  onClick: () =>
                    handleSetSubprojectArchived(projectUid, subprojectId, subprojectName, false),
                }
              : undefined,
          })
        },
        onError: (error) =>
          pushToast({
            tone: "error",
            title: archived
              ? strings.subprojects.archiveFailedTitle
              : strings.subprojects.unarchiveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )
  }

  const route = nav.route
  const mainViewKey =
    route.kind === "project"
      ? `project:${route.projectUid}`
      : route.kind === "project-settings"
        ? `project-settings:${route.projectUid}`
        : route.kind
  const selectedProject =
    route.kind === "project"
      ? boards.find((proj) => proj.uid === route.projectUid) ?? null
      : null

  const { data: selectedProjectTasks = [] } = useTasks(
    {
      project_uid: selectedProject?.uid,
      include_archived: true,
    },
    Boolean(selectedProject),
  )
  const activeSubproject = useMemo(
    () =>
      route.kind === "project" && selectedProject && route.subproject
        ? (findActiveSubproject(selectedProject.config, route.subproject) ?? null)
        : null,
    [route, selectedProject],
  )
  const selectedFolderTasks = useMemo(
    () =>
      activeSubproject
        ? selectedProjectTasks.filter((rec) =>
            matchesSubprojectFilter(rec.task.subproject, activeSubproject.id),
          )
        : selectedProjectTasks,
    [selectedProjectTasks, activeSubproject],
  )
  const projectTabCounts = useMemo(
    () => computeProjectTabCounts(selectedFolderTasks),
    [selectedFolderTasks],
  )

  const settingsProject =
    route.kind === "project-settings"
      ? boards.find((proj) => proj.uid === route.projectUid) ?? null
      : null

  const projectHeaderLabel = selectedProject
    ? [
        selectedProject.config.is_template ? strings.views.templatesTitle : null,
        selectedProject.name,
        activeSubproject?.name,
      ]
        .filter(Boolean)
        .join(" / ")
    : null

  const contextTitle =
    route.kind === "command-center"
      ? strings.views.commandCenterTitle
      : route.kind === "templates"
        ? strings.views.templatesTitle
        : route.kind === "settings"
          ? strings.views.settingsTitle
          : route.kind === "projects"
            ? strings.projectsPage.title
            : route.kind === "global-settings"
              ? strings.globalSettings.title
              : route.kind === "project-settings"
              ? `${settingsProject?.name ?? strings.projectsPage.title} · ${strings.projectsPage.configure}`
              : projectHeaderLabel && route.kind === "project"
            ? `${projectHeaderLabel} · ${projectTabLabel(route.tab)}`
            : strings.views.commandCenterTitle

  useEffect(() => {
    document.title = `${appMeta?.name ?? strings.appName} — ${contextTitle}`
  }, [appMeta?.name, contextTitle])

  const handleReorderProjects = useCallback(
    (activeUid: string, overUid: string, scope: SidebarActivityScope = "all") => {
      if (
        !canMoveProjectPair(activeUid, overUid, {
          sort: projectSort,
          scope,
          pinned: pinnedProjectUids,
          excludePinned: projectSortExcludePinned,
        })
      ) {
        return
      }
      const nextOrder = moveProjectUid(
        projects.map((proj) => proj.uid),
        activeUid,
        overUid,
      )
      if (!nextOrder) {
        return
      }
      reorderProjects.mutate(nextOrder, {
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.projectOrder.reorderFailedTitle,
            message: formatApiError(error),
          }),
      })
    },
    [
      projects,
      reorderProjects,
      pushToast,
      projectSort,
      pinnedProjectUids,
      projectSortExcludePinned,
    ],
  )

  const handleReorderSubprojects = useCallback(
    (project: ProjectSummary, activeId: string, overId: string) => {
      if (
        !settings ||
        !canMoveProjectPair(activeId, overId, {
          sort: projectSort,
          pinned: settings.pinned_subprojects[project.uid] ?? [],
          excludePinned: projectSortExcludePinned,
        })
      ) {
        return
      }
      const nextOrder = moveSubproject(
        project,
        settings.subproject_order[project.uid],
        activeId,
        overId,
      )
      if (!nextOrder) {
        return
      }
      patchSettings.mutate(
        { subproject_order: { ...settings.subproject_order, [project.uid]: nextOrder } },
        {
          onError: (error) =>
            pushToast({
              tone: "error",
              title: strings.projectOrder.reorderSubprojectsFailedTitle,
              message: formatApiError(error),
            }),
        },
      )
    },
    [settings, patchSettings, pushToast, projectSort, projectSortExcludePinned],
  )

  const handleRescanProjects = useCallback(() => {
    void scanRoots
      .mutateAsync()
      .then(() => {
        pushToast({
          tone: "success",
          title: strings.notices.projectsRefreshedTitle,
          message: strings.notices.projectsRefreshedBody,
        })
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.sidebar.rescanProjects,
          message: String(error),
        })
      })
  }, [scanRoots, pushToast])

  const keepHistory = settings?.notification_keep_history ?? true

  const handleNotificationTarget = useCallback(
    (target: NotificationTarget | undefined | null) => {
      const parsed = parseNotificationTarget(target)
      if (!parsed) {
        return
      }
      if (parsed.kind === "project") {
        if (!projectsRef.current.some((proj) => proj.uid === parsed.projectUid)) {
          return
        }
        setNav((prev) =>
          parsed.subprojectId
            ? selectSubprojectRoute(prev, parsed.projectUid, parsed.subprojectId)
            : selectProjectRoute(prev, parsed.projectUid),
        )
        return
      }
      if (parsed.kind === "task") {
        const resolvedProjectUid =
          parsed.projectUid ??
          allTasksRef.current.find(
            (rec) => rec.task.id.toLowerCase() === parsed.taskId.toLowerCase(),
          )?.project_uid ??
          null
        if (
          resolvedProjectUid &&
          projectsRef.current.some((proj) => proj.uid === resolvedProjectUid)
        ) {
          setNav((prev) => selectProjectRoute(prev, resolvedProjectUid))
        }
        handleOpenTaskById(parsed.taskId, resolvedProjectUid)
        return
      }
      if (parsed.kind === "whats-new") {
        openWhatsNewHistory()
        return
      }
      if (parsed.kind === "settings") {
        setNav((prev) => selectSettingsRoute(prev, parsed.tab))
      }
    },
    [handleOpenTaskById, openWhatsNewHistory, setNav],
  )

  useEffect(() => {
    onRegisterNotificationTarget(handleNotificationTarget)
  }, [handleNotificationTarget, onRegisterNotificationTarget])

  const startupSignalsDrainedRef = useRef(false)
  useEffect(() => {
    if (!settings || startupSignalsDrainedRef.current) {
      return
    }
    startupSignalsDrainedRef.current = true
    void takePendingStartupSignals().then((signals) => {
      for (const signal of signals) {
        if (shouldNotifyWorkComplete(settings, signal.project_uid)) {
          recordMissed(buildWorkCycleToastInput(signal, false))
        }
      }
    })
  }, [recordMissed, settings])

  useEffect(() => {
    let active = true
    let cleanup = () => {}
    void subscribeKomaEvents({
      onWorkCycleNotify: (payload) => {
        pushToast(buildWorkCycleToastInput(payload.signal, payload.play_sound))
      },
      onWorkCycleMissed: (signal) => {
        recordMissed(buildWorkCycleToastInput(signal, false))
      },
      onPlayCompletionChime: () => {
        playCompletionChime()
      },
    }).then((unlisten) => {
      if (active) {
        cleanup = unlisten
      } else {
        unlisten()
      }
    })
    return () => {
      active = false
      cleanup()
    }
  }, [pushToast, recordMissed])

  useEffect(() => {
    const stopOpened = watchOpenedNotifications((target) => {
      handleNotificationTarget(target)
    })
    const stopMissed = watchMissedNotifications((notification) => {
      recordMissed({
        tone: notification.tone ?? "info",
        title: notification.title,
        message: notification.message,
        detail: notification.detail,
        cardStyle: notification.cardStyle,
        badge: notification.badge,
        chips: notification.chips,
        app: notification.app,
        target: notification.target,
      })
    })
    return () => {
      stopOpened()
      stopMissed()
    }
  }, [handleNotificationTarget, recordMissed])

  return (
    <TaskHoverProvider tasks={allTasks} projects={boards}>
      <UpdaterContext value={updaterContextValue}>
      <DoneGateHost />
      <CliHealthNotice />
      <NewTaskLauncherContext.Provider value={newTaskLauncher}>
      <CheckActionsContext.Provider value={checkActions}>
      <SyncedActionsContext.Provider value={syncedActions}>
      <div className="flex h-full flex-col">
        <WindowTitleBar
          contextTitle={
            route.kind === "project" && projectHeaderLabel ? projectHeaderLabel : contextTitle
          }
          sidebarCollapsed={sidebarCollapsed}
          newTaskShortcutLabel={newTaskShortcutLabel}
          themeMode={themeMode}
          viewSwitcher={
            route.kind === "project" && selectedProject
              ? {
                  label: projectHeaderLabel ?? selectedProject.name,
                  accentColor: getProjectColor(selectedProject.config),
                  tabs: PROJECT_VIEW_TABS.filter(
                    // A template has no versions.
                    (tab) => tab !== "changelog" || !selectedProject.config.is_template,
                  ).map((tab) => ({
                    id: tab,
                    label: projectTabLabel(tab),
                    badge:
                      tab === "checks" ? (
                        <WaitingChecksBadge count={waitingChecks.get(selectedProject.uid) ?? 0} />
                      ) : tab === "concerns" ? (
                        <TabCountBadge
                          count={projectTabCounts.concerns}
                          title={strings.projectTabs.badgeTitles.concerns}
                        />
                      ) : tab === "parked" ? (
                        <TabCountBadge
                          count={projectTabCounts.parked}
                          title={strings.projectTabs.badgeTitles.parked}
                        />
                      ) : tab === "archive" ? (
                        <TabCountBadge
                          count={projectTabCounts.archive}
                          title={strings.projectTabs.badgeTitles.archive}
                        />
                      ) : undefined,
                  })),
                  active: route.tab,
                  onSelect: (tab) => setNav((prev) => selectProjectView(prev, tab)),
                }
              : null
          }
          onToggleSidebar={toggleSidebarCollapsed}
          history={{
            canGoBack: canGoBack(nav),
            canGoForward: canGoForward(nav),
            onBack: navigateBack,
            onForward: navigateForward,
          }}
          onNewTask={openNewTask}
          onOpenSearch={openCommandPalette}
          onSetTheme={handleSetTheme}
          updater={{
            snapshot: updater.snapshot,
            onClick: handleTitleBarUpdateClick,
          }}
          notifications={
            keepHistory
              ? {
                  unreadCount: notifUnreadCount,
                  open: notifDrawerOpen,
                  onClick: () => setNotifDrawerOpen((open) => !open),
                }
              : undefined
          }
        />

        <div className="flex min-h-0 flex-1">
          <Sidebar
            collapsed={sidebarCollapsed}
            width={settings?.sidebar_width ?? null}
            onSetWidth={handleSetSidebarWidth}
            collapsedProjectUids={collapsedProjectUids}
            onToggleProjectSubprojects={toggleProjectSubprojectsCollapsed}
            onSetProjectsCollapsed={setProjectsCollapsed}
            route={nav.route}
            projects={sidebarProjects}
            totalProjectCount={visibleProjects.length}
            pinnedProjectUids={pinnedProjectUids}
            projectSort={projectSort}
            excludePinnedFromSort={projectSortExcludePinned}
            activityScope={sidebarActivityScope}
            hideEmptyProjects={sidebarHideEmptyProjects}
            onTogglePinned={toggleProjectPinned}
            onSetProjectSort={setProjectSort}
            onSetExcludePinnedFromSort={setProjectSortExcludePinned}
            onSetActivityScope={setSidebarActivityScope}
            onSetHideEmptyProjects={setSidebarHideEmptyProjects}
            onResetSortFilter={resetSidebarSortFilter}
            totalReviewCount={totalReviewCount}
            isRescanning={scanRoots.isPending}
            onSelectCommandCenter={() =>
              setNav((prev) => selectTopLevelRoute(prev, "command-center"))
            }
            onSelectProjects={() => setNav((prev) => selectTopLevelRoute(prev, "projects"))}
            onSelectGlobalSettings={() =>
              setNav((prev) => selectTopLevelRoute(prev, "global-settings"))
            }
            onSelectProject={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
            onSelectSubproject={(uid, subId) =>
              setNav((prev) => selectSubprojectRoute(prev, uid, subId))
            }
            onSelectTemplates={() => setNav((prev) => selectTopLevelRoute(prev, "templates"))}
            onSelectSettings={() => setNav((prev) => selectSettingsRoute(prev))}
            onRescanProjects={handleRescanProjects}
            onReorderProjects={(activeUid, overUid) =>
              handleReorderProjects(activeUid, overUid, sidebarActivityScope)
            }
            subprojectOrder={settings?.subproject_order ?? {}}
            pinnedSubprojects={settings?.pinned_subprojects ?? {}}
            onReorderSubprojects={handleReorderSubprojects}
            onToggleSubprojectPinned={toggleSubprojectPinned}
            onArchiveProject={(project) => handleArchiveProject(project, true)}
            onNewTaskInProject={openNewTaskInProject}
            onOpenProjectSettings={(uid, section) =>
              setNav((prev) => selectProjectSettingsRoute(prev, uid, section))
            }
            onArchiveSubproject={(project, subproject) =>
              handleSetSubprojectArchived(project.uid, subproject.id, subproject.name, true)
            }
            onDeleteSubproject={(project, subproject) =>
              setDeleteSubprojectTarget({ project, subproject })
            }
            onAddTemplateTasks={(project) => setTemplateDialog({ kind: "add", project })}
            onSaveAsTemplate={(project) => setTemplateDialog({ kind: "save", project })}
            isTemplateOpen={openTemplate !== undefined}
          />

          <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-xl border-t border-l border-line koma-content">
            <BackupConflictBanner
              onOpenSettings={() => setNav((prev) => selectSettingsRoute(prev, "about"))}
            />
            <motion.div key={mainViewKey} {...VIEW_ENTER_MOTION} className="min-h-0 flex-1">
              {route.kind === "project" && selectedProject ? (
                <ProjectWorkspace
                  project={selectedProject}
                  activeSubproject={activeSubproject}
                  activeTab={route.tab}
                  doneBoardDays={settings?.done_board_days ?? 14}
                  doneBoardLimit={settings?.done_board_limit ?? 15}
                  searchFocusTrigger={searchFocusTrigger}
                  focusCheckTarget={
                    focusCheckTarget?.projectUid === selectedProject.uid
                      ? { checkId: focusCheckTarget.checkId, nonce: focusCheckTarget.nonce }
                      : null
                  }
                  onReturnToParent={() =>
                    setNav((prev) => selectProjectRoute(prev, selectedProject.uid))
                  }
                  onSelectTab={(tab) => setNav((prev) => selectProjectView(prev, tab))}
                  onSelectTask={handleSelectTask}
                  onNewTaskInStatus={openNewTaskWithStatus}
                  onOpenProjectSettings={(uid) =>
                    setNav((prev) => selectProjectSettingsRoute(prev, uid))
                  }
                  onNewProjectFrom={(uid) => setNav((prev) => newFromTemplateRoute(prev, uid))}
                  subprojectFilter={nav.subprojectByProject?.[selectedProject.uid] ?? null}
                  onSubprojectFilterChange={(subId) =>
                    setNav((prev) => setSubprojectFilter(prev, selectedProject.uid, subId))
                  }
                />
              ) : route.kind === "templates" ? (
                <TemplatesView
                  key={
                    route.projectTemplateUid ??
                    route.syncedTemplateId ??
                    route.checkTemplateId ??
                    route.shareTask?.taskId ??
                    "templates"
                  }
                  projects={projects}
                  initialProjectTemplateUid={route.projectTemplateUid}
                  onOpenBoard={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
                  onOpenProjectSettings={(uid) =>
                    setNav((prev) => selectProjectSettingsRoute(prev, uid))
                  }
                  onNewProjectFrom={(uid) => setNav((prev) => newFromTemplateRoute(prev, uid))}
                  onSaveAsTemplate={(project) => setTemplateDialog({ kind: "save", project })}
                  onProjectTemplateDeleted={(uid) =>
                    setNavState((prev) => forgetProjectTemplate(prev, uid))
                  }
                  initialCheckTemplateId={route.checkTemplateId}
                  initialSyncedTemplateId={route.syncedTemplateId}
                  shareTask={route.shareTask}
                />
              ) : route.kind === "settings" ? (
                <SettingsView
                  activeTab={rawNav.settingsTab}
                  onSelectTab={(tab) => setNav((prev) => selectSettingsRoute(prev, tab))}
                  onOpenOnboarding={(step) => setOnboardingStep(step ?? "projects")}
                  onOpenWhatsNew={openWhatsNewHistory}
                  hasUnseenWhatsNew={hasUnseenChangelog}
                />
              ) : route.kind === "projects" ? (
                <ProjectsView
                  key={route.fromTemplate ?? "projects"}
                  fromTemplate={route.fromTemplate}
                  projects={arrangedProjects}
                  pinnedProjectUids={pinnedProjectUids}
                  projectSort={projectSort}
                  excludePinnedFromSort={projectSortExcludePinned}
                  onTogglePinned={toggleProjectPinned}
                  onSetProjectSort={setProjectSort}
                  onSetExcludePinnedFromSort={setProjectSortExcludePinned}
                  onOpenBoard={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
                  onNewTask={openNewTaskInProject}
                  onConfigure={(uid) => setNav((prev) => selectProjectSettingsRoute(prev, uid))}
                  onReorderProjects={(activeUid, overUid) =>
                    handleReorderProjects(activeUid, overUid, "all")
                  }
                  onSetArchived={handleArchiveProject}
                  onOpenGlobal={() => setNav((prev) => selectTopLevelRoute(prev, "global-settings"))}
                />
              ) : route.kind === "global-settings" ? (
                <GlobalSettingsView
                  onBack={() => setNav((prev) => selectTopLevelRoute(prev, "projects"))}
                />
              ) : route.kind === "project-settings" ? (
                <ProjectSettingsView
                  project={settingsProject}
                  section={route.section}
                  onBack={() =>
                    setNav((prev) =>
                      settingsProject?.config.is_template
                        ? selectProjectTemplateRoute(prev, settingsProject.uid)
                        : selectTopLevelRoute(prev, "projects"),
                    )
                  }
                  onSetSubprojectArchived={(project, subproject, archived) =>
                    handleSetSubprojectArchived(
                      project.uid,
                      subproject.id,
                      subproject.name,
                      archived,
                    )
                  }
                  onDeleteSubproject={(project, subproject) =>
                    setDeleteSubprojectTarget({ project, subproject })
                  }
                />
              ) : (
                <CommandCenterView
                  projects={visibleProjects}
                  tasks={allTasks}
                  searchFocusTrigger={searchFocusTrigger}
                  onSelectProject={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
                  onSelectTask={handleSelectTask}
                />
              )}
            </motion.div>
          </main>
        </div>

        <AnimatePresence>
          {paletteSession !== null ? (
            <CommandPalette
              key={paletteSession}
              projects={visibleProjects}
              allTasks={everyProjectTask}
              newTaskShortcut={resolvedKeybinds["new-task"] || resolvedKeybinds["new-task-quick"]}
              onClose={() => setPaletteSession(null)}
              onNewTask={openNewTask}
              onSelectCommandCenter={() =>
                setNav((prev) => selectTopLevelRoute(prev, "command-center"))
              }
              onSelectChangelog={() => openProjectTab("changelog")}
              onSelectTemplates={() => setNav((prev) => selectTopLevelRoute(prev, "templates"))}
              onSelectSettings={() => setNav((prev) => selectSettingsRoute(prev))}
              onRescanProjects={handleRescanProjects}
              onSelectProject={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
              onOpenTask={handleOpenTaskById}
              onCopyTaskId={copyTaskId}
            />
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {modalSession !== null ? (
            <NewTaskModal
              key={modalSession.id}
              projects={openTemplate ? [openTemplate] : visibleProjects}
              statusOverride={modalSession.statusOverride}
              typeOverride={modalSession.typeOverride}
              initialParent={modalSession.parent ?? null}
              initialRelated={modalSession.related ?? null}
              initialTemplateId={modalSession.templateId ?? null}
              initialSubproject={modalSession.subproject ?? null}
              descriptionIntro={modalSession.descriptionIntro ?? null}
              allTasks={allTasks}
              defaultProjectUid={
                modalSession.projectUid ??
                  (selectedProject && !selectedProject.is_archived ? selectedProject.uid : null) ??
                  visibleProjects[0]?.uid ??
                  null
              }
              onClose={() => {
                modalSession.onCancelled?.()
                setModalSession(null)
              }}
              onCreated={() => {
                modalSession.onCreated?.()
                setModalSession(null)
              }}
            />
          ) : null}
        </AnimatePresence>

        <DeferralPrompt />

        {runningCheck ? (
          <CheckRunnerHost
            key={`${runningCheck.projectUid}:${runningCheck.checkId}`}
            {...runningCheck}
            tasks={allTasks}
            onOpenTask={handleSelectTask}
            onClose={() => setRunningCheck(null)}
          />
        ) : null}

        <CardQuickActionHost
          popover={cardPopover}
          projects={boards}
          onClose={() => setCardPopover(null)}
        />

        <AnimatePresence>
          {onboardingStep ? (
            <OnboardingWizard
              key={onboardingStep}
              projects={visibleProjects}
              initialStep={onboardingStep}
              onClose={() => setOnboardingStep(null)}
            />
          ) : null}
        </AnimatePresence>

        {updater.offerOpen && updater.offerState ? (
          <WhatsNewModal
            open
            mode="offer"
            appName={appMeta?.name ?? "Koma"}
            appIcon={devBuild ? KOMA_DEV_ICON_SVG : KOMA_APP_ICON_SVG}
            repoUrl={KOMA_REPO_URL}
            currentVersion={appMeta?.version ?? ""}
            releases={updater.offerReleases}
            offer={updater.offerState}
            icons={changelogIcons}
            manageTooltips={false}
            onClose={updater.closeOffer}
            onOpenExternal={(url) => void openExternalUrl(url)}
            onInstallUpdate={() => {
              updater.closeOffer()
              void safeApplyUpdate()
            }}
            onCancelDownload={() => void updater.cancel()}
            onRetryUpdate={() => void updater.download()}
          />
        ) : (
          <WhatsNewModal
            open={whatsNewState.open}
            mode={whatsNewState.mode}
            appName={appMeta?.name ?? "Koma"}
            appIcon={devBuild ? KOMA_DEV_ICON_SVG : KOMA_APP_ICON_SVG}
            repoUrl={KOMA_REPO_URL}
            currentVersion={appMeta?.version ?? ""}
            previousVersion={whatsNewState.previousVersion}
            releases={whatsNewState.releases}
            icons={changelogIcons}
            manageTooltips={false}
            onClose={closeWhatsNew}
            onOpenHistory={openWhatsNewHistory}
            onOpenExternal={(url) => void openExternalUrl(url)}
          />
        )}

        <AnimatePresence>
          {templateDialog?.kind === "add" ? (
            <AddTemplateTasksDialog
              key={`add:${templateDialog.project.uid}`}
              project={templateDialog.project}
              onClose={() => setTemplateDialog(null)}
              onOpenTemplates={() => {
                setTemplateDialog(null)
                setNav((prev) => selectTopLevelRoute(prev, "templates"))
              }}
            />
          ) : templateDialog ? (
            <SaveAsTemplateDialog
              key={`save:${templateDialog.project.uid}`}
              project={templateDialog.project}
              onClose={() => setTemplateDialog(null)}
              onSaved={(template) => {
                setTemplateDialog(null)
                setNav((prev) => selectProjectTemplateRoute(prev, template.uid))
              }}
            />
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {deleteSubprojectTarget ? (
            <DeleteSubprojectDialog
              key={`delete-sub:${deleteSubprojectTarget.project.uid}:${deleteSubprojectTarget.subproject.id}`}
              project={deleteSubprojectTarget.project}
              subproject={deleteSubprojectTarget.subproject}
              onClose={() => setDeleteSubprojectTarget(null)}
              onDeleted={(result) => {
                const { project, subproject } = deleteSubprojectTarget
                setNavState((prev) => clearDeletedSubproject(prev, project.uid, subproject.id))
                if (result.tasks_deleted > 0 && drawerTarget) {
                  const openTask = allTasks.find(
                    (row) =>
                      row.project_uid === project.uid &&
                      row.task.id.toLowerCase() === drawerTarget.idOrAlias.toLowerCase(),
                  )
                  if (
                    openTask?.task.subproject?.toLowerCase() === subproject.id.toLowerCase() &&
                    (openTask.status_group !== "done" || result.tasks_reassigned === 0)
                  ) {
                    setDrawerTarget(null)
                  }
                }
              }}
            />
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {drawerTarget ? (
            <TaskDrawer
              key="task-drawer"
              isCovered={modalSession !== null}
              taskId={drawerTarget.idOrAlias}
              projectUid={drawerTarget.projectUid}
              projects={boards}
              allTasks={allTasks}
              onClose={() => setDrawerTarget(null)}
              onOpenTask={handleOpenTaskById}
              onOpenCheck={handleOpenCheck}
              onMovedTask={handleMovedTask}
              onDeletedTask={() => setDrawerTarget(null)}
            />
          ) : null}
        </AnimatePresence>
        {keepHistory ? (
          <NotificationHistoryDrawer
            open={notifDrawerOpen}
            entries={notifHistory}
            titleBarHeight="2.75rem"
            title={strings.notifications.bellLabel}
            onClose={() => setNotifDrawerOpen(false)}
            onSelect={(entry) => {
              markNotifRead(entry.id)
              handleNotificationTarget(entry.target)
              setNotifDrawerOpen(false)
            }}
            onRemove={removeNotifHistory}
            onMarkAllRead={markAllNotifsRead}
            onClearAll={clearNotifHistory}
          />
        ) : null}
      </div>
      </SyncedActionsContext.Provider>
      </CheckActionsContext.Provider>
      </NewTaskLauncherContext.Provider>
      </UpdaterContext>
    </TaskHoverProvider>
  )
}

export function App() {
  const notificationTargetHandlerRef = useRef<(target: NotificationTarget) => void>(() => {})
  const registerNotificationTarget = useCallback(
    (handler: (target: NotificationTarget) => void) => {
      notificationTargetHandlerRef.current = handler
    },
    [],
  )
  const handleSelectToastTarget = useCallback((target: NotificationTarget) => {
    notificationTargetHandlerRef.current(target)
  }, [])

  return (
    <NotificationProvider onSelectTarget={handleSelectToastTarget}>
      <KomaShell onRegisterNotificationTarget={registerNotificationTarget} />
    </NotificationProvider>
  )
}

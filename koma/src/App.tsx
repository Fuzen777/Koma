import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { formatApiError, previewAllAgentsMd, showMainWindow } from "./api"
import { agentsMdErrors, countOutdatedAgentsMd } from "./agentsMdStatus"
import type { MoveTaskResult } from "./bindings/MoveTaskResult"
import type { ProjectSort } from "./bindings/ProjectSort"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { ProjectSyncDirection } from "./bindings/ProjectSyncDirection"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { ThemeMode } from "./bindings/ThemeMode"
import type { WatchEvent } from "./bindings/WatchEvent"
import { setThemeMode, switchThemeMode } from "./colorScheme"
import { CommandPalette } from "./components/CommandPalette"
import { DeferralPrompt } from "./components/DeferralPrompt"
import { DivergenceBanner } from "./components/DivergenceBanner"
import { NewTaskModal } from "./components/NewTaskModal"
import { OnboardingWizard } from "./components/OnboardingWizard"
import { Sidebar } from "./components/Sidebar"
import { TaskDrawer } from "./components/TaskDrawer"
import { ProjectIcon } from "./components/ProjectIcon"
import { TaskHoverProvider } from "./components/TaskReference"
import { ToastProvider } from "./components/ToastStack"
import { WindowTitleBar } from "./components/WindowTitleBar"
import {
  canGoBack,
  canGoForward,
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
  selectTopLevelRoute,
  type NavigationState,
  type ProjectViewTab,
} from "./navigation"
import {
  useKomaEventSync,
  useProjectSyncStatus,
  useProjects,
  useReorderProjects,
  useSetProjectArchived,
  useScanWatchedRoots,
  useSettings,
  useTasks,
  usePatchSettings,
} from "./queries"
import { NewTaskLauncherContext, resolveFollowUpTemplateId } from "./newTaskLauncher"
import { shouldAutoOpenOnboarding, type OnboardingStep } from "./onboarding"
import { getProjectColor } from "./projectColor"
import { arrangeProjects, moveProjectUid, orderProjects } from "./projectOrder"
import {
  formatShortcutLabel,
  normalizeNewTaskShortcut,
  useGlobalShortcuts,
} from "./shortcuts"
import { strings } from "./strings"
import { useToast } from "./toast"
import { ArchiveView } from "./views/ArchiveView"
import { CommandCenterView } from "./views/CommandCenterView"
import { DivergenceModal } from "./views/DivergenceModal"
import { ParkedView } from "./views/ParkedView"
import { ProjectBoardView } from "./views/ProjectBoardView"
import { ProjectListView } from "./views/ProjectListView"
import { GlobalSettingsView } from "./views/GlobalSettingsView"
import { DoneGateHost } from "./components/DoneGateHost"
import { useGithubAutoSync } from "./githubSync"
import { ChecksView } from "./views/ChecksView"
import { ConcernsView } from "./views/ConcernsView"
import { ProjectSettingsView } from "./views/ProjectSettingsView"
import { ProjectsView } from "./views/ProjectsView"
import { SettingsView } from "./views/SettingsView"
import { TemplatesView } from "./views/TemplatesView"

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
    case "parked":
      return strings.projectTabs.parked
    case "archive":
      return strings.projectTabs.archive
  }
}

function ProjectWorkspace({
  project,
  activeTab,
  doneBoardDays,
  doneBoardLimit,
  searchFocusTrigger,
  onSelectTab,
  onSelectTask,
  onNewTaskInStatus,
  subprojectFilter,
  onSubprojectFilterChange,
}: {
  project: ProjectSummary
  activeTab: ProjectViewTab
  subprojectFilter: string | null
  onSubprojectFilterChange: (subprojectId: string | null) => void
  doneBoardDays: number
  doneBoardLimit: number
  searchFocusTrigger: number
  onSelectTab: (tab: ProjectViewTab) => void
  onSelectTask: (record: TaskRecord) => void
  onNewTaskInStatus: (statusId: string | null, typeId?: string) => void
}) {
  const { data: tasks = [] } = useTasks({
    project_uid: project.uid,
    include_archived: true,
  })
  const { data: syncStatus } = useProjectSyncStatus(project.uid)
  const [syncModalState, setSyncModalState] = useState<{
    open: boolean
    confirmDirection: ProjectSyncDirection | null
    session: number
  }>({ open: false, confirmDirection: null, session: 0 })
  /** Tasks the Custom board leaves out, shown alone in the List until cleared. */
  const [listOnly, setListOnly] = useState<{ projectUid: string; uids: string[] } | null>(null)
  const listOnlyUids = listOnly?.projectUid === project.uid ? listOnly.uids : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        style={
          getProjectColor(project.config)
            ? { boxShadow: `inset 0 2px 0 ${getProjectColor(project.config)}` }
            : undefined
        }
        className="flex shrink-0 flex-col gap-3 border-b border-line px-6 pt-5 pb-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <ProjectIcon config={project.config} className="size-5" />
              <h1 className="truncate text-xl font-semibold text-fg">{project.name}</h1>
              <span className="rounded bg-input px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
                {project.prefix}
              </span>
              {project.last_branch ? (
                <span className="rounded bg-input px-1.5 py-0.5 font-mono text-xs text-fg-muted">
                  {project.last_branch}
                </span>
              ) : null}
            </div>
            <p className="mt-1 truncate font-mono text-xs text-fg-muted">{project.path}</p>
          </div>

        </div>

        <DivergenceBanner
          project={project}
          syncStatus={syncStatus}
          onReview={() =>
            setSyncModalState((prev) => ({
              open: true,
              confirmDirection: null,
              session: prev.session + 1,
            }))
          }
          onRequestBulkSync={(direction) =>
            setSyncModalState((prev) => ({
              open: true,
              confirmDirection: direction,
              session: prev.session + 1,
            }))
          }
        />
      </div>

      {activeTab === "board" ? (
        <ProjectBoardView
          project={project}
          tasks={tasks}
          doneBoardDays={doneBoardDays}
          doneBoardLimit={doneBoardLimit}
          searchFocusTrigger={searchFocusTrigger}
          onOpenArchive={() => onSelectTab("archive")}
          onSelectTask={onSelectTask}
          onNewTaskInStatus={onNewTaskInStatus}
          onShowHiddenTasks={(uids) => {
            setListOnly({ projectUid: project.uid, uids })
            onSelectTab("list")
          }}
          subprojectFilter={subprojectFilter}
          onSubprojectFilterChange={onSubprojectFilterChange}
        />
      ) : activeTab === "list" ? (
        <ProjectListView
          project={project}
          tasks={tasks}
          subprojectFilter={subprojectFilter}
          onSubprojectFilterChange={onSubprojectFilterChange}
          searchFocusTrigger={searchFocusTrigger}
          onSelectTask={onSelectTask}
          onlyTaskUids={listOnlyUids}
          onClearOnlyTasks={() => setListOnly(null)}
        />
      ) : activeTab === "checks" ? (
        <ChecksView project={project} tasks={tasks} onSelectTask={onSelectTask} />
      ) : activeTab === "concerns" ? (
        <ConcernsView project={project} tasks={tasks} onSelectTask={onSelectTask} />
      ) : activeTab === "parked" ? (
        <ParkedView
          project={project}
          tasks={tasks}
          searchFocusTrigger={searchFocusTrigger}
          onSelectTask={onSelectTask}
        />
      ) : (
        <ArchiveView
          project={project}
          tasks={tasks}
          searchFocusTrigger={searchFocusTrigger}
          onSelectTask={onSelectTask}
        />
      )}

      {syncModalState.open ? (
        <DivergenceModal
          key={`${project.uid}:${syncModalState.session}`}
          project={project}
          initialConfirmDirection={syncModalState.confirmDirection}
          onClose={() =>
            setSyncModalState((prev) => ({
              ...prev,
              open: false,
              confirmDirection: null,
            }))
          }
        />
      ) : null}
    </div>
  )
}

function KomaShell() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [nav, setNavState] = useState(createInitialNavigationState)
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
    templateId?: string | null
    subproject?: string | null
  } | null>(null)
  const [paletteSession, setPaletteSession] = useState<number | null>(null)
  const [drawerTarget, setDrawerTarget] = useState<{
    idOrAlias: string
    projectUid: string | null
  } | null>(null)
  const { pushToast } = useToast()

  const { data: unorderedProjects = [], isSuccess: projectsLoaded } = useProjects()
  useGithubAutoSync(unorderedProjects)
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const themeMode = settings?.theme ?? "auto"

  useEffect(() => {
    setThemeMode(themeMode)
  }, [themeMode])

  const handleSetTheme = useCallback(
    (mode: ThemeMode) => {
      switchThemeMode(mode)
      patchSettings.mutate({ theme: mode })
    },
    [patchSettings],
  )
  const projects = useMemo(
    () => orderProjects(unorderedProjects, settings?.project_order),
    [unorderedProjects, settings?.project_order],
  )
  const reorderProjects = useReorderProjects()
  // The sidebar and the Projects page follow the chosen sort, with pinned projects on top;
  // pickers and search keep the manual order.
  const projectSort = settings?.project_sort ?? "manual"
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
      }),
    [unorderedProjects, settings?.project_order, projectSort, pinnedProjectUids],
  )
  const visibleArrangedProjects = useMemo(
    () => arrangedProjects.filter((proj) => !proj.is_archived),
    [arrangedProjects],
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
  const setProjectSort = useCallback(
    (sort: ProjectSort) => patchSettings.mutate({ project_sort: sort }),
    [patchSettings],
  )
  const setProjectArchived = useSetProjectArchived()
  // Archived projects stay reachable from the Projects page and by direct links only.
  const visibleProjects = useMemo(() => projects.filter((proj) => !proj.is_archived), [projects])
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(null)
  const onboardingShownRef = useRef(false)

  useEffect(() => {
    if (shouldAutoOpenOnboarding(projectsLoaded, projects.length, onboardingShownRef.current)) {
      onboardingShownRef.current = true
      setOnboardingStep("projects")
    }
  }, [projectsLoaded, projects.length])

  // Once per start, in the background: warn when a project's AGENTS.md is out of date.
  const agentsMdCheckedRef = useRef(false)
  useEffect(() => {
    if (!projectsLoaded || projects.length === 0 || agentsMdCheckedRef.current) {
      return
    }
    agentsMdCheckedRef.current = true
    void previewAllAgentsMd()
      .then((statuses) => {
        const errors = agentsMdErrors(statuses)
        if (errors.length > 0) {
          pushToast({ tone: "error", title: strings.agentsMd.checkFailedTitle, message: errors.join("\n") })
        }
        const outdated = countOutdatedAgentsMd(statuses)
        if (outdated > 0) {
          pushToast({
            tone: "warning",
            title: strings.agentsMd.outdatedToastTitle,
            message: `${outdated} ${
              outdated === 1 ? strings.agentsMd.outdatedOne : strings.agentsMd.outdatedMany
            }`,
            durationMs: 12000,
            action: {
              label: strings.agentsMd.review,
              onClick: () => setNav((prev) => selectTopLevelRoute(prev, "settings")),
            },
          })
        }
      })
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.agentsMd.checkFailedTitle,
          message: formatApiError(error),
        }),
      )
  }, [projectsLoaded, projects.length, pushToast, setNav])
  const { data: allTasks = [] } = useTasks({ include_archived: true })
  const scanRoots = useScanWatchedRoots()

  const newTaskShortcut = normalizeNewTaskShortcut(settings?.new_task_shortcut)
  const newTaskShortcutLabel = formatShortcutLabel(newTaskShortcut)

  const handleWatchEvent = useCallback(
    (event: WatchEvent) => {
      if (event.has_divergence) {
        pushToast({
          tone: "warning",
          title: strings.notices.divergenceDetectedTitle,
          message: strings.notices.divergenceDetectedBody,
        })
      }
    },
    [pushToast],
  )

  useKomaEventSync(handleWatchEvent)

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      void showMainWindow()
    })
    return () => window.cancelAnimationFrame(raf)
  }, [])

  const openCommandPalette = useCallback(() => {
    setPaletteSession((prev) => (prev === null ? 1 : prev + 1))
  }, [])

  const openNewTaskWithStatus = useCallback(
    (statusOverride: string | null, typeOverride?: string) => {
      setModalSession((prev) => ({
        id: (prev?.id ?? 0) + 1,
        statusOverride,
        typeOverride: typeOverride ?? null,
        projectUid: null,
      }))
    },
    [],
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

  const followUpTemplateSetting = settings?.follow_up_template
  const newTaskLauncher = useMemo(
    () => ({
      openFollowUp: (record: TaskRecord) => {
        const project = projects.find((candidate) => candidate.uid === record.project_uid)
        setModalSession((prev) => ({
          id: (prev?.id ?? 0) + 1,
          statusOverride: null,
          typeOverride: null,
          projectUid: record.project_uid,
          parent: record.task.id,
          templateId: resolveFollowUpTemplateId(
            project?.config.follow_up_template,
            followUpTemplateSetting,
          ),
        }))
      },
    }),
    [projects, followUpTemplateSetting],
  )

  const focusSearch = useCallback(() => {
    setSearchFocusTrigger((prev) => prev + 1)
  }, [])

  const handleSelectTask = useCallback((record: TaskRecord) => {
    setDrawerTarget({ idOrAlias: record.task.id, projectUid: record.project_uid })
  }, [])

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

  const shortcutHandlers = useMemo(
    () => ({
      "command-palette": openCommandPalette,
      "new-task": openNewTask,
      "focus-search": focusSearch,
    }),
    [openCommandPalette, openNewTask, focusSearch],
  )

  useGlobalShortcuts(shortcutHandlers, newTaskShortcut)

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

  const route = nav.route
  const selectedProject =
    route.kind === "project"
      ? projects.find((proj) => proj.uid === route.projectUid) ?? null
      : null

  const settingsProject =
    route.kind === "project-settings"
      ? projects.find((proj) => proj.uid === route.projectUid) ?? null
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
              : selectedProject
            ? `${selectedProject.name} · ${projectTabLabel(route.tab)}`
            : strings.views.commandCenterTitle

  useEffect(() => {
    document.title = `${strings.appName} — ${contextTitle}`
  }, [contextTitle])

  const handleReorderProjects = useCallback(
    (activeUid: string, overUid: string) => {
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
    [projects, reorderProjects, pushToast],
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

  return (
    <TaskHoverProvider tasks={allTasks} projects={projects}>
      <DoneGateHost />
      <NewTaskLauncherContext.Provider value={newTaskLauncher}>
      <div className="flex h-full flex-col">
        <WindowTitleBar
          contextTitle={
            route.kind === "project" && selectedProject ? selectedProject.name : contextTitle
          }
          sidebarCollapsed={sidebarCollapsed}
          newTaskShortcutLabel={newTaskShortcutLabel}
          themeMode={themeMode}
          viewSwitcher={
            route.kind === "project" && selectedProject
              ? {
                  label: selectedProject.name,
                  tabs: PROJECT_VIEW_TABS.map((tab) => ({ id: tab, label: projectTabLabel(tab) })),
                  active: route.tab,
                  onSelect: (tab) => setNav((prev) => selectProjectView(prev, tab)),
                }
              : null
          }
          onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
          history={{
            canGoBack: canGoBack(nav),
            canGoForward: canGoForward(nav),
            onBack: navigateBack,
            onForward: navigateForward,
          }}
          onNewTask={openNewTask}
          onOpenSearch={openCommandPalette}
          onSetTheme={handleSetTheme}
        />

        <div className="flex min-h-0 flex-1">
          <Sidebar
            collapsed={sidebarCollapsed}
            route={nav.route}
            projects={visibleArrangedProjects}
            pinnedProjectUids={pinnedProjectUids}
            projectSort={projectSort}
            onTogglePinned={toggleProjectPinned}
            onSetProjectSort={setProjectSort}
            totalReviewCount={totalReviewCount}
            isRescanning={scanRoots.isPending}
            onOpenSearch={openCommandPalette}
            onSelectCommandCenter={() =>
              setNav((prev) => selectTopLevelRoute(prev, "command-center"))
            }
            onSelectProjects={() => setNav((prev) => selectTopLevelRoute(prev, "projects"))}
            onSelectProject={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
            subprojectByProject={nav.subprojectByProject}
            onSelectSubproject={(uid, subId) =>
              setNav((prev) => selectSubprojectRoute(prev, uid, subId))
            }
            onSelectTemplates={() => setNav((prev) => selectTopLevelRoute(prev, "templates"))}
            onSelectSettings={() => setNav((prev) => selectTopLevelRoute(prev, "settings"))}
            onRescanProjects={handleRescanProjects}
            onReorderProjects={handleReorderProjects}
            onArchiveProject={(project) => handleArchiveProject(project, true)}
            onNewTaskInProject={openNewTaskInProject}
            onOpenProjectSettings={(uid, section) =>
              setNav((prev) => selectProjectSettingsRoute(prev, uid, section))
            }
          />

          <main className="min-w-0 flex-1 overflow-hidden rounded-tl-xl border-t border-l border-line bg-surface">
            {route.kind === "project" && selectedProject ? (
              <ProjectWorkspace
                project={selectedProject}
                activeTab={route.tab}
                doneBoardDays={settings?.done_board_days ?? 14}
                doneBoardLimit={settings?.done_board_limit ?? 15}
                searchFocusTrigger={searchFocusTrigger}
                onSelectTab={(tab) => setNav((prev) => selectProjectView(prev, tab))}
                onSelectTask={handleSelectTask}
                onNewTaskInStatus={openNewTaskWithStatus}
                subprojectFilter={nav.subprojectByProject?.[selectedProject.uid] ?? null}
                onSubprojectFilterChange={(subId) =>
                  setNav((prev) => setSubprojectFilter(prev, selectedProject.uid, subId))
                }
              />
            ) : route.kind === "templates" ? (
              <TemplatesView projects={projects} />
            ) : route.kind === "settings" ? (
              <SettingsView onOpenOnboarding={(step) => setOnboardingStep(step ?? "projects")} />
            ) : route.kind === "projects" ? (
              <ProjectsView
                projects={arrangedProjects}
                pinnedProjectUids={pinnedProjectUids}
                projectSort={projectSort}
                onTogglePinned={toggleProjectPinned}
                onSetProjectSort={setProjectSort}
                onOpenBoard={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
                onNewTask={openNewTaskInProject}
                onConfigure={(uid) => setNav((prev) => selectProjectSettingsRoute(prev, uid))}
                onReorderProjects={handleReorderProjects}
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
                onBack={() => setNav((prev) => selectTopLevelRoute(prev, "projects"))}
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
          </main>
        </div>

        {paletteSession !== null ? (
          <CommandPalette
            key={paletteSession}
            projects={visibleProjects}
            allTasks={allTasks}
            newTaskShortcutLabel={newTaskShortcutLabel}
            onClose={() => setPaletteSession(null)}
            onNewTask={openNewTask}
            onSelectCommandCenter={() =>
              setNav((prev) => selectTopLevelRoute(prev, "command-center"))
            }
            onSelectTemplates={() => setNav((prev) => selectTopLevelRoute(prev, "templates"))}
            onSelectSettings={() => setNav((prev) => selectTopLevelRoute(prev, "settings"))}
            onRescanProjects={handleRescanProjects}
            onSelectProject={(uid) => setNav((prev) => selectProjectRoute(prev, uid))}
            onOpenTask={handleOpenTaskById}
          />
        ) : null}

        {modalSession !== null ? (
          <NewTaskModal
            key={modalSession.id}
            projects={visibleProjects}
            statusOverride={modalSession.statusOverride}
            typeOverride={modalSession.typeOverride}
            initialParent={modalSession.parent ?? null}
            initialTemplateId={modalSession.templateId ?? null}
            initialSubproject={modalSession.subproject ?? null}
            allTasks={allTasks}
            defaultProjectUid={
              modalSession.projectUid ??
                (selectedProject && !selectedProject.is_archived ? selectedProject.uid : null) ??
                visibleProjects[0]?.uid ??
                null
            }
            onClose={() => setModalSession(null)}
            onCreated={() => setModalSession(null)}
          />
        ) : null}

        <DeferralPrompt />

        {onboardingStep ? (
        <OnboardingWizard
          key={onboardingStep}
          projects={visibleProjects}
          initialStep={onboardingStep}
          onClose={() => setOnboardingStep(null)}
        />
      ) : null}

      {drawerTarget ? (
          <TaskDrawer
            key={`${drawerTarget.projectUid ?? "any"}:${drawerTarget.idOrAlias}`}
            taskId={drawerTarget.idOrAlias}
            projectUid={drawerTarget.projectUid}
            projects={projects}
            allTasks={allTasks}
            onClose={() => setDrawerTarget(null)}
            onOpenTask={handleOpenTaskById}
            onMovedTask={handleMovedTask}
            onDeletedTask={() => setDrawerTarget(null)}
          />
        ) : null}
      </div>
      </NewTaskLauncherContext.Provider>
    </TaskHoverProvider>
  )
}

export function App() {
  return (
    <ToastProvider>
      <KomaShell />
    </ToastProvider>
  )
}

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  type LucideIcon,
  AlertTriangle,
  Archive,
  ArrowUpDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ImageUp,
  FileText,
  FolderOpen,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  PackagePlus,
  Palette,
  Pin,
  PinOff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from "lucide-react"
import { formatApiError, openProjectFolder } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { ProjectSort } from "../bindings/ProjectSort"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SidebarActivityScope } from "../bindings/SidebarActivityScope"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { COLLAPSE_MOTION, MOTION_SPRING } from "../motion"
import {
  activeSubprojectOf,
  isProjectActive,
  isProjectsSectionActive,
  type ProjectSettingsSection,
  type Route,
} from "../navigation"
import { strings } from "../strings"
import {
  hasVisibleSidebarSubprojects,
  sidebarProjectRowPaddingClass,
} from "../sidebarProjectAlignment"
import { formatSkillProjectCommand, formatSkillSubprojectCommand } from "../taskUtils"
import {
  useOutstandingChecks,
  useRescanFolderIcons,
  useSettings,
  useUpdateProjectConfig,
} from "../queries"
import { waitingCountsByProject } from "../checkRunActions"
import { AgentReadyBadge } from "./AgentReadyBadge"
import { AnimatedCount } from "./AnimatedCount"
import { WaitingChecksBadge } from "./WaitingChecksBadge"
import {
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_RESIZE_STEP,
  clampSidebarWidth,
  maxSidebarWidth,
  resolveSidebarWidth,
} from "../sidebarWidth"
import {
  getSidebarBadges,
  getSubprojectAgentReadyCounts,
  getSubprojectBadges,
  type SidebarBadge,
} from "../sidebarBadges"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"
import { arrangeSubprojects, canDragReorderProject } from "../projectOrder"
import { createProjectRowClicks } from "../projectRowClick"
import { PROJECT_SORT_OPTIONS } from "../projectSortOptions"
import { getSidebarCollapseTargets } from "../sidebarCollapse"
import { ContextMenu, type ContextMenuGroup } from "./ContextMenu"
import { ProjectIcon, SubprojectIcon } from "./ProjectIcon"
import { SidebarProjectFilterPopover } from "./SidebarProjectFilterPopover"
import {
  PROJECT_COLORS,
  getProjectColor,
  projectColorStyle,
  resolveProjectColor,
} from "../projectColor"
import { SortableList } from "./SortableList"
import { SubprojectDialog } from "./SubprojectDialog"

interface SidebarProps {
  collapsed: boolean
  width: number | null
  onSetWidth: (width: number | null) => void
  collapsedProjectUids: ReadonlyArray<string>
  onToggleProjectSubprojects: (projectUid: string) => void
  onSetProjectsCollapsed: (projectUids: string[], collapse: boolean) => void
  route: Route
  projects: ProjectSummary[]
  totalProjectCount: number
  totalReviewCount: number
  isRescanning: boolean
  onOpenSearch: () => void
  onSelectCommandCenter: () => void
  onSelectProjects: () => void
  onSelectGlobalSettings: () => void
  onSelectProject: (projectUid: string) => void
  onSelectSubproject: (projectUid: string, subprojectId: string) => void
  onSelectTemplates: () => void
  onSelectSettings: () => void
  onRescanProjects: () => void
  onReorderProjects: (activeUid: string, overUid: string) => void
  /** Projects kept at the top; a line separates them from the rest. */
  pinnedProjectUids: ReadonlyArray<string>
  projectSort: ProjectSort
  excludePinnedFromSort: boolean
  activityScope: SidebarActivityScope
  hideEmptyProjects: boolean
  onTogglePinned: (projectUid: string) => void
  /** Saved subproject order and pins, by project UID. */
  subprojectOrder: AppSettings["subproject_order"]
  pinnedSubprojects: AppSettings["pinned_subprojects"]
  onReorderSubprojects: (project: ProjectSummary, activeId: string, overId: string) => void
  onToggleSubprojectPinned: (projectUid: string, subprojectId: string) => void
  onSetProjectSort: (sort: ProjectSort) => void
  onSetExcludePinnedFromSort: (exclude: boolean) => void
  onSetActivityScope: (scope: SidebarActivityScope) => void
  onSetHideEmptyProjects: (hide: boolean) => void
  onResetSortFilter: () => void
  onArchiveProject: (project: ProjectSummary) => void
  onNewTaskInProject: (projectUid: string, subprojectId?: string) => void
  onOpenProjectSettings: (projectUid: string, section?: ProjectSettingsSection) => void
  onArchiveSubproject: (project: ProjectSummary, subproject: SubprojectDef) => void
  onDeleteSubproject: (project: ProjectSummary, subproject: SubprojectDef) => void
}

type MenuPoint = { x: number; y: number }

/** Count badges beside a project or subproject; Review stands out, the rest stay quiet. */
/** A top-level sidebar destination (Command Center, All Projects): icon, label, current marker. */
function SidebarNavItem({
  label,
  tooltip,
  icon: Icon,
  active,
  collapsed,
  onClick,
  onContextMenu,
  badge,
}: {
  label: string
  tooltip?: string
  icon: LucideIcon
  active: boolean
  collapsed: boolean
  onClick: () => void
  onContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>) => void
  badge?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-current={active ? "page" : undefined}
      title={tooltip ?? label}
      className={`relative flex h-8 items-center rounded-md text-xs font-medium transition-colors ${
        collapsed ? "justify-center px-0" : "justify-between px-2.5"
      } ${active ? "bg-active text-fg" : "text-fg-secondary hover:bg-input hover:text-fg"}`}
    >
      {active ? (
        <motion.span
          layoutId="sidebar-active-indicator"
          transition={MOTION_SPRING.settle}
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent"
        />
      ) : null}
      <span className="flex min-w-0 items-center gap-2">
        <Icon className={`size-4 shrink-0 ${active ? "text-fg" : "text-fg-muted"}`} aria-hidden="true" />
        {!collapsed ? <span className="truncate">{label}</span> : null}
      </span>
      {!collapsed ? badge : null}
    </button>
  )
}

function SidebarBadges({ badges }: { badges: SidebarBadge[] }) {
  return (
    <>
      {badges.map(({ group, count }) => (
        <span
          key={group}
          title={`${count} ${strings.sidebar.badgeTitles[group]}`}
          className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] leading-none font-medium ${
            group === "review"
              ? "bg-accent-fill text-on-accent"
              : "border border-line bg-input text-fg-secondary"
          }`}
        >
          <AnimatedCount value={count} />
        </span>
      ))}
    </>
  )
}

function SidebarSubprojectRow({
  project,
  subproject,
  isCurrent,
  draggable,
  badgeGroups,
  showAgentReadyBadge,
  roundFileIcons,
  onSelect,
  onOpenMenu,
}: {
  project: ProjectSummary
  subproject: SubprojectDef
  isCurrent: boolean
  draggable: boolean
  badgeGroups: AppSettings["sidebar_badge_groups"]
  showAgentReadyBadge: boolean
  roundFileIcons: boolean
  onSelect: () => void
  onOpenMenu: (point: MenuPoint) => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(subproject.id, !draggable)
  const projectColor = getProjectColor(project.config)
  return (
    <div {...rowProps} className="flex">
      <button
        {...handleProps}
        type="button"
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault()
          onOpenMenu({ x: event.clientX, y: event.clientY })
        }}
        aria-current={isCurrent ? "page" : undefined}
        title={subproject.folder ? `${subproject.name} — ${subproject.folder}` : subproject.name}
        style={isCurrent ? projectColorStyle(projectColor) : undefined}
        className={`relative flex h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2.5 text-xs transition-colors ${
          isCurrent
            ? projectColor
              ? "koma-project-sidebar-active font-medium text-fg"
              : "bg-active font-medium text-fg"
            : "text-fg-secondary hover:bg-input hover:text-fg"
        } ${isDragging ? "bg-input shadow-lg" : ""}`}
      >
        {isCurrent ? (
          <motion.span
            layoutId="sidebar-active-indicator"
            transition={MOTION_SPRING.settle}
            aria-hidden="true"
            style={projectColor ? { backgroundColor: projectColor } : undefined}
            className={`absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full ${
              projectColor ? "" : "bg-accent"
            }`}
          />
        ) : null}
        <span className="flex min-w-0 items-center gap-2">
          <SubprojectIcon
            projectUid={project.uid}
            subproject={subproject}
            className="size-3.5"
            slotClassName="size-[18px]"
            roundedFileIcon={roundFileIcons}
            muted={!isCurrent}
          />
          <span className="truncate">{subproject.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {showAgentReadyBadge ? (
            <AgentReadyBadge {...getSubprojectAgentReadyCounts(project, subproject.id)} />
          ) : null}
          <SidebarBadges badges={getSubprojectBadges(project, subproject.id, badgeGroups)} />
        </span>
      </button>
    </div>
  )
}

function SidebarProjectButton({
  project,
  subprojects,
  pinnedSubprojectIds,
  draggableSubprojectIds,
  active,
  activeSubproject,
  collapsed,
  reserveSubprojectSlot,
  draggable,
  subprojectsOpen,
  onToggleSubprojects,
  onSelect,
  onSelectSubproject,
  onOpenMenu,
  onOpenSubprojectMenu,
  onReorderSubprojects,
}: {
  project: ProjectSummary
  /** Active subprojects in the order to show them; empty while the sidebar is collapsed. */
  subprojects: SubprojectDef[]
  pinnedSubprojectIds: ReadonlyArray<string>
  draggableSubprojectIds: string[]
  active: boolean
  activeSubproject: string | null
  collapsed: boolean
  reserveSubprojectSlot: boolean
  draggable: boolean
  subprojectsOpen: boolean
  onToggleSubprojects: () => void
  onSelect: () => void
  onSelectSubproject: (subprojectId: string) => void
  onOpenMenu: (point: MenuPoint) => void
  onOpenSubprojectMenu: (subproject: SubprojectDef, point: MenuPoint) => void
  onReorderSubprojects: (activeId: string, overId: string) => void
}) {
  const { data: settings } = useSettings()
  const badgeGroups = settings?.sidebar_badge_groups ?? ["review"]
  const showAgentReadyBadge = settings?.sidebar_show_agent_ready_badge ?? true
  const roundFileIcons = settings?.sidebar_round_file_icons ?? true
  const { data: outstanding = [] } = useOutstandingChecks()
  const waitingChecks = waitingCountsByProject(outstanding).get(project.uid) ?? 0
  const { rowProps, handleProps, isDragging } = useSortableRow(project.uid, !draggable)
  const parentHighlighted = active || ((collapsed || !subprojectsOpen) && activeSubproject !== null)
  const projectColor = getProjectColor(project.config)
  const rowButtonRef = useRef<HTMLButtonElement | null>(null)
  const [rowClicks] = useState(createProjectRowClicks)

  // Pressing anywhere else opens the waiting project first, so clicks keep their order.
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && rowButtonRef.current?.contains(event.target))) {
        rowClicks.flush()
      }
    }
    window.addEventListener("pointerdown", handlePointerDown, true)
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true)
      rowClicks.cancel()
    }
  }, [rowClicks])

  return (
    <div {...rowProps} className="flex flex-col">
      <div className="group/project relative flex items-center">
        <button
          {...handleProps}
          ref={rowButtonRef}
          type="button"
          onClick={(event) =>
            rowClicks.click({
              clickCount: event.detail,
              isActive: active,
              hasSubprojects: subprojects.length > 0,
              open: onSelect,
              toggle: onToggleSubprojects,
            })
          }
          onContextMenu={(event) => {
            event.preventDefault()
            onOpenMenu({ x: event.clientX, y: event.clientY })
          }}
          aria-current={parentHighlighted ? "page" : undefined}
          title={`${project.name} (${project.prefix}) — ${project.path}`}
          style={parentHighlighted ? projectColorStyle(projectColor) : undefined}
          className={`relative flex h-9 min-w-0 flex-1 shrink-0 items-center rounded-md text-xs transition-colors ${sidebarProjectRowPaddingClass(
            collapsed,
            reserveSubprojectSlot || subprojects.length > 0,
          )} ${
            parentHighlighted
              ? projectColor
                ? "koma-project-sidebar-active font-medium text-fg"
                : "bg-active font-medium text-fg"
              : "text-fg-secondary hover:bg-input hover:text-fg"
          } ${isDragging ? "bg-input shadow-lg" : ""}`}
        >
          {parentHighlighted ? (
            <motion.span
              layoutId="sidebar-active-indicator"
              transition={MOTION_SPRING.settle}
              aria-hidden="true"
              style={projectColor ? { backgroundColor: projectColor } : undefined}
              className={`absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full ${
                projectColor ? "" : "bg-accent"
              }`}
            />
          ) : null}
          <span className="flex min-w-0 items-center gap-2">
            <ProjectIcon
              config={project.config}
              projectUid={project.uid}
              slotClassName="size-[22px]"
              roundedFileIcon={roundFileIcons}
              muted={!active && activeSubproject === null}
            />
            {!collapsed ? <span className="truncate">{project.name}</span> : null}
          </span>

          {!collapsed ? (
            <span className="flex shrink-0 items-center gap-1">
              {!project.path_exists ? (
                <span
                  title={strings.sidebar.missingFolderBadgeTitle}
                  className="flex items-center rounded border border-warning-border bg-warning-soft px-1 py-0.5 text-warning"
                >
                  <AlertTriangle className="size-2.5" aria-hidden="true" />
                </span>
              ) : null}
              <WaitingChecksBadge count={waitingChecks} />
              {showAgentReadyBadge ? (
                <AgentReadyBadge
                  ready={project.agent_ready_count}
                  unready={project.agent_unready_count}
                />
              ) : null}
              <SidebarBadges badges={getSidebarBadges(project, badgeGroups)} />
            </span>
          ) : null}
        </button>
        {subprojects.length > 0 ? (
          <button
            type="button"
            aria-expanded={subprojectsOpen}
            aria-label={
              subprojectsOpen ? strings.subprojects.hideList : strings.subprojects.showList
            }
            title={subprojectsOpen ? strings.subprojects.hideList : strings.subprojects.showList}
            onClick={onToggleSubprojects}
            className="absolute left-1 flex size-5 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <ChevronRight
              className={`size-3 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${subprojectsOpen ? "rotate-90" : ""}`}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {subprojectsOpen && subprojects.length > 0 ? (
          <motion.div
            key="subprojects"
            {...COLLAPSE_MOTION}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-0.5 py-0.5 pl-5">
              <SortableList
                itemIds={draggableSubprojectIds}
                withKeyboard={false}
                disabled={draggableSubprojectIds.length < 2}
                onReorder={onReorderSubprojects}
              >
                {subprojects.map((sub, index) => (
                  <Fragment key={sub.id}>
                    {index > 0 &&
                    pinnedSubprojectIds.includes(subprojects[index - 1].id) &&
                    !pinnedSubprojectIds.includes(sub.id) ? (
                      <div aria-hidden="true" className="mx-2 my-0.5 border-t border-line" />
                    ) : null}
                    <SidebarSubprojectRow
                      project={project}
                      subproject={sub}
                      isCurrent={activeSubproject?.toLowerCase() === sub.id.toLowerCase()}
                      draggable={
                        draggableSubprojectIds.length > 1 && draggableSubprojectIds.includes(sub.id)
                      }
                      badgeGroups={badgeGroups}
                      showAgentReadyBadge={showAgentReadyBadge}
                      roundFileIcons={roundFileIcons}
                      onSelect={() => onSelectSubproject(sub.id)}
                      onOpenMenu={(point) => onOpenSubprojectMenu(sub, point)}
                    />
                  </Fragment>
                ))}
              </SortableList>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export function Sidebar({
  collapsed,
  width,
  onSetWidth,
  collapsedProjectUids,
  onToggleProjectSubprojects,
  onSetProjectsCollapsed,
  route,
  projects,
  totalProjectCount,
  totalReviewCount,
  isRescanning,
  onOpenSearch,
  onSelectCommandCenter,
  onSelectProjects,
  onSelectGlobalSettings,
  onSelectProject,
  onSelectSubproject,
  onSelectTemplates,
  onSelectSettings,
  onRescanProjects,
  onReorderProjects,
  pinnedProjectUids,
  projectSort,
  excludePinnedFromSort,
  activityScope,
  hideEmptyProjects,
  onTogglePinned,
  subprojectOrder,
  pinnedSubprojects,
  onReorderSubprojects,
  onToggleSubprojectPinned,
  onSetProjectSort,
  onSetExcludePinnedFromSort,
  onSetActivityScope,
  onSetHideEmptyProjects,
  onResetSortFilter,
  onArchiveProject,
  onNewTaskInProject,
  onOpenProjectSettings,
  onArchiveSubproject,
  onDeleteSubproject,
}: SidebarProps) {
  const [projectMenu, setProjectMenu] = useState<{
    project: ProjectSummary
    /** Set when the menu was opened on one of the project's subprojects. */
    subproject: SubprojectDef | null
    x: number
    y: number
  } | null>(null)
  const [listMenu, setListMenu] = useState<MenuPoint | null>(null)
  const [subprojectDialog, setSubprojectDialog] = useState<{
    project: ProjectSummary
    subproject: SubprojectDef | null
  } | null>(null)
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(() =>
    typeof window !== "undefined" ? window.innerWidth : undefined,
  )
  const [previewWidth, setPreviewWidth] = useState<number | null>(null)
  const [isResizing, setIsResizing] = useState(false)
  const dragRef = useRef<{ startX: number; startWidth: number; lastWidth: number | null } | null>(
    null,
  )
  const updateProjectConfig = useUpdateProjectConfig()
  const rescanFolderIcons = useRescanFolderIcons()
  const { pushToast } = useToast()

  const setProjectColor = (project: ProjectSummary, nextColor: string | null) => {
    void updateProjectConfig
      .mutateAsync({
        projectUid: project.uid,
        config: { ...project.config, color: nextColor ?? undefined },
      })
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.projectMenu.colorSaveFailedTitle,
          message: formatApiError(error),
        }),
      )
  }

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  const effectiveWidth = resolveSidebarWidth(previewWidth ?? width, viewportWidth)
  const maxWidth = maxSidebarWidth(viewportWidth)

  const copyText = (text: string, copiedTitle: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => pushToast({ tone: "success", title: copiedTitle, message: text }))
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.projectMenu.copyFailedTitle,
          message: formatApiError(error),
        }),
      )
  }

  const revealProject = (project: ProjectSummary) => {
    openProjectFolder(project.uid).catch((error: unknown) =>
      pushToast({
        tone: "error",
        title: strings.projectMenu.revealFailedTitle,
        message: formatApiError(error),
      }),
    )
  }

  const projectMenuGroups = (project: ProjectSummary): ContextMenuGroup[] => [
    {
      id: "create",
      items: [
        {
          id: "new-task",
          label: strings.projectMenu.newTask,
          icon: <Plus className="size-3.5" aria-hidden="true" />,
          onSelect: () => onNewTaskInProject(project.uid),
        },
        {
          id: "new-subproject",
          label: strings.projectMenu.newSubproject,
          icon: <PackagePlus className="size-3.5" aria-hidden="true" />,
          onSelect: () => setSubprojectDialog({ project, subproject: null }),
        },
      ],
    },
    {
      id: "open",
      items: [
        {
          id: "pin",
          label: pinnedProjectUids.includes(project.uid)
            ? strings.projectMenu.unpin
            : strings.projectMenu.pinToTop,
          icon: pinnedProjectUids.includes(project.uid) ? (
            <PinOff className="size-3.5" aria-hidden="true" />
          ) : (
            <Pin className="size-3.5" aria-hidden="true" />
          ),
          onSelect: () => onTogglePinned(project.uid),
        },
        {
          id: "color",
          label: strings.projectMenu.color,
          icon: <Palette className="size-3.5" aria-hidden="true" />,
          submenu: [
            {
              id: "color-default",
              label: strings.projectMenu.defaultColor,
              icon: (
                <span
                  aria-hidden="true"
                  className="size-3 rounded-full border border-line-strong bg-surface"
                />
              ),
              isCurrent: !project.config.color,
              disabled: !project.config.color,
              onSelect: () => setProjectColor(project, null),
            },
            ...PROJECT_COLORS.map((hue) => {
              const isCurrent = project.config.color?.toLowerCase() === hue
              return {
                id: `color-${hue}`,
                label: strings.projectIdentity.colors[hue],
                icon: (
                  <span
                    aria-hidden="true"
                    className="size-3 rounded-full"
                    style={{ backgroundColor: resolveProjectColor(hue) ?? undefined }}
                  />
                ),
                isCurrent,
                disabled: isCurrent,
                onSelect: () => setProjectColor(project, hue),
              }
            }),
          ],
        },
        {
          id: "settings",
          label: strings.projectMenu.projectSettings,
          icon: <Settings className="size-3.5" aria-hidden="true" />,
          onSelect: () => onOpenProjectSettings(project.uid),
        },
        {
          id: "reveal",
          label: strings.projectMenu.revealInExplorer,
          icon: <FolderOpen className="size-3.5" aria-hidden="true" />,
          onSelect: () => revealProject(project),
        },
      ],
    },
    {
      id: "copy",
      items: [
        ...(project.config.icon
          ? []
          : [
              {
                id: "rescan-folder-icon",
                label: strings.projectMenu.rescanFolderIcon,
                icon: <ImageUp className="size-3.5" aria-hidden="true" />,
                onSelect: () => void rescanFolderIcons(project.uid),
              },
            ]),
        {
          id: "copy-path",
          label: strings.projectMenu.copyPath,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () => copyText(project.path, strings.projectMenu.copiedPathTitle),
        },
        {
          id: "copy-prefix",
          label: strings.projectMenu.copyPrefix,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () => copyText(project.prefix, strings.projectMenu.copiedPrefixTitle),
        },
      ],
    },
    {
      id: "agent-commands",
      items: [
        {
          id: "copy-grill-command",
          label: strings.projectMenu.copyGrillCommand,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () =>
            copyText(
              formatSkillProjectCommand("koma-grill", project.prefix),
              strings.projectMenu.copiedGrillCommandTitle,
            ),
        },
        {
          id: "copy-work-command",
          label: strings.projectMenu.copyWorkCommand,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () =>
            copyText(
              formatSkillProjectCommand("koma-work", project.prefix),
              strings.projectMenu.copiedWorkCommandTitle,
            ),
        },
        {
          id: "copy-cycle-command",
          label: strings.projectMenu.copyCycleCommand,
          icon: <Copy className="size-3.5" aria-hidden="true" />,
          onSelect: () =>
            copyText(
              formatSkillProjectCommand("koma-cycle", project.prefix),
              strings.projectMenu.copiedCycleCommandTitle,
            ),
        },
      ],
    },
    {
      id: "archive",
      items: [
        {
          id: "archive",
          label: strings.projectsPage.archiveProject,
          icon: <Archive className="size-3.5" aria-hidden="true" />,
          onSelect: () => onArchiveProject(project),
        },
      ],
    },
  ]

  const subprojectMenuGroups = (
    project: ProjectSummary,
    subproject: SubprojectDef,
  ): ContextMenuGroup[] => {
    const isPinned = (pinnedSubprojects[project.uid] ?? []).includes(subproject.id)
    return [
      {
        id: "subproject",
        items: [
          {
            id: "new-task",
            label: strings.projectMenu.newTask,
            icon: <Plus className="size-3.5" aria-hidden="true" />,
            onSelect: () => onNewTaskInProject(project.uid, subproject.id),
          },
          {
            id: "rename",
            label: strings.projectMenu.renameSubproject,
            icon: <Pencil className="size-3.5" aria-hidden="true" />,
            onSelect: () => setSubprojectDialog({ project, subproject }),
          },
          {
            id: "pin",
            label: isPinned ? strings.projectMenu.unpin : strings.projectMenu.pinToTop,
            icon: isPinned ? (
              <PinOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Pin className="size-3.5" aria-hidden="true" />
            ),
            onSelect: () => onToggleSubprojectPinned(project.uid, subproject.id),
          },
        ],
      },
      {
        id: "agent-commands",
        items: [
          {
            id: "copy-grill-command",
            label: strings.projectMenu.copyGrillCommand,
            icon: <Copy className="size-3.5" aria-hidden="true" />,
            onSelect: () =>
              copyText(
                formatSkillSubprojectCommand("koma-grill", project.prefix, subproject.name),
                strings.projectMenu.copiedGrillCommandTitle,
              ),
          },
          {
            id: "copy-work-command",
            label: strings.projectMenu.copyWorkCommand,
            icon: <Copy className="size-3.5" aria-hidden="true" />,
            onSelect: () =>
              copyText(
                formatSkillSubprojectCommand("koma-work", project.prefix, subproject.name),
                strings.projectMenu.copiedWorkCommandTitle,
              ),
          },
          {
            id: "copy-cycle-command",
            label: strings.projectMenu.copyCycleCommand,
            icon: <Copy className="size-3.5" aria-hidden="true" />,
            onSelect: () =>
              copyText(
                formatSkillSubprojectCommand("koma-cycle", project.prefix, subproject.name),
                strings.projectMenu.copiedCycleCommandTitle,
              ),
          },
        ],
      },
      {
        id: "settings",
        items: [
          {
            id: "settings",
            label: strings.projectMenu.subprojectSettings,
            icon: <Settings className="size-3.5" aria-hidden="true" />,
            onSelect: () => onOpenProjectSettings(project.uid, "subprojects"),
          },
        ],
      },
      {
        id: "delete",
        items: [
          {
            id: "archive-subproject",
            label: strings.projectMenu.archiveSubproject,
            icon: <Archive className="size-3.5" aria-hidden="true" />,
            onSelect: () => onArchiveSubproject(project, subproject),
          },
          {
            id: "delete-subproject",
            label: strings.projectMenu.deleteSubproject,
            icon: <Trash2 className="size-3.5" aria-hidden="true" />,
            danger: true,
            onSelect: () => onDeleteSubproject(project, subproject),
          },
        ],
      },
    ]
  }

  const collapseTargets = getSidebarCollapseTargets(projects, collapsedProjectUids)
  const listMenuGroups: ContextMenuGroup[] = [
    {
      id: "collapse",
      items: [
        {
          id: "expand-all",
          label: strings.sidebar.expandAll,
          icon: <ChevronsUpDown className="size-3.5" aria-hidden="true" />,
          disabled: collapsed || collapseTargets.toExpand.length === 0,
          onSelect: () => onSetProjectsCollapsed(collapseTargets.toExpand, false),
        },
        {
          id: "collapse-all",
          label: strings.sidebar.collapseAll,
          icon: <ChevronsDownUp className="size-3.5" aria-hidden="true" />,
          disabled: collapsed || collapseTargets.toCollapse.length === 0,
          onSelect: () => onSetProjectsCollapsed(collapseTargets.toCollapse, true),
        },
      ],
    },
    {
      id: "list",
      items: [
        {
          id: "sort-by",
          label: strings.projectSort.sortByHeading,
          icon: <ArrowUpDown className="size-3.5" aria-hidden="true" />,
          submenu: PROJECT_SORT_OPTIONS.map((option) => ({
            id: `sort-${option.value}`,
            label: option.label,
            isCurrent: option.value === projectSort,
            onSelect: () => onSetProjectSort(option.value),
          })),
        },
        {
          id: "rescan",
          label: strings.sidebar.rescanProjects,
          icon: <RefreshCw className="size-3.5" aria-hidden="true" />,
          disabled: isRescanning,
          onSelect: onRescanProjects,
        },
      ],
    },
    {
      id: "pages",
      items: [
        {
          id: "all-projects",
          label: strings.sidebar.allProjects,
          icon: <LayoutGrid className="size-3.5" aria-hidden="true" />,
          onSelect: onSelectProjects,
        },
        {
          id: "global-defaults",
          label: strings.globalSettings.headerButton,
          icon: <Globe className="size-3.5" aria-hidden="true" />,
          onSelect: onSelectGlobalSettings,
        },
      ],
    },
  ]

  /** Rows and buttons keep their own menus, and portaled popovers are not part of the list. */
  const openListMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target
    if (
      !(target instanceof Element) ||
      !event.currentTarget.contains(target) ||
      target.closest("button")
    ) {
      return
    }
    event.preventDefault()
    setListMenu({ x: event.clientX, y: event.clientY })
  }

  const isCommandCenter = route.kind === "command-center"
  const isTemplates = route.kind === "templates"
  const isSettings = route.kind === "settings"
  const isProjectsPage = isProjectsSectionActive(route)

  return (
    <aside
      aria-label={strings.appName}
      style={collapsed ? undefined : { width: `${effectiveWidth}px` }}
      className={`relative flex shrink-0 select-none flex-col justify-between pb-3 ${
        isResizing
          ? ""
          : "transition-[width] duration-[var(--motion-panel)] ease-[var(--ease-standard)] motion-reduce:transition-none"
      } ${collapsed ? "w-14 px-2" : "px-2.5"}`}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <button
          type="button"
          onClick={onOpenSearch}
          title={`${strings.sidebar.searchButton} (${strings.sidebar.searchShortcut})`}
          aria-label={strings.sidebar.searchButton}
          className={`flex h-8 items-center rounded-lg border border-line bg-input text-xs text-fg-secondary transition-colors hover:border-line-strong hover:bg-input-hover hover:text-fg ${
            collapsed ? "justify-center px-0" : "justify-between px-2.5"
          }`}
        >
          <span className="flex items-center gap-2">
            <Search className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
            {!collapsed ? <span>{strings.sidebar.searchButton}</span> : null}
          </span>
          {!collapsed ? (
            <kbd className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
              {strings.sidebar.searchShortcut}
            </kbd>
          ) : null}
        </button>

        <nav className="mt-1 flex flex-col gap-0.5">
          <SidebarNavItem
            label={strings.sidebar.commandCenter}
            icon={LayoutDashboard}
            active={isCommandCenter}
            collapsed={collapsed}
            onClick={onSelectCommandCenter}
            badge={
              totalReviewCount > 0 ? (
                <span
                  title={strings.sidebar.reviewBadgeTitle}
                  className="tabular-nums rounded-full bg-accent-fill px-1.5 py-0.5 text-[10px] leading-none font-medium text-on-accent"
                >
                  <AnimatedCount value={totalReviewCount} />
                </span>
              ) : null
            }
          />
          <SidebarNavItem
            label={strings.sidebar.allProjects}
            tooltip={strings.sidebar.allProjectsTooltip}
            icon={LayoutGrid}
            active={isProjectsPage}
            collapsed={collapsed}
            onClick={onSelectProjects}
            onContextMenu={(event) => {
              event.preventDefault()
              onSelectGlobalSettings()
            }}
          />
        </nav>

        <div className="mt-3 flex min-h-0 flex-1 flex-col" onContextMenu={openListMenu}>
          {!collapsed ? (
            <div className="mb-1 flex items-center justify-between gap-1">
              <h2 className="flex h-6 min-w-0 flex-1 items-center px-2 text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
                {strings.sidebar.projectsHeading}
              </h2>
              <SidebarProjectFilterPopover
                projectSort={projectSort}
                excludePinned={excludePinnedFromSort}
                activityScope={activityScope}
                hideEmptyProjects={hideEmptyProjects}
                onSetProjectSort={onSetProjectSort}
                onSetExcludePinned={onSetExcludePinnedFromSort}
                onSetActivityScope={onSetActivityScope}
                onSetHideEmptyProjects={onSetHideEmptyProjects}
                onReset={onResetSortFilter}
              />
              <button
                type="button"
                onClick={onRescanProjects}
                disabled={isRescanning}
                aria-label={strings.sidebar.rescanProjects}
                title={strings.sidebar.rescanProjects}
                className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
              >
                <RefreshCw
                  className={`size-3.5 ${isRescanning ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          ) : null}

          <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {projects.length === 0 && !collapsed ? (
              totalProjectCount === 0 ? (
                <p className="px-2 py-2 text-xs text-fg-muted">{strings.sidebar.noProjects}</p>
              ) : (
                <div className="flex flex-col items-start gap-2 px-2 py-3">
                  <p className="text-xs text-fg-muted">
                    {activityScope === "open"
                      ? strings.sidebar.noMatchingOpenProjects
                      : strings.sidebar.noMatchingProjects(
                          strings.projectSort.scopes[activityScope],
                        )}
                  </p>
                  <button
                    type="button"
                    onClick={onResetSortFilter}
                    className="rounded-md border border-line bg-input px-2 py-1 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  >
                    {strings.sidebar.resetProjectFilter}
                  </button>
                </div>
              )
            ) : null}

            {(() => {
              const reserveSubprojectSlot = !collapsed && hasVisibleSidebarSubprojects(projects)
              const draggableProjectIds = projects
                .filter((project) =>
                  canDragReorderProject(project.uid, {
                    sort: projectSort,
                    scope: activityScope,
                    pinned: pinnedProjectUids,
                    excludePinned: excludePinnedFromSort,
                  }),
                )
                .map((project) => project.uid)
              return (
                <SortableList
                  itemIds={draggableProjectIds}
                  withKeyboard={false}
                  disabled={draggableProjectIds.length < 2}
                  onReorder={onReorderProjects}
                >
                  {projects.map((project, index) => {
                    const subprojectSort = {
                      sort: projectSort,
                      pinned: pinnedSubprojects[project.uid] ?? [],
                      excludePinned: excludePinnedFromSort,
                    }
                    const subprojects = collapsed
                      ? []
                      : arrangeSubprojects(project, {
                          ...subprojectSort,
                          savedOrder: subprojectOrder[project.uid],
                        })
                    return (
                      <Fragment key={project.uid}>
                        {index > 0 &&
                        pinnedProjectUids.includes(projects[index - 1].uid) &&
                        !pinnedProjectUids.includes(project.uid) ? (
                          <div aria-hidden="true" className="mx-2 my-1 border-t border-line" />
                        ) : null}
                        <SidebarProjectButton
                          key={project.uid}
                          project={project}
                          subprojects={subprojects}
                          pinnedSubprojectIds={subprojectSort.pinned}
                          draggableSubprojectIds={subprojects
                            .filter((sub) => canDragReorderProject(sub.id, subprojectSort))
                            .map((sub) => sub.id)}
                          onReorderSubprojects={(activeId, overId) =>
                            onReorderSubprojects(project, activeId, overId)
                          }
                          active={isProjectActive(route, project.uid)}
                          activeSubproject={activeSubprojectOf(route, project.uid)}
                          collapsed={collapsed}
                          reserveSubprojectSlot={reserveSubprojectSlot}
                          draggable={canDragReorderProject(project.uid, {
                            sort: projectSort,
                            scope: activityScope,
                            pinned: pinnedProjectUids,
                            excludePinned: excludePinnedFromSort,
                          })}
                          subprojectsOpen={!collapsedProjectUids.includes(project.uid)}
                          onToggleSubprojects={() => onToggleProjectSubprojects(project.uid)}
                          onSelect={() => onSelectProject(project.uid)}
                          onSelectSubproject={(subId) => onSelectSubproject(project.uid, subId)}
                          onOpenMenu={(point) =>
                            setProjectMenu({ project, subproject: null, ...point })
                          }
                          onOpenSubprojectMenu={(subproject, point) =>
                            setProjectMenu({ project, subproject, ...point })
                          }
                        />
                      </Fragment>
                    )
                  })}
                </SortableList>
              )
            })()}
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">
        <button
          type="button"
          onClick={onSelectTemplates}
          aria-current={isTemplates ? "page" : undefined}
          title={strings.sidebar.templates}
          className={`relative flex h-8 items-center rounded-md text-xs font-medium transition-colors ${
            collapsed ? "justify-center px-0" : "gap-2 px-2.5"
          } ${
            isTemplates
              ? "bg-active text-fg"
              : "text-fg-secondary hover:bg-input hover:text-fg"
          }`}
        >
          {isTemplates ? (
            <motion.span
              layoutId="sidebar-active-indicator"
              transition={MOTION_SPRING.settle}
              aria-hidden="true"
              className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent"
            />
          ) : null}
          <FileText
            className={`size-4 shrink-0 ${isTemplates ? "text-fg" : "text-fg-muted"}`}
            aria-hidden="true"
          />
          {!collapsed ? <span>{strings.sidebar.templates}</span> : null}
        </button>

        <button
          type="button"
          onClick={onSelectSettings}
          aria-current={isSettings ? "page" : undefined}
          title={strings.sidebar.settings}
          className={`relative flex h-8 items-center rounded-md text-xs font-medium transition-colors ${
            collapsed ? "justify-center px-0" : "gap-2 px-2.5"
          } ${
            isSettings
              ? "bg-active text-fg"
              : "text-fg-secondary hover:bg-input hover:text-fg"
          }`}
        >
          {isSettings ? (
            <motion.span
              layoutId="sidebar-active-indicator"
              transition={MOTION_SPRING.settle}
              aria-hidden="true"
              className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent"
            />
          ) : null}
          <Settings
            className={`size-4 shrink-0 ${isSettings ? "text-fg" : "text-fg-muted"}`}
            aria-hidden="true"
          />
          {!collapsed ? <span>{strings.sidebar.settings}</span> : null}
        </button>
      </div>

      <AnimatePresence>
        {projectMenu ? (
          <ContextMenu
            key="sidebar-project-menu"
            x={projectMenu.x}
            y={projectMenu.y}
            onClose={() => setProjectMenu(null)}
            groups={
              projectMenu.subproject
                ? subprojectMenuGroups(projectMenu.project, projectMenu.subproject)
                : projectMenuGroups(projectMenu.project)
            }
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {listMenu ? (
          <ContextMenu
            key="sidebar-list-menu"
            x={listMenu.x}
            y={listMenu.y}
            onClose={() => setListMenu(null)}
            groups={listMenuGroups}
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {subprojectDialog ? (
          <SubprojectDialog
            key={subprojectDialog.subproject?.id ?? `new:${subprojectDialog.project.uid}`}
            project={subprojectDialog.project}
            subproject={subprojectDialog.subproject}
            onClose={() => setSubprojectDialog(null)}
            onSaved={(saved) => {
              if (!subprojectDialog.subproject) {
                onSelectSubproject(subprojectDialog.project.uid, saved.id)
              }
            }}
          />
        ) : null}
      </AnimatePresence>

      {!collapsed ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={strings.sidebar.resize}
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={maxWidth}
          aria-valuenow={effectiveWidth}
          title={strings.sidebar.resize}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return
            }
            event.preventDefault()
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            dragRef.current = {
              startX: event.clientX,
              startWidth: effectiveWidth,
              lastWidth: null,
            }
            setIsResizing(true)
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current
            if (!drag) {
              return
            }
            const nextWidth = clampSidebarWidth(
              drag.startWidth + event.clientX - drag.startX,
              viewportWidth,
            )
            drag.lastWidth = nextWidth
            setPreviewWidth(nextWidth)
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current
            dragRef.current = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
            setIsResizing(false)
            setPreviewWidth(null)
            if (drag?.lastWidth != null) {
              onSetWidth(drag.lastWidth)
            }
          }}
          onPointerCancel={() => {
            dragRef.current = null
            setIsResizing(false)
            setPreviewWidth(null)
          }}
          onDoubleClick={() => {
            setPreviewWidth(null)
            onSetWidth(null)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault()
              const step = event.key === "ArrowRight" ? SIDEBAR_RESIZE_STEP : -SIDEBAR_RESIZE_STEP
              onSetWidth(clampSidebarWidth(effectiveWidth + step, viewportWidth))
            } else if (event.key === "Enter") {
              event.preventDefault()
              onSetWidth(null)
            }
          }}
          className="group absolute inset-y-0 -right-1.5 z-20 flex w-3 cursor-col-resize touch-none justify-center outline-none"
        >
          <span
            aria-hidden="true"
            className={`my-3 w-0.5 rounded-full transition-colors ${
              isResizing
                ? "bg-accent-fill"
                : "bg-transparent group-hover:bg-line-strong group-focus-visible:bg-accent-fill"
            }`}
          />
        </div>
      ) : null}
    </aside>
  )
}

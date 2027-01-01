export type ProjectViewTab =
  | "board"
  | "list"
  | "concerns"
  | "checks"
  | "changelog"
  | "parked"
  | "archive"

/** A section of a project's settings page that a route can scroll to. */
export type ProjectSettingsSection = "subprojects"

export const SETTINGS_TABS = [
  "general",
  "appearance",
  "notifications",
  "shortcuts",
  "setup",
  "about",
] as const

export type SettingsTab = (typeof SETTINGS_TABS)[number]

export type Route =
  | { kind: "command-center" }
  | { kind: "project"; projectUid: string; tab: ProjectViewTab; subproject?: string }
  /** `fromTemplate` opens Add Project on that project template. */
  | { kind: "projects"; fromTemplate?: string }
  | { kind: "global-settings" }
  | { kind: "project-settings"; projectUid: string; section?: ProjectSettingsSection }
  | {
      kind: "templates"
      checkTemplateId?: string
      syncedTemplateId?: string
      /** UID of a project template. */
      projectTemplateUid?: string
      /** Starts a synced template from this task. */
      shareTask?: { taskId: string; projectUid: string }
    }
  | { kind: "settings" }

export const PROJECT_VIEW_TABS: ReadonlyArray<ProjectViewTab> = [
  "board",
  "list",
  "concerns",
  "checks",
  "changelog",
  "parked",
  "archive",
]

export interface NavigationState {
  route: Route
  tabByProject: Record<string, ProjectViewTab>
  /** Subproject each project's Board and List are filtered to (`none` = tasks without one). */
  subprojectByProject?: Record<string, string | null>
  /** Settings tab last used, kept until Koma restarts. */
  settingsTab: SettingsTab
  /** Pages visited this session, for Back and Forward. */
  history?: NavigationHistory
}

export interface NavigationHistory {
  back: Route[]
  forward: Route[]
}

/** How many pages Back can return through. */
export const HISTORY_LIMIT = 50

function sameRoute(a: Route, b: Route): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Applies a navigation and records it: when the page changes, the page left joins the Back list
 * and the Forward list is cleared, as in a browser.
 */
export function recordNavigation(prev: NavigationState, next: NavigationState): NavigationState {
  if (next === prev || sameRoute(prev.route, next.route)) {
    return next
  }
  const back = [...(prev.history?.back ?? []), prev.route].slice(-HISTORY_LIMIT)
  return { ...next, history: { back, forward: [] } }
}

export function canGoBack(state: NavigationState): boolean {
  return (state.history?.back.length ?? 0) > 0
}

export function canGoForward(state: NavigationState): boolean {
  return (state.history?.forward.length ?? 0) > 0
}

/** Returns to the previous page, keeping the current one for Forward. */
export function goBack(state: NavigationState): NavigationState {
  const back = state.history?.back ?? []
  const target = back.at(-1)
  if (!target) {
    return state
  }
  return {
    ...state,
    route: target,
    history: { back: back.slice(0, -1), forward: [state.route, ...(state.history?.forward ?? [])] },
  }
}

/** Goes to the page left by Back. */
export function goForward(state: NavigationState): NavigationState {
  const [target, ...forward] = state.history?.forward ?? []
  if (!target) {
    return state
  }
  return {
    ...state,
    route: target,
    history: { back: [...(state.history?.back ?? []), state.route], forward },
  }
}

export function createInitialNavigationState(): NavigationState {
  return {
    route: { kind: "command-center" },
    tabByProject: {},
    settingsTab: "general",
  }
}

export function setSubprojectFilter(
  state: NavigationState,
  projectUid: string,
  subprojectId: string | null,
): NavigationState {
  return {
    ...state,
    subprojectByProject: { ...state.subprojectByProject, [projectUid]: subprojectId },
  }
}

/** Opens one of a project's subproject folders, keeping the current tab when already inside the project. */
export function selectSubprojectRoute(
  state: NavigationState,
  projectUid: string,
  subprojectId: string,
): NavigationState {
  const tab =
    state.route.kind === "project" && state.route.projectUid === projectUid
      ? state.route.tab
      : (state.tabByProject[projectUid] ?? "board")
  return {
    ...state,
    route: { kind: "project", projectUid, tab, subproject: subprojectId },
    tabByProject: { ...state.tabByProject, [projectUid]: tab },
  }
}

export function selectProjectRoute(
  state: NavigationState,
  projectUid: string,
): NavigationState {
  const rememberedTab =
    state.route.kind === "project" && state.route.projectUid === projectUid
      ? state.route.tab
      : (state.tabByProject[projectUid] ?? "board")
  return {
    ...state,
    route: {
      kind: "project",
      projectUid,
      tab: rememberedTab,
    },
    subprojectByProject: { ...state.subprojectByProject, [projectUid]: null },
  }
}

export function selectProjectView(
  state: NavigationState,
  tab: ProjectViewTab,
): NavigationState {
  if (state.route.kind !== "project") {
    return state
  }
  const { projectUid, subproject } = state.route
  return {
    ...state,
    route: subproject
      ? {
          kind: "project",
          projectUid,
          tab,
          subproject,
        }
      : {
          kind: "project",
          projectUid,
          tab,
        },
    tabByProject: {
      ...state.tabByProject,
      [projectUid]: tab,
    },
  }
}

export function selectTopLevelRoute(
  state: NavigationState,
  kind: "command-center" | "projects" | "global-settings" | "templates",
): NavigationState {
  return {
    ...state,
    route: { kind },
  }
}

/** Opens the Templates tab on a check template. */
export function selectCheckTemplateRoute(
  state: NavigationState,
  checkTemplateId: string,
): NavigationState {
  return { ...state, route: { kind: "templates", checkTemplateId } }
}

/** Opens the Templates tab on a synced template, or on a new one that starts from a task. */
export function selectSyncedTemplateRoute(
  state: NavigationState,
  target: { syncedTemplateId: string } | { shareTask: { taskId: string; projectUid: string } },
): NavigationState {
  return { ...state, route: { kind: "templates", ...target } }
}

/** Opens the Templates tab on a project template. */
export function selectProjectTemplateRoute(
  state: NavigationState,
  projectTemplateUid: string,
): NavigationState {
  return { ...state, route: { kind: "templates", projectTemplateUid } }
}

/** Opens Add Project on the Projects page, starting from a project template. */
export function newFromTemplateRoute(state: NavigationState, fromTemplate: string): NavigationState {
  return { ...state, route: { kind: "projects", fromTemplate } }
}

/** Leaves the pages of a project template that was deleted, Back and Forward included. */
export function forgetProjectTemplate(state: NavigationState, uid: string): NavigationState {
  const isGone = (route: Route) =>
    ((route.kind === "project" || route.kind === "project-settings") && route.projectUid === uid) ||
    (route.kind === "projects" && route.fromTemplate === uid) ||
    (route.kind === "templates" && route.projectTemplateUid === uid)
  return {
    ...state,
    route: isGone(state.route) ? { kind: "templates" } : state.route,
    history: state.history && {
      back: state.history.back.filter((route) => !isGone(route)),
      forward: state.history.forward.filter((route) => !isGone(route)),
    },
  }
}

/** Opens Settings on `tab`, or on the tab last used. */
export function selectSettingsRoute(state: NavigationState, tab?: SettingsTab): NavigationState {
  return { ...state, route: { kind: "settings" }, settingsTab: tab ?? state.settingsTab }
}

/** Opens a project's settings, scrolled to `section` when one is given. */
export function selectProjectSettingsRoute(
  state: NavigationState,
  projectUid: string,
  section?: ProjectSettingsSection,
): NavigationState {
  return {
    ...state,
    route: section
      ? { kind: "project-settings", projectUid, section }
      : { kind: "project-settings", projectUid },
  }
}

/** The Projects page and a project's settings page both belong to the sidebar's Projects entry. */
export function isProjectsSectionActive(route: Route): boolean {
  return (
    route.kind === "projects" ||
    route.kind === "project-settings" ||
    route.kind === "global-settings"
  )
}

export function isProjectActive(route: Route, projectUid: string): boolean {
  return route.kind === "project" && route.projectUid === projectUid && !route.subproject
}

export function activeSubprojectOf(route: Route, projectUid: string): string | null {
  return route.kind === "project" && route.projectUid === projectUid
    ? (route.subproject ?? null)
    : null
}

function scrubDeletedSubprojectRoute(route: Route, projectUid: string, targetLower: string): Route {
  if (
    route.kind === "project" &&
    route.projectUid === projectUid &&
    route.subproject?.toLowerCase() === targetLower
  ) {
    return { kind: "project", projectUid: route.projectUid, tab: route.tab }
  }
  return route
}

/**
 * Strips a deleted subproject from the current route, remembered per-project filter, and
 * Back/Forward history. Returns the same state object when nothing matched.
 */
export function clearDeletedSubproject(
  state: NavigationState,
  projectUid: string,
  subprojectId: string,
): NavigationState {
  const targetLower = subprojectId.toLowerCase()
  const nextRoute = scrubDeletedSubprojectRoute(state.route, projectUid, targetLower)
  const currentFilter = state.subprojectByProject?.[projectUid]
  const clearFilter = currentFilter?.toLowerCase() === targetLower

  let historyChanged = false
  let nextHistory = state.history
  if (state.history) {
    const nextBack = state.history.back.map((entry) => {
      const scrubbed = scrubDeletedSubprojectRoute(entry, projectUid, targetLower)
      if (scrubbed !== entry) {
        historyChanged = true
      }
      return scrubbed
    })
    const nextForward = state.history.forward.map((entry) => {
      const scrubbed = scrubDeletedSubprojectRoute(entry, projectUid, targetLower)
      if (scrubbed !== entry) {
        historyChanged = true
      }
      return scrubbed
    })
    if (historyChanged) {
      nextHistory = { back: nextBack, forward: nextForward }
    }
  }

  if (nextRoute === state.route && !clearFilter && !historyChanged) {
    return state
  }

  return {
    ...state,
    route: nextRoute,
    subprojectByProject: clearFilter
      ? { ...state.subprojectByProject, [projectUid]: null }
      : state.subprojectByProject,
    history: nextHistory,
  }
}

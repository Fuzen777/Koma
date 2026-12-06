export type ProjectViewTab = "board" | "list" | "concerns" | "checks" | "parked" | "archive"

/** A section of a project's settings page that a route can scroll to. */
export type ProjectSettingsSection = "subprojects"

export type Route =
  | { kind: "command-center" }
  | { kind: "project"; projectUid: string; tab: ProjectViewTab }
  | { kind: "projects" }
  | { kind: "global-settings" }
  | { kind: "project-settings"; projectUid: string; section?: ProjectSettingsSection }
  | { kind: "templates" }
  | { kind: "settings" }

export const PROJECT_VIEW_TABS: ReadonlyArray<ProjectViewTab> = [
  "board",
  "list",
  "concerns",
  "checks",
  "parked",
  "archive",
]

export interface NavigationState {
  route: Route
  tabByProject: Record<string, ProjectViewTab>
  /** Subproject each project's Board and List are filtered to (`none` = tasks without one). */
  subprojectByProject?: Record<string, string | null>
}

export function createInitialNavigationState(): NavigationState {
  return {
    route: { kind: "command-center" },
    tabByProject: {},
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

/** Opens a project's board filtered to one subproject, as clicking it in the sidebar does. */
export function selectSubprojectRoute(
  state: NavigationState,
  projectUid: string,
  subprojectId: string,
): NavigationState {
  const filtered = setSubprojectFilter(state, projectUid, subprojectId)
  return {
    ...filtered,
    route: { kind: "project", projectUid, tab: "board" },
    tabByProject: { ...filtered.tabByProject, [projectUid]: "board" },
  }
}

export function selectProjectRoute(
  state: NavigationState,
  projectUid: string,
): NavigationState {
  const rememberedTab = state.tabByProject[projectUid] ?? "board"
  return {
    ...state,
    route: {
      kind: "project",
      projectUid,
      tab: rememberedTab,
    },
  }
}

export function selectProjectView(
  state: NavigationState,
  tab: ProjectViewTab,
): NavigationState {
  if (state.route.kind !== "project") {
    return state
  }
  const { projectUid } = state.route
  return {
    ...state,
    route: {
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
  kind: "command-center" | "projects" | "global-settings" | "templates" | "settings",
): NavigationState {
  return {
    ...state,
    route: { kind },
  }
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
  return route.kind === "project" && route.projectUid === projectUid
}

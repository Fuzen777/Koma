export type ProjectViewTab = "board" | "list" | "parked" | "archive"

export type Route =
  | { kind: "command-center" }
  | { kind: "project"; projectUid: string; tab: ProjectViewTab }
  | { kind: "projects" }
  | { kind: "project-settings"; projectUid: string }
  | { kind: "templates" }
  | { kind: "settings" }

export const PROJECT_VIEW_TABS: ReadonlyArray<ProjectViewTab> = [
  "board",
  "list",
  "parked",
  "archive",
]

export interface NavigationState {
  route: Route
  tabByProject: Record<string, ProjectViewTab>
}

export function createInitialNavigationState(): NavigationState {
  return {
    route: { kind: "command-center" },
    tabByProject: {},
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
  kind: "command-center" | "projects" | "templates" | "settings",
): NavigationState {
  return {
    ...state,
    route: { kind },
  }
}

export function selectProjectSettingsRoute(
  state: NavigationState,
  projectUid: string,
): NavigationState {
  return {
    ...state,
    route: { kind: "project-settings", projectUid },
  }
}

/** The Projects page and a project's settings page both belong to the sidebar's Projects entry. */
export function isProjectsSectionActive(route: Route): boolean {
  return route.kind === "projects" || route.kind === "project-settings"
}

export function isProjectActive(route: Route, projectUid: string): boolean {
  return route.kind === "project" && route.projectUid === projectUid
}

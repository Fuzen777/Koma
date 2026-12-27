import { describe, expect, it } from "vitest"
import {
  activeSubprojectOf,
  canGoBack,
  canGoForward,
  clearDeletedSubproject,
  createInitialNavigationState,
  goBack,
  goForward,
  recordNavigation,
  type NavigationState,
  isProjectActive,
  isProjectsSectionActive,
  selectProjectRoute,
  selectProjectSettingsRoute,
  selectProjectView,
  selectSettingsRoute,
  selectSubprojectRoute,
  selectTopLevelRoute,
  setSubprojectFilter,
} from "./navigation"

describe("navigation state", () => {
  it("remembers the last selected view tab per project", () => {
    let nav = createInitialNavigationState()
    expect(nav.route.kind).toBe("command-center")

    nav = selectProjectRoute(nav, "proj-a")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "board" })
    expect(isProjectActive(nav.route, "proj-a")).toBe(true)

    nav = selectProjectView(nav, "list")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "list" })

    nav = selectProjectRoute(nav, "proj-b")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-b", tab: "board" })

    nav = selectSettingsRoute(nav)
    expect(nav.route.kind).toBe("settings")
    expect(isProjectActive(nav.route, "proj-a")).toBe(false)

    nav = selectProjectRoute(nav, "proj-a")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "list" })
  })

  it("reopens Settings on the last tab, unless a link names one", () => {
    let nav = selectSettingsRoute(createInitialNavigationState())
    expect(nav.settingsTab).toBe("general")
    nav = selectSettingsRoute(nav, "about")
    nav = selectSettingsRoute(selectTopLevelRoute(nav, "projects"))
    expect(nav.route).toEqual({ kind: "settings" })
    expect(nav.settingsTab).toBe("about")
  })

  it("treats the Projects page and a project's settings as one sidebar section", () => {
    let nav = createInitialNavigationState()
    nav = selectTopLevelRoute(nav, "projects")
    expect(isProjectsSectionActive(nav.route)).toBe(true)

    nav = selectProjectSettingsRoute(nav, "proj-a")
    expect(nav.route).toEqual({ kind: "project-settings", projectUid: "proj-a" })
    expect(isProjectsSectionActive(nav.route)).toBe(true)
    expect(isProjectActive(nav.route, "proj-a")).toBe(false)
  })

  it("can open a project's settings at its Subprojects section", () => {
    const nav = selectProjectSettingsRoute(createInitialNavigationState(), "proj-a", "subprojects")
    expect(nav.route).toEqual({
      kind: "project-settings",
      projectUid: "proj-a",
      section: "subprojects",
    })
  })
})

describe("navigation history", () => {
  it("goes back and forward like a browser and forgets Forward on a new page", () => {
    const visit = (state: NavigationState, next: NavigationState) => recordNavigation(state, next)
    let nav = createInitialNavigationState()
    nav = visit(nav, selectProjectRoute(nav, "proj-a"))
    nav = visit(nav, selectSettingsRoute(nav))
    expect(canGoBack(nav)).toBe(true)
    expect(canGoForward(nav)).toBe(false)

    nav = goBack(nav)
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "board" })
    nav = goBack(nav)
    expect(nav.route.kind).toBe("command-center")
    expect(canGoBack(nav)).toBe(false)

    nav = goForward(nav)
    expect(nav.route.kind).toBe("project")
    expect(canGoForward(nav)).toBe(true)

    nav = visit(nav, selectTopLevelRoute(nav, "templates"))
    expect(canGoForward(nav)).toBe(false)
    expect(goBack(nav).route.kind).toBe("project")

    // Staying on the same page records nothing.
    const same = visit(nav, selectTopLevelRoute(nav, "templates"))
    expect(same.history?.back.length).toBe(nav.history?.back.length)
  })

  it("records subproject folder switches in history and preserves active tabs", () => {
    const visit = (state: NavigationState, next: NavigationState) => recordNavigation(state, next)
    let nav = createInitialNavigationState()
    nav = visit(nav, selectProjectRoute(nav, "proj-a"))
    nav = visit(nav, selectProjectView(nav, "concerns"))
    nav = visit(nav, selectSubprojectRoute(nav, "proj-a", "android"))
    expect(nav.route).toEqual({
      kind: "project",
      projectUid: "proj-a",
      tab: "concerns",
      subproject: "android",
    })
    expect(isProjectActive(nav.route, "proj-a")).toBe(false)
    expect(activeSubprojectOf(nav.route, "proj-a")).toBe("android")

    nav = visit(nav, selectSubprojectRoute(nav, "proj-a", "desktop"))
    nav = visit(nav, selectProjectRoute(nav, "proj-a"))
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "concerns" })
    expect(isProjectActive(nav.route, "proj-a")).toBe(true)

    nav = goBack(nav)
    expect(nav.route).toEqual({
      kind: "project",
      projectUid: "proj-a",
      tab: "concerns",
      subproject: "desktop",
    })
    nav = goBack(nav)
    expect(activeSubprojectOf(nav.route, "proj-a")).toBe("android")
    nav = goForward(nav)
    expect(activeSubprojectOf(nav.route, "proj-a")).toBe("desktop")
  })

  it("clears a deleted subproject from active route, filter, and history", () => {
    let nav = createInitialNavigationState()
    nav = recordNavigation(nav, selectSubprojectRoute(nav, "proj-a", "android"))
    nav = setSubprojectFilter(nav, "proj-a", "Android")
    nav = recordNavigation(nav, selectProjectView(nav, "list"))
    nav = recordNavigation(nav, selectProjectRoute(nav, "proj-b"))
    nav = goBack(nav)

    const unchanged = clearDeletedSubproject(nav, "proj-a", "other")
    expect(unchanged).toBe(nav)

    const cleared = clearDeletedSubproject(nav, "proj-a", "ANDROID")
    expect(cleared.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "list" })
    expect(cleared.subprojectByProject?.["proj-a"]).toBeNull()
    expect(cleared.history?.back).toEqual([
      { kind: "command-center" },
      { kind: "project", projectUid: "proj-a", tab: "board" },
    ])
    expect(cleared.history?.forward).toEqual([{ kind: "project", projectUid: "proj-b", tab: "board" }])
  })

  it("supports selecting and remembering the changelog project tab", () => {
    let nav = createInitialNavigationState()
    nav = recordNavigation(nav, selectProjectRoute(nav, "proj-a"))
    nav = recordNavigation(nav, selectProjectView(nav, "changelog"))
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "changelog" })
    nav = recordNavigation(nav, selectSettingsRoute(nav))
    nav = recordNavigation(nav, selectProjectRoute(nav, "proj-a"))
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "changelog" })
  })
})

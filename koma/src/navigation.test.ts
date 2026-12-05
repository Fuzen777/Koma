import { describe, expect, it } from "vitest"
import {
  createInitialNavigationState,
  isProjectActive,
  selectProjectRoute,
  selectProjectView,
  selectTopLevelRoute,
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

    nav = selectTopLevelRoute(nav, "settings")
    expect(nav.route.kind).toBe("settings")
    expect(isProjectActive(nav.route, "proj-a")).toBe(false)

    nav = selectProjectRoute(nav, "proj-a")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "list" })
  })
})

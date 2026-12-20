import { describe, expect, it } from "vitest"
import {
  activeSubprojectOf,
  createInitialNavigationState,
  isProjectActive,
  selectProjectRoute,
  selectProjectView,
  selectSubprojectRoute,
  setSubprojectFilter,
} from "./navigation"
import {
  SUBPROJECT_NONE,
  activeSubprojectForNewTask,
  activeSubprojects,
  archivedSubprojects,
  filterSubprojects,
  findActiveSubproject,
  findSubproject,
  matchesSubprojectFilter,
  subprojectIdFromName,
} from "./subprojects"
import type { ProjectConfig } from "./bindings/ProjectConfig"

describe("subprojects", () => {
  it("matches a subproject, tasks without one, or everything", () => {
    expect(matchesSubprojectFilter("android", null)).toBe(true)
    expect(matchesSubprojectFilter(undefined, null)).toBe(true)
    expect(matchesSubprojectFilter("Android", "android")).toBe(true)
    expect(matchesSubprojectFilter("desktop", "android")).toBe(false)
    expect(matchesSubprojectFilter(undefined, SUBPROJECT_NONE)).toBe(true)
    expect(matchesSubprojectFilter("android", SUBPROJECT_NONE)).toBe(false)
  })

  it("builds unique IDs from names and never uses the reserved none", () => {
    const existing = [{ id: "android-app", name: "Android App" }]
    expect(subprojectIdFromName("Companion Script", existing)).toBe("companion-script")
    expect(subprojectIdFromName("Android App!", existing)).toBe("android-app-2")
    expect(subprojectIdFromName("None", [])).toBe("none-1")
  })

  it("treats subprojects as navigable folders while leaving parent-level filters independent", () => {
    let nav = selectSubprojectRoute(createInitialNavigationState(), "proj-a", "android")
    expect(nav.route).toEqual({
      kind: "project",
      projectUid: "proj-a",
      tab: "board",
      subproject: "android",
    })
    expect(isProjectActive(nav.route, "proj-a")).toBe(false)
    expect(activeSubprojectOf(nav.route, "proj-a")).toBe("android")

    nav = selectProjectView(nav, "list")
    expect(nav.route).toEqual({
      kind: "project",
      projectUid: "proj-a",
      tab: "list",
      subproject: "android",
    })

    // Returning to the parent project exits the folder and clears parent-level subproject filter.
    nav = setSubprojectFilter(nav, "proj-a", SUBPROJECT_NONE)
    nav = selectProjectRoute(nav, "proj-a")
    expect(nav.route).toEqual({ kind: "project", projectUid: "proj-a", tab: "list" })
    expect(isProjectActive(nav.route, "proj-a")).toBe(true)
    expect(activeSubprojectOf(nav.route, "proj-a")).toBeNull()
    expect(nav.subprojectByProject?.["proj-a"]).toBeNull()
  })

  it("returns an active subproject for new tasks while ignoring parent and none views", () => {
    expect(activeSubprojectForNewTask("android")).toBe("android")
    expect(activeSubprojectForNewTask(SUBPROJECT_NONE)).toBeNull()
    expect(activeSubprojectForNewTask(null)).toBeNull()
    expect(activeSubprojectForNewTask(undefined)).toBeNull()
    expect(activeSubprojectForNewTask("")).toBeNull()
  })

  it("searches subprojects by name, id, and folder with prefix-before-substring ranking", () => {
    const items = [
      { id: "misc-mixer", name: "Mixer Tools", folder: "tools/myaudio-mix" },
      { id: "android-app", name: "Android App", folder: "apps/mobile" },
      { id: "audio-core", name: "Audio Core", folder: "crates/dsp" },
      { id: "sync-ui", name: "Cloud Sync", folder: "audio/sync" },
    ]

    expect(filterSubprojects(items, "").map((s) => s.id)).toEqual(items.map((s) => s.id))
    expect(filterSubprojects(items, "  AUDIO ").map((s) => s.id)).toEqual([
      "audio-core",
      "sync-ui",
      "misc-mixer",
    ])
    expect(filterSubprojects(items, "crates").map((s) => s.id)).toEqual(["audio-core"])
    expect(filterSubprojects(items, "android-app").map((s) => s.id)).toEqual(["android-app"])
    expect(filterSubprojects(items, "nomatch")).toEqual([])
  })

  it("separates active and archived subprojects while preventing ID collisions", () => {
    const config: ProjectConfig = {
      schema_version: 1,
      name: "Demo",
      prefix: "DEMO",
      next_id: 1,
      default_template: null,
      types: [],
      statuses: [],
      labels: [],
      templates: [],
      subprojects: [
        { id: "core", name: "Core" },
        { id: "legacy", name: "Legacy", archived: true },
      ],
    }

    expect(activeSubprojects(config).map((s) => s.id)).toEqual(["core"])
    expect(archivedSubprojects(config).map((s) => s.id)).toEqual(["legacy"])
    expect(findSubproject(config, "legacy")?.id).toBe("legacy")
    expect(findActiveSubproject(config, "legacy")).toBeUndefined()
    expect(findActiveSubproject(config, "core")?.id).toBe("core")
    expect(subprojectIdFromName("Legacy", config.subprojects ?? [])).toBe("legacy-2")
  })
})

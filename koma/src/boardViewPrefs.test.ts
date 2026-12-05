import { describe, expect, it } from "vitest"
import type { AppSettings } from "./bindings/AppSettings"
import { boardViewPrefsOf, withBoardViewPrefs } from "./boardViewPrefs"

const sort = { key: "priority", descending: true, ready_first: false, custom_rules: [] } as const

const settings = {
  board_views: {},
  board_type_view_projects: ["legacy-type"],
  default_board_view: {
    group_by: "type",
    custom_layout: null,
    sub_grouped: ["type"],
    sub_group_order: {},
    collapsed_sub_groups: [],
    sort,
  },
} as unknown as AppSettings

describe("global default board view", () => {
  it("applies to projects that never changed their view", () => {
    const prefs = boardViewPrefsOf(settings, "fresh")
    expect(prefs.group_by).toBe("type")
    expect(prefs.sub_grouped).toEqual(["type"])
    expect(prefs.sort.key).toBe("priority")
  })

  it("leaves the older per-project Type board choice alone", () => {
    expect(boardViewPrefsOf(settings, "legacy-type").group_by).toBeNull()
  })

  it("is copied into a project's own view once it changes, then kept", () => {
    const own = withBoardViewPrefs(settings, "fresh", { collapsed_sub_groups: ["type:bug:done"] })
    const changed = {
      ...settings,
      board_views: own,
      default_board_view: { ...settings.default_board_view!, group_by: "status" },
    } as AppSettings
    expect(boardViewPrefsOf(changed, "fresh").group_by).toBe("type")
  })
})

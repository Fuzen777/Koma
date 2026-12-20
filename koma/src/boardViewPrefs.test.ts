import { describe, expect, it } from "vitest"
import type { AppSettings } from "./bindings/AppSettings"
import type { SortPrefs } from "./bindings/SortPrefs"
import {
  boardViewPrefsOf,
  resolveHideEmptyTriageColumn,
  withBoardViewPrefs,
} from "./boardViewPrefs"

const sort: SortPrefs = { key: "priority", descending: true, ready_first: false, custom_rules: [] }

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

  it("fills column_sorts as empty object when missing and preserves saved column_sorts", () => {
    expect(boardViewPrefsOf(settings, "fresh").column_sorts).toEqual({})
    const withOverride = withBoardViewPrefs(settings, "fresh", {
      column_sorts: { "status:pending": sort },
    })
    const updated = { ...settings, board_views: withOverride } as AppSettings
    expect(boardViewPrefsOf(updated, "fresh").column_sorts).toEqual({ "status:pending": sort })
  })

  it("resolves hide_empty_triage_column from project override, global setting, or true default", () => {
    expect(resolveHideEmptyTriageColumn(undefined, undefined)).toBe(true)
    expect(
      resolveHideEmptyTriageColumn(
        undefined,
        { hide_empty_triage_column: false } as unknown as AppSettings,
      ),
    ).toBe(false)
    expect(
      resolveHideEmptyTriageColumn(
        { ...boardViewPrefsOf(settings, "fresh"), hide_empty_triage_column: true },
        { hide_empty_triage_column: false } as unknown as AppSettings,
      ),
    ).toBe(true)
    expect(
      resolveHideEmptyTriageColumn(
        { ...boardViewPrefsOf(settings, "fresh"), hide_empty_triage_column: false },
        { hide_empty_triage_column: true } as unknown as AppSettings,
      ),
    ).toBe(false)

    const cleared = withBoardViewPrefs(
      {
        ...settings,
        hide_empty_triage_column: false,
        board_views: {
          fresh: { ...boardViewPrefsOf(settings, "fresh"), hide_empty_triage_column: true },
        },
      } as AppSettings,
      "fresh",
      { hide_empty_triage_column: undefined },
    )
    expect(
      resolveHideEmptyTriageColumn(
        cleared.fresh,
        { hide_empty_triage_column: false } as unknown as AppSettings,
      ),
    ).toBe(false)
  })
})

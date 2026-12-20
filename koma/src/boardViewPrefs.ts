import { formatApiError } from "./api"
import type { AppSettings } from "./bindings/AppSettings"
import type { BoardViewPrefs } from "./bindings/BoardViewPrefs"
import type { SortPrefs } from "./bindings/SortPrefs"
import { usePatchSettings, useSettings } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"

export const DEFAULT_SORT_PREFS: SortPrefs = {
  key: "manual",
  descending: false,
  ready_first: false,
  custom_rules: [],
}

export const EMPTY_BOARD_VIEW_PREFS: BoardViewPrefs = {
  group_by: null,
  custom_layout: null,
  sub_grouped: [],
  sub_group_order: {},
  collapsed_sub_groups: [],
  sort: DEFAULT_SORT_PREFS,
  column_sorts: {},
}

/** A project's view choices, with defaults filled in for projects never changed. */
export function boardViewPrefsOf(
  settings: AppSettings | undefined,
  projectUid: string,
): BoardViewPrefs {
  const saved = settings?.board_views?.[projectUid]
  if (saved) {
    return {
      ...EMPTY_BOARD_VIEW_PREFS,
      ...saved,
      sort: saved.sort ?? DEFAULT_SORT_PREFS,
      column_sorts: saved.column_sorts ?? {},
    }
  }
  // A project whose view was never changed follows the global default (KOMA-055), unless it
  // still has the older per-project Type board choice.
  const fallback = settings?.default_board_view
  if (fallback && !(settings?.board_type_view_projects ?? []).includes(projectUid)) {
    return {
      ...EMPTY_BOARD_VIEW_PREFS,
      group_by: fallback.group_by,
      sub_grouped: fallback.sub_grouped,
      sort: fallback.sort ?? DEFAULT_SORT_PREFS,
    }
  }
  return EMPTY_BOARD_VIEW_PREFS
}

/** Returns every project's view choices with one project's patched. */
export function withBoardViewPrefs(
  settings: AppSettings | undefined,
  projectUid: string,
  patch: Partial<BoardViewPrefs>,
): Record<string, BoardViewPrefs> {
  return {
    ...(settings?.board_views ?? {}),
    [projectUid]: { ...boardViewPrefsOf(settings, projectUid), ...patch },
  }
}

/** Effective setting for hiding empty Triage columns on the Status board. */
export function resolveHideEmptyTriageColumn(
  prefs: BoardViewPrefs | undefined,
  settings: AppSettings | undefined,
): boolean {
  return prefs?.hide_empty_triage_column ?? settings?.hide_empty_triage_column ?? true
}

/** A project's view choices (Group By, sub-groups, Sort By) and a saver that reports failures. */
export function useBoardViewPrefs(projectUid: string) {
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const prefs = boardViewPrefsOf(settings, projectUid)
  const save = (patch: Partial<BoardViewPrefs>) =>
    patchSettings.mutate(
      { board_views: withBoardViewPrefs(settings, projectUid, patch) },
      {
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.board.groupBySaveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )
  return { settings, prefs, save }
}

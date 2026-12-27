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

/** A board view with nothing left to look up in the global one. */
export type ResolvedBoardViewPrefs = BoardViewPrefs &
  Required<Pick<BoardViewPrefs, "sub_grouped" | "sort" | "column_sorts">>

export const EMPTY_BOARD_VIEW_PREFS: ResolvedBoardViewPrefs = {
  group_by: null,
  custom_layout: null,
  sub_grouped: ["status", "type"],
  sub_group_order: {},
  collapsed_sub_groups: [],
  sort: DEFAULT_SORT_PREFS,
  column_sorts: {},
}

/** The global view, with defaults filled in when it was never changed. */
export function globalBoardViewPrefs(settings: AppSettings | undefined): ResolvedBoardViewPrefs {
  const global = settings?.default_board_view
  return {
    ...EMPTY_BOARD_VIEW_PREFS,
    group_by: global?.group_by ?? null,
    sub_grouped: global?.sub_grouped ?? EMPTY_BOARD_VIEW_PREFS.sub_grouped,
    sort: global?.sort ?? EMPTY_BOARD_VIEW_PREFS.sort,
  }
}

/** A project's view choices; whatever was not changed on the project follows the global view. */
export function boardViewPrefsOf(
  settings: AppSettings | undefined,
  projectUid: string,
): ResolvedBoardViewPrefs {
  const global = globalBoardViewPrefs(settings)
  const own = settings?.board_views?.[projectUid]
  // The older per-project Type board choice comes before the global grouping.
  const hasOlderTypeChoice = (settings?.board_type_view_projects ?? []).includes(projectUid)
  return {
    ...global,
    ...own,
    group_by: own?.group_by ?? (hasOlderTypeChoice ? null : global.group_by),
    sub_grouped: own?.sub_grouped ?? global.sub_grouped,
    sort: own?.sort ?? global.sort,
    column_sorts: own?.column_sorts ?? {},
  }
}

/** True when a project has its own Sort By instead of following the global one. */
export function hasOwnSort(settings: AppSettings | undefined, projectUid: string): boolean {
  return Boolean(settings?.board_views?.[projectUid]?.sort)
}

/**
 * Returns every project's view choices with one project's patched. Only the patched choices are
 * saved, so the others keep following the global view; an `undefined` choice follows it again.
 */
export function withBoardViewPrefs(
  settings: AppSettings | undefined,
  projectUid: string,
  patch: Partial<BoardViewPrefs>,
): Record<string, BoardViewPrefs> {
  const unchanged: BoardViewPrefs = {
    group_by: null,
    custom_layout: null,
    sub_group_order: {},
    collapsed_sub_groups: [],
  }
  return {
    ...(settings?.board_views ?? {}),
    [projectUid]: { ...unchanged, ...settings?.board_views?.[projectUid], ...patch },
  }
}

/** Effective setting for hiding empty Triage columns on the Status board. */
export function resolveHideEmptyTriageColumn(
  prefs: BoardViewPrefs | undefined,
  settings: AppSettings | undefined,
): boolean {
  return prefs?.hide_empty_triage_column ?? settings?.hide_empty_triage_column ?? true
}

/** A project's view choices (Group By, sub-groups, Sort By), a way back to the global sort, and a saver that reports failures. */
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
  /** Drops the project's own sort; undefined while it follows the global one. */
  const followGlobalSort = hasOwnSort(settings, projectUid)
    ? () => save({ sort: undefined })
    : undefined
  return { settings, prefs, save, followGlobalSort }
}

import { formatApiError } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { BoardGrouping } from "../bindings/BoardGrouping"
import type { BoardViewPrefs } from "../bindings/BoardViewPrefs"
import { DEFAULT_SORT_PREFS, EMPTY_BOARD_VIEW_PREFS } from "../boardViewPrefs"
import { usePatchSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { SegmentedControl } from "./SegmentedControl"
import { SortControl } from "./SortControl"
import { NewTaskDefaultsFields } from "./NewTaskDefaultsFields"
import { newTaskDefaults } from "../newTaskDefaults"

/**
 * Global defaults for projects that have not chosen their own (KOMA-055): the template New Task
 * starts from, and the board view (Group By, sub-groups, Sort By).
 */
export function ProjectDefaultsCard({ settings }: { settings: AppSettings }) {
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()
  const view: BoardViewPrefs = settings.default_board_view ?? EMPTY_BOARD_VIEW_PREFS
  const grouping: BoardGrouping = view.group_by ?? "status"
  const axis = grouping === "custom" ? null : grouping
  const fallback = newTaskDefaults(settings.global_taxonomy, null, settings)

  const save = (patch: Partial<AppSettings>) =>
    patchSettings.mutate(patch, {
      onError: (error) =>
        pushToast({
          tone: "error",
          title: strings.settings.preferencesSaveFailedTitle,
          message: formatApiError(error),
        }),
    })
  const saveView = (patch: Partial<BoardViewPrefs>) =>
    save({ default_board_view: { ...view, sort: view.sort ?? DEFAULT_SORT_PREFS, ...patch } })

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <div>
        <h2 className="text-sm font-semibold text-fg">{strings.projectDefaults.heading}</h2>
        <p className="mt-1 text-xs text-fg-secondary">{strings.projectDefaults.hint}</p>
      </div>

      <label className="flex max-w-sm flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.settings.defaultTemplateLabel}
        </span>
        <select
          value={settings.default_template ?? ""}
          onChange={(event) => save({ default_template: event.target.value || undefined })}
          className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
        >
          <option value="">{strings.settings.noDefaultTemplate}</option>
          {settings.global_templates.map((tmpl) => (
            <option key={tmpl.id} value={tmpl.id}>
              {tmpl.name}
            </option>
          ))}
        </select>
      </label>

      <div className="max-w-sm">
        <NewTaskDefaultsFields
          statuses={settings.global_taxonomy.statuses}
          types={settings.global_taxonomy.types}
          value={{
            status: fallback.status?.id ?? null,
            type: fallback.type?.id ?? null,
          }}
          onChange={(next) =>
            save({
              ...("status" in next ? { new_task_status: next.status ?? undefined } : {}),
              ...("type" in next ? { new_task_type: next.type ?? undefined } : {}),
            })
          }
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.projectDefaults.boardViewLabel}
        </span>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <SegmentedControl<BoardGrouping>
            label={strings.board.groupBy}
            options={[
              { value: "status", label: strings.board.groupByStatus },
              { value: "type", label: strings.board.groupByType },
              { value: "custom", label: strings.board.groupByCustom },
            ]}
            value={grouping}
            onChange={(next) => saveView({ group_by: next })}
            className="text-fg-muted"
          />
          {axis ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-fg-secondary">
              <input
                type="checkbox"
                checked={view.sub_grouped.includes(axis)}
                onChange={(event) =>
                  saveView({
                    sub_grouped: event.target.checked
                      ? [...view.sub_grouped.filter((g) => g !== axis), axis]
                      : view.sub_grouped.filter((g) => g !== axis),
                  })
                }
              />
              <span>{strings.projectDefaults.subGroups}</span>
            </label>
          ) : null}
          <SortControl
            sort={view.sort ?? DEFAULT_SORT_PREFS}
            onChange={(next) => saveView({ sort: next })}
          />
        </div>
      </div>
    </section>
  )
}

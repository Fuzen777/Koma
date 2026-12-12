import { ArrowDown, ArrowUp } from "lucide-react"
import type { CommandCenterSection } from "../bindings/CommandCenterSection"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SortKey } from "../bindings/SortKey"
import type { SortPrefs } from "../bindings/SortPrefs"
import type { StatusGroup } from "../bindings/StatusGroup"
import {
  ALL_STATUS_GROUPS,
  COMMAND_CENTER_SORT_KEYS,
  DEFAULT_SECTION_LIMIT,
  DEFAULT_SECTION_SORT,
} from "../commandCenter"
import { strings } from "../strings"
import { defaultDescending } from "../taskSort"

const PRIORITY_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

interface CommandCenterSectionEditorProps {
  section: CommandCenterSection
  projects: ReadonlyArray<ProjectSummary>
  types: ReadonlyArray<{ id: string; label: string }>
  labels: ReadonlyArray<{ id: string; label: string }>
  onChange: (next: CommandCenterSection) => void
}

export function CommandCenterSectionEditor({
  section,
  projects,
  types,
  labels,
  onChange,
}: CommandCenterSectionEditorProps) {
  const selectedGroups = section.status_groups ?? []
  const sort: SortPrefs = section.sort ?? DEFAULT_SECTION_SORT
  const isManual = sort.key === "manual"

  const toggleGroup = (group: StatusGroup) => {
    const exists = selectedGroups.includes(group)
    const next = exists
      ? selectedGroups.filter((item) => item !== group)
      : [...selectedGroups, group]
    onChange({ ...section, status_groups: next })
  }

  const updateSort = (patch: Partial<SortPrefs>) => {
    onChange({
      ...section,
      sort: { ...sort, ...patch },
    })
  }

  const parseOptionalInt = (raw: string): number | undefined => {
    const trimmed = raw.trim()
    if (!trimmed) {
      return undefined
    }
    const parsed = Number.parseInt(trimmed, 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.statusGroupsLabel}
          </span>
          <span className="text-[11px] text-fg-muted">
            {strings.commandCenter.allOpenGroupsHint}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_STATUS_GROUPS.map((group) => {
            const active = selectedGroups.includes(group)
            return (
              <button
                key={group}
                type="button"
                aria-pressed={active}
                onClick={() => toggleGroup(group)}
                className={`h-6 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-accent-border bg-accent-soft text-accent"
                    : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                }`}
              >
                {strings.statuses[group]}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.taskTypeLabel}
          </span>
          <select
            value={section.task_type ?? ""}
            onChange={(event) =>
              onChange({ ...section, task_type: event.target.value || undefined })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
          >
            <option value="">{strings.commandCenter.anyType}</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.labelFilterLabel}
          </span>
          <select
            value={section.label ?? ""}
            onChange={(event) =>
              onChange({ ...section, label: event.target.value || undefined })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
          >
            <option value="">{strings.commandCenter.anyLabel}</option>
            {labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.projectFilterLabel}
          </span>
          <select
            value={section.project_uid ?? ""}
            onChange={(event) =>
              onChange({ ...section, project_uid: event.target.value || undefined })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
          >
            <option value="">{strings.commandCenter.allVisibleProjects}</option>
            {projects.map((p) => (
              <option key={p.uid} value={p.uid}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.minPriorityLabel}
          </span>
          <select
            value={section.min_priority ?? ""}
            onChange={(event) => {
              const next = parseOptionalInt(event.target.value)
              onChange({ ...section, min_priority: next })
            }}
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
          >
            <option value="">{strings.commandCenter.anyPriority}</option>
            {PRIORITY_LEVELS.map((p) => (
              <option key={p} value={p}>
                {strings.list.minPriorityPrefix} {p}
                {strings.list.minPrioritySuffix}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.sortLabel}
          </span>
          <div className="flex items-center gap-1">
            <select
              aria-label={strings.commandCenter.sortLabel}
              value={sort.key}
              onChange={(event) => {
                const key = event.target.value as SortKey
                updateSort({ key, descending: defaultDescending(key) })
              }}
              className="h-7 min-w-0 flex-1 rounded border border-line bg-input px-2 text-xs text-fg"
            >
              {COMMAND_CENTER_SORT_KEYS.map((key) => (
                <option key={key} value={key}>
                  {strings.sort.keys[key]}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isManual}
              aria-label={sort.descending ? strings.sort.descending : strings.sort.ascending}
              title={sort.descending ? strings.sort.descending : strings.sort.ascending}
              onClick={() => updateSort({ descending: !sort.descending })}
              className="flex size-7 shrink-0 items-center justify-center rounded border border-line bg-input text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
            >
              {sort.descending ? (
                <ArrowDown className="size-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.staleDaysLabel}
          </span>
          <input
            type="number"
            min={1}
            max={3650}
            value={section.stale_days ?? ""}
            placeholder={strings.commandCenter.offPlaceholder}
            onChange={(event) =>
              onChange({ ...section, stale_days: parseOptionalInt(event.target.value) })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg placeholder:text-fg-muted"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.recentDoneDaysLabel}
          </span>
          <input
            type="number"
            min={1}
            max={3650}
            value={section.recent_done_days ?? ""}
            placeholder={strings.commandCenter.offPlaceholder}
            onChange={(event) =>
              onChange({ ...section, recent_done_days: parseOptionalInt(event.target.value) })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg placeholder:text-fg-muted"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-secondary">
            {strings.commandCenter.rowLimitLabel}
          </span>
          <input
            type="number"
            min={1}
            max={100}
            value={section.limit ?? ""}
            placeholder={String(DEFAULT_SECTION_LIMIT)}
            onChange={(event) =>
              onChange({ ...section, limit: parseOptionalInt(event.target.value) })
            }
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg placeholder:text-fg-muted"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
          <input
            type="checkbox"
            checked={Boolean(section.unblocked_only)}
            onChange={(event) =>
              onChange({ ...section, unblocked_only: event.target.checked })
            }
            className="size-3.5 rounded border-line accent-accent"
          />
          <span>{strings.commandCenter.unblockedOnlyLabel}</span>
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
          <input
            type="checkbox"
            disabled={isManual}
            checked={sort.ready_first && !isManual}
            onChange={(event) => updateSort({ ready_first: event.target.checked })}
            className="size-3.5 rounded border-line accent-accent disabled:opacity-40"
          />
          <span className={isManual ? "opacity-40" : ""}>{strings.sort.readyFirst}</span>
        </label>
      </div>
    </div>
  )
}

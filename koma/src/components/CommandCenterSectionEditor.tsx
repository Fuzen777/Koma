import { ArrowDown, ArrowUp } from "lucide-react"
import { Button, Select, NumberStepper } from "@fuzen/ui/react"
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
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.statusGroupsLabel}
          </span>
          <span className="text-xs text-fg-muted">
            {strings.commandCenter.allOpenGroupsHint}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_STATUS_GROUPS.map((group) => {
            const active = selectedGroups.includes(group)
            return (
              <Button
                key={group}
                onClick={() => toggleGroup(group)}
                size="sm"
                active={active}
              >
                {strings.statuses[group]}
              </Button>
            )
          })}
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.taskTypeLabel}
          </span>
          <Select
            value={section.task_type ?? ""}
            size="sm"
            options={[
              { value: "", label: strings.commandCenter.anyType },
              ...types.map((t) => ({ value: t.id, label: t.label })),
            ]}
            onChange={(next) =>
              onChange({ ...section, task_type: next || undefined })}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.labelFilterLabel}
          </span>
          <Select
            value={section.label ?? ""}
            size="sm"
            options={[
              { value: "", label: strings.commandCenter.anyLabel },
              ...labels.map((l) => ({ value: l.id, label: l.label })),
            ]}
            onChange={(next) =>
              onChange({ ...section, label: next || undefined })}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.projectFilterLabel}
          </span>
          <Select
            value={section.project_uid ?? ""}
            size="sm"
            options={[
              { value: "", label: strings.commandCenter.allVisibleProjects },
              ...projects.map((p) => ({ value: p.uid, label: p.name })),
            ]}
            onChange={(next) =>
              onChange({ ...section, project_uid: next || undefined })}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.minPriorityLabel}
          </span>
          <Select
            value={section.min_priority?.toString() ?? ""}
            size="sm"
            options={[
              { value: "", label: strings.commandCenter.anyPriority },
              ...PRIORITY_LEVELS.map((p) => ({ value: String(p), label: `${strings.list.minPriorityPrefix} ${p}${strings.list.minPrioritySuffix}` })),
            ]}
            onChange={(next) => onChange({ ...section, min_priority: parseOptionalInt(next) })}
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.sortLabel}
          </span>
          <div className="flex items-center gap-1">
            <Select
              ariaLabel={strings.commandCenter.sortLabel}
              value={sort.key}
              size="sm"
              className="min-w-0 flex-1"
              options={[
                ...COMMAND_CENTER_SORT_KEYS.map((key) => ({ value: key, label: strings.sort.keys[key] })),
              ]}
              onChange={(next) => {
                const key = next as SortKey
                updateSort({ key, descending: defaultDescending(key) })
              }}
            />
            <Button
              disabled={isManual}
              aria-label={sort.descending ? strings.sort.descending : strings.sort.ascending}
              tooltip={sort.descending ? strings.sort.descending : strings.sort.ascending}
              onClick={() => updateSort({ descending: !sort.descending })}
              className="shrink-0"
              size="icon-sm"
            >
              {sort.descending ? (
                <ArrowDown className="size-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        <div className="flex flex-col items-start gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.staleDaysLabel}
          </span>
          <NumberStepper
            size="sm"
            min={0}
            max={3650}
            value={section.stale_days ?? 0}
            zeroLabel={strings.commandCenter.offPlaceholder}
            onChange={(next) => onChange({ ...section, stale_days: next || undefined })}
          />
        </div>

        <div className="flex flex-col items-start gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.recentDoneDaysLabel}
          </span>
          <NumberStepper
            size="sm"
            min={0}
            max={3650}
            value={section.recent_done_days ?? 0}
            zeroLabel={strings.commandCenter.offPlaceholder}
            onChange={(next) => onChange({ ...section, recent_done_days: next || undefined })}
          />
        </div>

        <div className="flex flex-col items-start gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.commandCenter.rowLimitLabel}
          </span>
          <NumberStepper
            size="sm"
            min={0}
            max={100}
            value={section.limit ?? 0}
            zeroLabel={String(DEFAULT_SECTION_LIMIT)}
            onChange={(next) => onChange({ ...section, limit: next || undefined })}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
          <input
            type="checkbox"
            checked={Boolean(section.unblocked_only)}
            onChange={(event) =>
              onChange({ ...section, unblocked_only: event.target.checked })
            }
            className="size-3.5 rounded border-line accent-accent-fill"
          />
          <span>{strings.commandCenter.unblockedOnlyLabel}</span>
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
          <input
            type="checkbox"
            disabled={isManual}
            checked={sort.ready_first && !isManual}
            onChange={(event) => updateSort({ ready_first: event.target.checked })}
            className="size-3.5 rounded border-line accent-accent-fill disabled:opacity-40"
          />
          <span className={isManual ? "opacity-40" : ""}>{strings.sort.readyFirst}</span>
        </label>
      </div>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence } from "motion/react"
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  ChevronDown,
  CircleDot,
  CopyCheck,
  ScrollText,
  ListFilter,
  Search,
  X,
  Zap,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { formatApiError, githubSync } from "../api"
import type { Effort } from "../bindings/Effort"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SortKey } from "../bindings/SortKey"
import type { SortPrefs } from "../bindings/SortPrefs"
import { useBoardViewPrefs } from "../boardViewPrefs"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { SortControl } from "../components/SortControl"
import { defaultDescending, sortByManualOrder, sortTasks } from "../taskSort"
import type { TaskRecord } from "../bindings/TaskRecord"
import { EffortFilterSelect, EffortSelect } from "../components/EffortBadge"
import { SubprojectBadge, SubprojectFilterSelect } from "../components/SubprojectControls"
import { LabelChip } from "../components/LabelChip"
import { PriorityBadge } from "../components/PriorityBadge"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import { visibleProjectLabels } from "../ephemeralLabels"
import { resolveTypeColor } from "../taxonomyColors"
import { useUpdateTask } from "../queries"
import { ChangelogModal } from "./ChangelogModal"
import { DuplicatesAuditModal } from "./DuplicatesAuditModal"
import { strings } from "../strings"
import { matchesSubprojectFilter } from "../subprojects"
import {
  createDefaultListFilter,
  filterAndSortListTasks,
  formatLabelName,
  formatShortDate,
  hasActiveQuickWin,
  isTaskBlocked,
  QUICK_WIN_LABEL,
  toggleQuickWinLabels,
  type ListFilterState,
  type ListSortField,
  type ListSortState,
} from "../taskUtils"
import { useToast } from "../toast"

/** Headers that sort by a shared Sort By key; Status and Type sort the List alone. */
const KEY_FOR_HEADER: Partial<Record<ListSortField, SortKey>> = {
  id: "id",
  title: "title",
  priority: "priority",
  effort: "effort",
  updated: "activity",
}
const HEADER_FOR_KEY: Partial<Record<SortKey, ListSortField>> = Object.fromEntries(
  Object.entries(KEY_FOR_HEADER).map(([field, key]) => [key, field]),
)

interface ProjectListViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  /** Full project task list used for cross-folder blocker resolution when viewing a subproject folder. */
  allProjectTasks?: TaskRecord[]
  inSubprojectFolder?: boolean
  searchFocusTrigger: number
  onSelectTask: (record: TaskRecord) => void
  /** Limits the list to these tasks (the open work the Custom board leaves out) until cleared. */
  onlyTaskUids?: ReadonlyArray<string> | null
  onClearOnlyTasks?: () => void
  /** Subproject the list is filtered to (`none` = tasks without one); kept with the Board. */
  subprojectFilter?: string | null
  onSubprojectFilterChange?: (subprojectId: string | null) => void
}

const PRIORITY_VALUES = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const

export function ProjectListView({
  project,
  tasks,
  allProjectTasks,
  inSubprojectFolder = false,
  searchFocusTrigger,
  onSelectTask,
  onlyTaskUids = null,
  onClearOnlyTasks,
  subprojectFilter = null,
  onSubprojectFilterChange,
}: ProjectListViewProps) {
  const [filters, setFilters] = useState<ListFilterState>(createDefaultListFilter)
  const { prefs: viewPrefs, save: saveViewPrefs } = useBoardViewPrefs(project.uid)
  const sharedSort = viewPrefs.sort
  /** Status and Type header sorts: List only, temporary, and not remembered. */
  const [headerSort, setHeaderSort] = useState<ListSortState | null>(null)

  const [auditOpen, setAuditOpen] = useState(false)
  const [changelogOpen, setChangelogOpen] = useState(false)
  const [githubSyncing, setGithubSyncing] = useState(false)
  const queryClient = useQueryClient()
  const syncGithubNow = async () => {
    setGithubSyncing(true)
    try {
      const report = await githubSync(project.uid)
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      pushToast({
        tone: "success",
        title: strings.github.syncedTitle,
        message: `${report.imported.length} ${strings.github.importedSuffix}, ${report.updated_tasks.length + report.updated_issues.length} ${strings.github.updatedSuffix}`,
      })
    } catch (error) {
      pushToast({ tone: "error", title: strings.github.failedTitle, message: formatApiError(error) })
    } finally {
      setGithubSyncing(false)
    }
  }
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const blockerTasks = allProjectTasks ?? tasks
  const effectiveSubprojectFilter = inSubprojectFolder ? null : subprojectFilter

  const rows = useMemo(() => {
    const onlyUids = onlyTaskUids ? new Set(onlyTaskUids) : null
    const source = (onlyUids ? tasks.filter((t) => onlyUids.has(t.internal_uid)) : tasks).filter(
      (rec) => matchesSubprojectFilter(rec.task.subproject, effectiveSubprojectFilter),
    )
    if (headerSort) {
      return filterAndSortListTasks(source, filters, headerSort)
    }
    const filtered = filterAndSortListTasks(source, filters, { field: "id", direction: "asc" })
    const statusOrder = [...project.config.statuses]
      .sort((a, b) => a.order - b.order)
      .map((status) => status.id)
    return sortTasks(sortByManualOrder(filtered, statusOrder), sharedSort, blockerTasks)
  }, [
    tasks,
    blockerTasks,
    filters,
    headerSort,
    sharedSort,
    onlyTaskUids,
    project.config.statuses,
    effectiveSubprojectFilter,
  ])

  /** The header showing the current sort, and its direction. */
  const activeHeader: ListSortState | null =
    headerSort ??
    (HEADER_FOR_KEY[sharedSort.key]
      ? {
          field: HEADER_FOR_KEY[sharedSort.key]!,
          direction: sharedSort.descending ? "desc" : "asc",
        }
      : null)

  const saveSharedSort = (next: SortPrefs) => {
    setHeaderSort(null)
    saveViewPrefs({ sort: next })
  }

  const hasActiveFilter =
    filters.search.trim().length > 0 ||
    filters.status !== null ||
    filters.type !== null ||
    filters.label !== null ||
    filters.minPriority !== null ||
    filters.effort !== null ||
    effectiveSubprojectFilter !== null ||
    filters.quickWinOnly ||
    filters.includeDone

  const toggleSort = (field: ListSortField) => {
    const key = KEY_FOR_HEADER[field]
    if (!key) {
      setHeaderSort((prev) =>
        prev?.field === field
          ? { field, direction: prev.direction === "asc" ? "desc" : "asc" }
          : { field, direction: "asc" },
      )
      return
    }
    const sameKey = !headerSort && sharedSort.key === key
    saveSharedSort({
      ...sharedSort,
      key,
      descending: sameKey ? !sharedSort.descending : defaultDescending(key),
    })
  }

  const patchTask = (
    record: TaskRecord,
    patch: {
      status?: string
      type?: string
      priority?: number
      labels?: string[]
      effort?: Effort | null
    },
  ) => {
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: patch,
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  const renderSortHeader = (field: ListSortField, label: string, alignRight = false) => {
    const active = activeHeader?.field === field
    return (
      <th className={`px-3 py-2 text-xs font-medium text-fg-muted ${alignRight ? "text-right" : "text-left"}`}>
        <button
          type="button"
          onClick={() => toggleSort(field)}
          className={`inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-input hover:text-fg ${
            active ? "text-fg" : ""
          }`}
        >
          <span>{label}</span>
          {active ? (
            activeHeader?.direction === "asc" ? (
              <ArrowUp className="size-3" aria-hidden="true" />
            ) : (
              <ArrowDown className="size-3" aria-hidden="true" />
            )
          ) : null}
        </button>
      </th>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-6">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <SortControl sort={sharedSort} onChange={saveSharedSort} />

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={filters.search}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, search: event.target.value }))
            }
            placeholder={strings.list.searchPlaceholder}
            className="h-8 w-56 rounded-lg border border-line bg-input pr-2.5 pl-8 text-xs text-fg placeholder:text-fg-muted"
          />
        </div>

        <select
          aria-label={strings.list.columns.status}
          value={filters.status ?? ""}
          onChange={(event) =>
            setFilters((prev) => ({ ...prev, status: event.target.value || null }))
          }
          className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
        >
          <option value="">{strings.list.allStatuses}</option>
          {project.config.statuses.map((st) => (
            <option key={st.id} value={st.id}>
              {st.label}
            </option>
          ))}
        </select>

        <select
          aria-label={strings.list.columns.type}
          value={filters.type ?? ""}
          onChange={(event) =>
            setFilters((prev) => ({ ...prev, type: event.target.value || null }))
          }
          className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
        >
          <option value="">{strings.list.allTypes}</option>
          {project.config.types.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <select
          aria-label={strings.list.columns.labels}
          value={filters.label ?? ""}
          onChange={(event) =>
            setFilters((prev) => ({ ...prev, label: event.target.value || null }))
          }
          className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
        >
          <option value="">{strings.list.allLabels}</option>
          {(filters.includeDone
            ? project.config.labels
            : visibleProjectLabels(
                project.config,
                tasks,
                filters.label ? [filters.label] : [],
              )
          ).map((label) => (
            <option key={label.id} value={label.id}>
              {label.label}
            </option>
          ))}
        </select>

        <select
          aria-label={strings.list.columns.priority}
          value={filters.minPriority ?? ""}
          onChange={(event) =>
            setFilters((prev) => ({
              ...prev,
              minPriority: event.target.value ? Number(event.target.value) : null,
            }))
          }
          className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
        >
          <option value="">{strings.list.anyPriority}</option>
          {[9, 7, 5, 3].map((minP) => (
            <option key={minP} value={minP}>
              {strings.list.minPriorityPrefix} {minP}
              {strings.list.minPrioritySuffix}
            </option>
          ))}
        </select>

        <EffortFilterSelect
          value={filters.effort}
          onChange={(effort) => setFilters((prev) => ({ ...prev, effort }))}
        />

        {!inSubprojectFolder ? (
          <SubprojectFilterSelect
            config={project.config}
            value={subprojectFilter}
            onChange={(value) => onSubprojectFilterChange?.(value)}
          />
        ) : null}

        <ExpandingIconButton
          actionId="quickWin"
          label={strings.list.quickWinFilter}
          tone={filters.quickWinOnly ? "accent" : "default"}
          pressed={filters.quickWinOnly}
          onClick={() =>
            setFilters((prev) => ({ ...prev, quickWinOnly: !prev.quickWinOnly }))
          }
        />

        <button
          type="button"
          aria-pressed={filters.includeDone}
          onClick={() =>
            setFilters((prev) => ({ ...prev, includeDone: !prev.includeDone }))
          }
          className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors ${
            filters.includeDone
              ? "border-line-strong bg-active text-fg"
              : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
          }`}
        >
          {strings.list.includeDone}
        </button>

        {onlyTaskUids ? (
          <button
            type="button"
            onClick={onClearOnlyTasks}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-line-strong bg-active px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong"
          >
            <X className="size-3.5" aria-hidden="true" />
            <span className="tabular-nums">
              {onlyTaskUids.length}{" "}
              {onlyTaskUids.length === 1
                ? strings.board.taskNotShownSuffix
                : strings.board.tasksNotShownSuffix}
            </span>
          </button>
        ) : null}

        {project.config.github ? (
          <button
            type="button"
            disabled={githubSyncing}
            onClick={() => void syncGithubNow()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            <CircleDot className="size-3.5" aria-hidden="true" />
            <span>{strings.github.syncGithub}</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setChangelogOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <ScrollText className="size-3.5" aria-hidden="true" />
          <span>{strings.changelog.open}</span>
        </button>

        <button
          type="button"
          onClick={() => setAuditOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <CopyCheck className="size-3.5" aria-hidden="true" />
          <span>{strings.similarTasks.findDuplicates}</span>
        </button>

        {hasActiveFilter ? (
          <ExpandingIconButton
            actionId="clearFilters"
            label={strings.actions.clearFilters}
            onClick={() => {
              setFilters(createDefaultListFilter())
              if (!inSubprojectFolder) {
                onSubprojectFilterChange?.(null)
              }
            }}
          />
        ) : null}
      </div>

      {rows.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <ListFilter className="size-8 text-fg-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-fg">{strings.list.emptyTitle}</h2>
          <p className="text-xs text-fg-secondary">{strings.list.emptyBody}</p>
        </div>
      ) : (
        <div className="koma-scroll min-h-0 flex-1 overflow-auto rounded-xl border border-line bg-card">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-line bg-bg/95 backdrop-blur-sm">
              <tr>
                {renderSortHeader("id", strings.list.columns.id)}
                {renderSortHeader("title", strings.list.columns.title)}
                {renderSortHeader("type", strings.list.columns.type)}
                {renderSortHeader("status", strings.list.columns.status)}
                {renderSortHeader("priority", strings.list.columns.priority)}
                {renderSortHeader("effort", strings.list.columns.effort)}
                <th className="px-3 py-2 text-xs font-medium text-fg-muted">
                  {strings.list.columns.labels}
                </th>
                {renderSortHeader("updated", strings.list.columns.updated, true)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((rec) => {
                const blocked = isTaskBlocked(rec, blockerTasks)
                const isQuickWin = hasActiveQuickWin(rec.task.labels)
                const otherLabels = rec.task.labels.filter(
                  (l) => l.toLowerCase() !== QUICK_WIN_LABEL,
                )

                return (
                  <TaskReference
                    as="tr"
                    key={rec.internal_uid}
                    taskId={rec.task.id}
                    projectUid={rec.project_uid}
                    record={rec}
                    tabIndex={0}
                    onClick={() => onSelectTask(rec)}
                    className="cursor-pointer transition-colors hover:bg-input/60 focus-visible:bg-input/60 focus-visible:outline-none"
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-medium text-fg-secondary">
                      <span className="inline-flex items-center gap-1.5">
                        <TaskId id={rec.task.id} />
                        {rec.sync_state !== "synced" ? (
                          <span title={strings.task.divergenceTitle} className="text-warning">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                          </span>
                        ) : null}
                      </span>
                    </td>

                    <td className="max-w-md px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-fg">
                          {rec.task.title}
                        </span>
                        <SubprojectBadge
                          config={project.config}
                          subprojectId={rec.task.subproject}
                        />
                        {blocked ? (
                          <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] font-medium text-danger">
                            <Ban className="size-2.5" aria-hidden="true" />
                            <span>{strings.task.blocked}</span>
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="relative inline-flex max-w-full items-center rounded has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-fill">
                        <TypeBadge
                          typeId={rec.task.type}
                          projectConfig={project.config}
                          className="pr-5"
                        />
                        <ChevronDown
                          style={
                            resolveTypeColor(rec.task.type, project.config)
                              ? { color: resolveTypeColor(rec.task.type, project.config) ?? undefined }
                              : undefined
                          }
                          className={`pointer-events-none absolute right-1.5 size-3 opacity-75 ${
                            resolveTypeColor(rec.task.type, project.config) ? "" : "text-fg-secondary"
                          }`}
                          aria-hidden="true"
                        />
                        <select
                          aria-label={`${rec.task.id} ${strings.list.columns.type}`}
                          value={rec.task.type}
                          onChange={(event) => patchTask(rec, { type: event.target.value })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        >
                          {project.config.types.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <select
                        aria-label={`${rec.task.id} ${strings.list.columns.status}`}
                        value={rec.task.status}
                        onChange={(event) => patchTask(rec, { status: event.target.value })}
                        className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
                      >
                        {project.config.statuses.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        <PriorityBadge priority={rec.task.priority} />
                        <select
                          aria-label={`${rec.task.id} ${strings.list.columns.priority}`}
                          value={rec.task.priority}
                          onChange={(event) =>
                            patchTask(rec, { priority: Number(event.target.value) })
                          }
                          className="h-7 rounded border border-line bg-input px-1.5 font-mono text-xs text-fg-secondary"
                        >
                          {PRIORITY_VALUES.map((val) => (
                            <option key={val} value={val}>
                              {val}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <EffortSelect
                        ariaLabel={`${rec.task.id} ${strings.list.columns.effort}`}
                        value={rec.task.effort}
                        onChange={(effort) => patchTask(rec, { effort })}
                        className="h-7 rounded border border-line bg-input px-1.5 font-mono text-xs text-fg-secondary"
                      />
                    </td>

                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={isQuickWin}
                          title={strings.list.toggleQuickWin}
                          onClick={() =>
                            patchTask(rec, { labels: toggleQuickWinLabels(rec.task.labels) })
                          }
                          className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors ${
                            isQuickWin
                              ? "border-accent-border bg-accent-soft text-accent"
                              : "border-line bg-input text-fg-muted hover:border-line-strong hover:text-fg"
                          }`}
                        >
                          <Zap className="size-2.5" aria-hidden="true" />
                          <span>{strings.task.quickWin}</span>
                        </button>
                        {otherLabels.map((labelId) => (
                          <LabelChip
                            key={labelId}
                            labelId={labelId}
                            labelText={formatLabelName(project.config, labelId)}
                            projectConfig={project.config}
                          />
                        ))}
                      </div>
                    </td>

                    <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right text-xs text-fg-muted">
                      {formatShortDate(rec.task.updated_at)}
                    </td>
                  </TaskReference>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
        {changelogOpen ? (
          <ChangelogModal key="changelog-modal" project={project} onClose={() => setChangelogOpen(false)} />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {auditOpen ? (
          <DuplicatesAuditModal
            key="audit-modal"
            project={project}
            tasks={tasks}
            onClose={() => setAuditOpen(false)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  FileText,
  FlaskConical,
  Import,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { deleteCheck, formatApiError, importTestingMd } from "../api"
import type { CheckItemStatus } from "../bindings/CheckItemStatus"
import type { CheckSummary } from "../bindings/CheckSummary"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  buildTaskIndex,
  filterAndGroupChecks,
  hasActiveChecksFilter,
  loadChecksFilter,
  saveChecksFilter,
  toggleCollapsedCheckGroup,
  type CheckStatusBucket,
  type CheckStatusFilter,
  type CheckTasksBucket,
  type ChecksFilterState,
  type ChecksGroup,
  type ChecksGroupBy,
  type ChecksUntestedFilter,
} from "../checksFilter"
import { otherOutstandingChecksFromSummaries } from "../checkRunActions"
import {
  CHECKS_RAIL_MIN_WIDTH,
  CHECKS_RAIL_RESIZE_STEP,
  clampChecksRailWidth,
  maxChecksRailWidth,
  resolveChecksRailWidth,
} from "../checksRailWidth"
import {
  computeCheckCoverage,
  computeRunCoverage,
  getEffectiveSections,
  latestAgentRun,
  latestHumanRunWithItems,
} from "../checkStructure"
import {
  AgentResultIconPill,
  HumanResultIconPill,
  SplitCoveragePill,
  UntestedCountPill,
} from "../components/CheckBadges"
import { CheckEditorPane } from "../components/CheckEditorPane"
import { CheckHistoryList } from "../components/CheckHistoryList"
import { CheckRunnerPane } from "../components/CheckRunnerPane"
import { SegmentedControl } from "../components/SegmentedControl"
import { TaskId, TaskReference } from "../components/TaskReference"
import { useCheckMutation, useChecks, usePatchSettings, useSettings } from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"

type WorkspaceTab = "run" | "history" | "edit"

const selectClass =
  "h-7 flex-1 min-w-0 rounded-md border border-line bg-input px-2 text-[11px] text-fg-secondary"

const STATUS_GROUP_META: Record<CheckStatusBucket, { label: string; pillClass: string }> = {
  failed: {
    label: strings.checks.failed,
    pillClass: "border-danger-border bg-danger-soft text-danger",
  },
  partial: {
    label: strings.checks.partial,
    pillClass: "border-warning-border bg-warning-soft text-warning",
  },
  none: {
    label: strings.checks.neverRun,
    pillClass: "border-line bg-input text-fg-muted",
  },
  passed: {
    label: strings.checks.passed,
    pillClass: "border-success-border bg-success-soft text-success",
  },
}

const TASKS_GROUP_META: Record<CheckTasksBucket, { label: string; pillClass: string }> = {
  needs_review: {
    label: strings.checks.needsReviewTasks,
    pillClass: "border-warning-border bg-warning-soft text-warning",
  },
  active: {
    label: strings.checks.activeTasks,
    pillClass: "border-group-active-border bg-group-active-soft text-group-active",
  },
  done: {
    label: strings.checks.doneTasks,
    pillClass: "border-success-border bg-success-soft text-success",
  },
  unlinked: {
    label: strings.checks.unlinkedTasks,
    pillClass: "border-line bg-input text-fg-muted",
  },
}

function groupPresentation(group: ChecksGroup): { label: string; pillClass: string } {
  if (group.kind === "status") {
    return STATUS_GROUP_META[group.key]
  }
  if (group.kind === "tasks") {
    return TASKS_GROUP_META[group.key]
  }
  return { label: strings.checks.allChecksHeading, pillClass: "" }
}

/**
 * Option B — Split Inbox Workspace for a project's manual checks library.
 * Left rail holds search, filters (including `Has Untested Items`), grouping, and icon-scannable
 * rows; right pane runs checks live, inspects immutable walk-back history, or edits structure.
 */
export function ChecksView({
  project,
  tasks,
  searchFocusTrigger = 0,
  focusCheckTarget = null,
  onSelectTask,
}: {
  project: ProjectSummary
  tasks: TaskRecord[]
  searchFocusTrigger?: number
  focusCheckTarget?: { checkId: string; nonce: number } | null
  onSelectTask: (record: TaskRecord) => void
}) {
  const { data: checks = [] } = useChecks(project.uid)
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const mutation = useCheckMutation()
  const { pushToast } = useToast()

  const [filters, setFiltersState] = useState<ChecksFilterState>(() =>
    loadChecksFilter(project.uid),
  )
  const groupBy: ChecksGroupBy = settings?.checks_group_by ?? "none"
  const collapsedGroupList = useMemo(
    () => settings?.checks_collapsed_groups ?? [],
    [settings?.checks_collapsed_groups],
  )
  const collapsedGroups = useMemo(() => new Set(collapsedGroupList), [collapsedGroupList])
  const [selectedCheckId, setSelectedCheckId] = useState<string | null>(null)
  const [tab, setTab] = useState<WorkspaceTab>("run")
  const [composing, setComposing] = useState(false)
  const [prevFocusNonce, setPrevFocusNonce] = useState(0)
  if (focusCheckTarget && focusCheckTarget.nonce !== prevFocusNonce) {
    setPrevFocusNonce(focusCheckTarget.nonce)
    setComposing(false)
    setSelectedCheckId(focusCheckTarget.checkId)
    setTab("run")
  }
  const [deleteTarget, setDeleteTarget] = useState<CheckSummary | null>(null)
  const [liveStatesByCheck, setLiveStatesByCheck] = useState<
    Record<string, Record<string, CheckItemStatus>>
  >({})
  const [containerWidth, setContainerWidth] = useState<number | undefined>(undefined)
  const [previewRailWidth, setPreviewRailWidth] = useState<number | null>(null)
  const [isResizingRail, setIsResizingRail] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const railDragRef = useRef<{ startX: number; startWidth: number; lastWidth: number | null } | null>(
    null,
  )
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const node = containerRef.current
    if (!node) {
      return
    }
    const measure = () => {
      const next = Math.floor(node.getBoundingClientRect().width)
      if (next > 0) {
        setContainerWidth(next)
      }
    }
    measure()
    if (typeof ResizeObserver === "undefined") {
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const effectiveRailWidth = resolveChecksRailWidth(
    previewRailWidth ?? settings?.checks_rail_width,
    containerWidth,
  )
  const railMaxWidth = maxChecksRailWidth(containerWidth)
  const setChecksRailWidth = (nextWidth: number | null) => {
    patchSettings.mutate({ checks_rail_width: nextWidth ?? undefined })
  }

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const updateFilters = (patch: Partial<ChecksFilterState>) => {
    setFiltersState((prev) => {
      const next = { ...prev, ...patch }
      saveChecksFilter(project.uid, next)
      return next
    })
  }

  const clearFilters = () =>
    updateFilters({ search: "", status: "all", untested: "off" })

  const setGroupBy = (nextGroupBy: ChecksGroupBy) => {
    patchSettings.mutate({ checks_group_by: nextGroupBy })
  }

  const toggleGroupCollapsed = (groupKey: string) => {
    patchSettings.mutate({
      checks_collapsed_groups: toggleCollapsedCheckGroup(collapsedGroupList, groupKey),
    })
  }

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })

  const importFile = async () => {
    try {
      const result = await importTestingMd(project.uid)
      await mutation.mutateAsync({ run: async () => result })
      pushToast({
        tone: "success",
        title: strings.checks.importedTitle,
        message: `${result.created.length} ${strings.checks.importedBody}`,
      })
    } catch (error) {
      fail(error)
    }
  }

  const taskIndex = useMemo(() => buildTaskIndex(tasks), [tasks])
  const taskRecord = (id: string) => taskIndex.get(id.toLowerCase())

  const groups = useMemo(
    () => filterAndGroupChecks(checks, tasks, filters, groupBy),
    [checks, tasks, filters, groupBy],
  )
  const flatFiltered = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const filteredActive = hasActiveChecksFilter(filters)
  const waitingFiltered = useMemo(
    () => flatFiltered.filter((s) => s.outstanding_for.length > 0),
    [flatFiltered],
  )
  const libraryFiltered = useMemo(
    () => flatFiltered.filter((s) => s.outstanding_for.length === 0),
    [flatFiltered],
  )

  const activeSummary = useMemo(() => {
    if (composing) {
      return null
    }
    if (selectedCheckId) {
      const match = flatFiltered.find((s) => s.check.id === selectedCheckId)
      if (match) {
        return match
      }
      const inAll = checks.find((s) => s.check.id === selectedCheckId)
      if (inAll && !filteredActive) {
        return inAll
      }
    }
    return flatFiltered[0] ?? null
  }, [composing, selectedCheckId, flatFiltered, checks, filteredActive])

  const selectCheck = (id: string) => {
    setComposing(false)
    setSelectedCheckId(id)
  }

  const handleRecorded = (checkId: string, move: "none" | "done" | "back") => {
    setLiveStatesByCheck((prev) => {
      const next = { ...prev }
      delete next[checkId]
      return next
    })
    if (move === "done") {
      const nextWaiting = checks.find(
        (s) => s.check.id !== checkId && s.outstanding_for.length > 0,
      )
      if (nextWaiting) {
        setSelectedCheckId(nextWaiting.check.id)
      }
    }
  }

  const renderQueueRow = (summary: CheckSummary) => {
    const { check } = summary
    const isWaiting = summary.outstanding_for.length > 0
    const isSelected = !composing && activeSummary?.check.id === check.id
    const effective = getEffectiveSections(check)
    const liveTicks = liveStatesByCheck[check.id]
    const hasLiveTicks =
      liveTicks && Object.values(liveTicks).some((status) => status !== "untested")
    const lastHumanItems = latestHumanRunWithItems(check)
    const lastAgent = latestAgentRun(check)

    const coverage =
      !isWaiting && lastHumanItems && !hasLiveTicks
        ? computeRunCoverage(lastHumanItems)
        : computeCheckCoverage(effective.sections, liveTicks ?? {})
    const untestedLast =
      !isWaiting && lastHumanItems && coverage && !hasLiveTicks ? coverage.untested : 0
    const firstTaskId = isWaiting ? summary.outstanding_for[0] : check.tasks[0]
    const extraTaskCount = (isWaiting ? summary.outstanding_for.length : check.tasks.length) - 1

    return (
      <li key={check.id}>
        <button
          type="button"
          onClick={() => selectCheck(check.id)}
          className={`flex w-full flex-col gap-2 rounded-lg border p-2.5 text-left transition-colors ${
            isSelected
              ? "border-accent-border bg-accent-soft"
              : "border-line bg-card hover:border-line-strong"
          }`}
        >
          <span className="line-clamp-2 text-xs leading-snug font-medium text-fg">
            {check.title}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {firstTaskId ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-accent">
                <TaskId id={firstTaskId} />
                {extraTaskCount > 0 ? (
                  <span className="text-fg-muted">+{extraTaskCount}</span>
                ) : null}
              </span>
            ) : null}
            {!isWaiting && lastHumanItems ? (
              <HumanResultIconPill
                result={lastHumanItems.result}
                tooltip={strings.checks.humanRunTooltip(
                  lastHumanItems.result === "passed"
                    ? strings.checks.passed
                    : lastHumanItems.result === "failed"
                      ? strings.checks.failed
                      : strings.checks.partial,
                  lastHumanItems.author,
                  formatShortDate(lastHumanItems.ran_at),
                )}
              />
            ) : null}
            {coverage ? (
              <SplitCoveragePill
                coverage={coverage}
                isLegacy={effective.isLegacy && (!lastHumanItems || Boolean(hasLiveTicks))}
              />
            ) : null}
            <span className="ml-auto inline-flex items-center gap-1">
              {untestedLast > 0 ? <UntestedCountPill count={untestedLast} /> : null}
              {isWaiting && lastAgent ? (
                <AgentResultIconPill
                  result={lastAgent.result}
                  author={lastAgent.author}
                  date={formatShortDate(lastAgent.ran_at)}
                />
              ) : null}
            </span>
          </div>
        </button>
      </li>
    )
  }

  const activeIsOutstanding = Boolean(activeSummary && activeSummary.outstanding_for.length > 0)
  const activeIsLegacy = Boolean(
    activeSummary && getEffectiveSections(activeSummary.check).isLegacy,
  )

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 overflow-hidden border-t border-line">
      {/* Left Queue Rail */}
      <aside
        style={{ width: `${effectiveRailWidth}px` }}
        className="relative flex min-h-0 shrink-0 flex-col border-r border-line bg-surface"
      >
        <div className="flex shrink-0 flex-col gap-2 border-b border-line p-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-fg-muted"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={filters.search}
                onChange={(event) => updateFilters({ search: event.target.value })}
                aria-label={strings.checks.searchPlaceholder}
                placeholder={strings.checks.searchPlaceholder}
                className="h-7 w-full rounded-md border border-line bg-input pr-2 pl-7 text-xs text-fg placeholder:text-fg-muted"
              />
            </div>
            <button
              type="button"
              data-tooltip={strings.checks.importTesting}
              aria-label={strings.checks.importTesting}
              onClick={() => void importFile()}
              className="koma-pressable flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-input text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <Import className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-tooltip={strings.checks.newCheck}
              aria-label={strings.checks.newCheck}
              onClick={() => {
                setComposing(true)
                setTab("edit")
              }}
              className="koma-pressable flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-fill text-on-accent transition-colors hover:bg-accent-fill-hover"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-fg-secondary">
              <CircleDashed className="size-3 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="truncate">{strings.checks.hasUntestedItems}</span>
            </span>
            <SegmentedControl<ChecksUntestedFilter>
              label={strings.checks.hasUntestedItems}
              hideLabel
              options={[
                { value: "off", label: strings.checks.untestedFilterModes.off },
                { value: "main", label: strings.checks.untestedFilterModes.main },
                { value: "all", label: strings.checks.untestedFilterModes.all },
              ]}
              value={filters.untested}
              onChange={(untested) => updateFilters({ untested })}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label={strings.checks.statusFilterLabel}
              value={filters.status}
              onChange={(event) =>
                updateFilters({ status: event.target.value as CheckStatusFilter })
              }
              className={selectClass}
            >
              <option value="all">{strings.checks.allStatuses}</option>
              <option value="not_passed">{strings.checks.notPassed}</option>
              <option value="failed">{strings.checks.failed}</option>
              <option value="partial">{strings.checks.partial}</option>
              <option value="none">{strings.checks.neverRun}</option>
              <option value="passed">{strings.checks.passed}</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <SegmentedControl<ChecksGroupBy>
              label={strings.checks.groupByLabel}
              hideLabel
              options={[
                { value: "none", label: strings.checks.groupByNone },
                { value: "status", label: strings.checks.groupByStatus },
                { value: "tasks", label: strings.checks.groupByTasks },
              ]}
              value={groupBy}
              onChange={setGroupBy}
            />
            {filteredActive ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
              >
                <X className="size-3" aria-hidden="true" />
                <span>{strings.actions.clearFilters}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
          {checks.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-xl border border-line bg-card p-4">
              <FlaskConical className="size-6 text-fg-muted" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-fg">{strings.checks.emptyTitle}</h2>
              <p className="text-[11px] leading-relaxed text-fg-secondary">
                {strings.checks.emptyBody}
              </p>
            </div>
          ) : flatFiltered.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-xl border border-line bg-card p-4">
              <FlaskConical className="size-6 text-fg-muted" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-fg">{strings.checks.noMatchesTitle}</h2>
              <p className="text-[11px] text-fg-secondary">{strings.checks.noMatchesBody}</p>
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary hover:border-line-strong hover:text-fg"
              >
                <X className="size-3" aria-hidden="true" />
                <span>{strings.actions.clearFilters}</span>
              </button>
            </div>
          ) : groupBy === "none" ? (
            <>
              {waitingFiltered.length > 0 ? (
                <section className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-expanded={!collapsedGroups.has("none:waiting")}
                    onClick={() => toggleGroupCollapsed("none:waiting")}
                    className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] font-semibold tracking-wider text-warning uppercase transition-colors hover:bg-input"
                  >
                    {collapsedGroups.has("none:waiting") ? (
                      <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{strings.checks.waitingHeading}</span>
                    <span className="tabular-nums ml-auto">{waitingFiltered.length}</span>
                  </button>
                  {!collapsedGroups.has("none:waiting") ? (
                    <ul className="flex flex-col gap-1.5">{waitingFiltered.map(renderQueueRow)}</ul>
                  ) : null}
                </section>
              ) : null}
              {libraryFiltered.length > 0 ? (
                <section className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-expanded={!collapsedGroups.has("none:library")}
                    onClick={() => toggleGroupCollapsed("none:library")}
                    className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] font-semibold tracking-wider text-fg-muted uppercase transition-colors hover:bg-input"
                  >
                    {collapsedGroups.has("none:library") ? (
                      <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{strings.checks.libraryHeading}</span>
                    <span className="tabular-nums ml-auto">{libraryFiltered.length}</span>
                  </button>
                  {!collapsedGroups.has("none:library") ? (
                    <ul className="flex flex-col gap-1.5">{libraryFiltered.map(renderQueueRow)}</ul>
                  ) : null}
                </section>
              ) : null}
            </>
          ) : (
            groups.map((group) => {
              const groupKey = `${group.kind}:${group.key}`
              const collapsed = collapsedGroups.has(groupKey)
              const { label, pillClass } = groupPresentation(group)
              return (
                <section key={groupKey} className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() => toggleGroupCollapsed(groupKey)}
                    className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-input"
                  >
                    {collapsed ? (
                      <ChevronRight className="size-3.5 text-fg-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3.5 text-fg-muted" aria-hidden="true" />
                    )}
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${pillClass}`}
                    >
                      {label}
                    </span>
                    <span className="tabular-nums ml-auto text-[11px] text-fg-muted">
                      {group.items.length}
                    </span>
                  </button>
                  {!collapsed ? (
                    <ul className="flex flex-col gap-1.5">{group.items.map(renderQueueRow)}</ul>
                  ) : null}
                </section>
              )
            })
          )}
        </div>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={strings.checks.resizeRail}
          aria-valuemin={CHECKS_RAIL_MIN_WIDTH}
          aria-valuemax={railMaxWidth}
          aria-valuenow={effectiveRailWidth}
          data-tooltip={strings.checks.resizeRail}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return
            }
            event.preventDefault()
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            railDragRef.current = {
              startX: event.clientX,
              startWidth: effectiveRailWidth,
              lastWidth: null,
            }
            setIsResizingRail(true)
          }}
          onPointerMove={(event) => {
            const drag = railDragRef.current
            if (!drag) {
              return
            }
            const nextWidth = clampChecksRailWidth(
              drag.startWidth + event.clientX - drag.startX,
              containerWidth,
            )
            drag.lastWidth = nextWidth
            setPreviewRailWidth(nextWidth)
          }}
          onPointerUp={(event) => {
            const drag = railDragRef.current
            railDragRef.current = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
            setIsResizingRail(false)
            setPreviewRailWidth(null)
            if (drag?.lastWidth != null) {
              setChecksRailWidth(drag.lastWidth)
            }
          }}
          onPointerCancel={() => {
            railDragRef.current = null
            setIsResizingRail(false)
            setPreviewRailWidth(null)
          }}
          onDoubleClick={() => {
            setPreviewRailWidth(null)
            setChecksRailWidth(null)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault()
              const step =
                event.key === "ArrowRight" ? CHECKS_RAIL_RESIZE_STEP : -CHECKS_RAIL_RESIZE_STEP
              setChecksRailWidth(clampChecksRailWidth(effectiveRailWidth + step, containerWidth))
            } else if (event.key === "Enter") {
              event.preventDefault()
              setChecksRailWidth(null)
            }
          }}
          className="group absolute inset-y-0 -right-1.5 z-20 flex w-3 cursor-col-resize touch-none justify-center outline-none"
        >
          <span
            aria-hidden="true"
            className={`my-3 w-0.5 rounded-full transition-colors ${
              isResizingRail
                ? "bg-accent-fill"
                : "bg-transparent group-hover:bg-line-strong group-focus-visible:bg-accent-fill"
            }`}
          />
        </div>
      </aside>

      {/* Right Live Workspace Pane */}
      <section className="flex min-h-0 flex-1 flex-col bg-bg">
        {composing ? (
          <>
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FlaskConical className="size-4 text-accent" aria-hidden="true" />
                <span>{strings.checks.createCheck}</span>
              </h2>
            </header>
            <CheckEditorPane
              key="create-check"
              projectUid={project.uid}
              mode="create"
              onCancel={() => {
                setComposing(false)
                setTab("run")
              }}
              onSaved={(saved) => {
                setComposing(false)
                setSelectedCheckId(saved.id)
                setTab("run")
              }}
            />
          </>
        ) : !activeSummary ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
            <FlaskConical className="size-8 text-fg-muted" aria-hidden="true" />
            <p className="text-xs text-fg-muted">{strings.checks.selectCheckEmpty}</p>
          </div>
        ) : (
          <>
            <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <FlaskConical
                    className={`size-4 shrink-0 ${
                      activeIsOutstanding ? "text-warning" : "text-success"
                    }`}
                    aria-hidden="true"
                  />
                  <h2 className="min-w-0 truncate text-sm font-semibold text-fg">
                    {activeSummary.check.title}
                  </h2>
                  {activeIsOutstanding ? (
                    <span className="inline-flex h-5 shrink-0 items-center rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] leading-none font-medium text-warning">
                      {strings.checks.needsTesting}
                    </span>
                  ) : (
                    <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-success-border bg-success-soft px-1.5 text-[11px] leading-none font-medium text-success">
                      <Check className="size-2.5 shrink-0" aria-hidden="true" />
                      <span>{strings.checks.verifiedBadge}</span>
                    </span>
                  )}
                  {activeIsLegacy ? (
                    <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-line bg-input px-1.5 text-[11px] leading-none font-medium text-fg-secondary">
                      <FileText className="size-3 shrink-0" aria-hidden="true" />
                      <span>{strings.checks.legacyBadge}</span>
                    </span>
                  ) : null}
                </div>

                {activeSummary.check.tasks.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {activeSummary.check.tasks.map((id) => {
                      const record = taskRecord(id)
                      const isGated = activeSummary.outstanding_for.includes(id)
                      return (
                        <span key={id} className="inline-flex min-w-0 items-center gap-1.5">
                          <TaskReference
                            as="button"
                            type="button"
                            taskId={id}
                            projectUid={project.uid}
                            record={record}
                            onClick={() => record && onSelectTask(record)}
                            className="shrink-0 rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-accent hover:underline"
                          >
                            <TaskId id={id} />
                          </TaskReference>
                          {record ? (
                            <span className="max-w-xs truncate text-fg-secondary">
                              {record.task.title}
                            </span>
                          ) : null}
                          {isGated && record?.task.review_since ? (
                            <span className="tabular-nums text-[11px] text-fg-muted">
                              {strings.checks.inReviewSince}{" "}
                              {formatShortDate(record.task.review_since)}
                            </span>
                          ) : null}
                        </span>
                      )
                    })}
                  </div>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-[11px]">
                  {(["run", "history", "edit"] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setTab(item)}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        tab === item ? "bg-active text-fg" : "text-fg-muted hover:text-fg"
                      }`}
                    >
                      {item === "run"
                        ? strings.checks.tabRun
                        : item === "history"
                          ? `${strings.checks.tabHistory} (${activeSummary.check.runs.length})`
                          : strings.checks.tabEdit}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-tooltip={strings.checks.deleteCheck}
                  aria-label={strings.checks.deleteCheck}
                  onClick={() => setDeleteTarget(activeSummary)}
                  className="koma-pressable flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-input text-fg-muted transition-colors hover:border-danger-border hover:text-danger"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </header>

            {tab === "run" ? (
              <CheckRunnerPane
                key={activeSummary.check.id}
                projectUid={project.uid}
                summary={activeSummary}
                gatedTaskIds={activeSummary.outstanding_for}
                otherOutstanding={otherOutstandingChecksFromSummaries(
                  activeSummary.check.id,
                  activeSummary.outstanding_for,
                  checks,
                  (id) => taskRecord(id)?.task.id ?? id,
                )}
                onLiveStatesChange={(states) =>
                  setLiveStatesByCheck((prev) => ({
                    ...prev,
                    [activeSummary.check.id]: states,
                  }))
                }
                onRecorded={(move) => handleRecorded(activeSummary.check.id, move)}
              />
            ) : tab === "history" ? (
              <div className="koma-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
                <CheckHistoryList check={activeSummary.check} />
              </div>
            ) : (
              <CheckEditorPane
                key={`edit-${activeSummary.check.id}`}
                projectUid={project.uid}
                mode="edit"
                check={activeSummary.check}
                onSaved={() => setTab("run")}
              />
            )}
          </>
        )}
      </section>

      {deleteTarget ? (
        <DeleteCheckDialog
          summary={deleteTarget}
          deleting={mutation.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            const target = deleteTarget
            setDeleteTarget(null)
            void mutation
              .mutateAsync({ run: () => deleteCheck(project.uid, target.check.id) })
              .then(() => {
                if (selectedCheckId === target.check.id) {
                  setSelectedCheckId(null)
                }
              })
              .catch(fail)
          }}
        />
      ) : null}
    </div>
  )
}

function DeleteCheckDialog({
  summary,
  deleting,
  onCancel,
  onConfirm,
}: {
  summary: CheckSummary
  deleting: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [onCancel])

  return createPortal(
    <div
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        onCancel()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={strings.checks.deleteCheckHeading}
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-line-strong bg-bg p-4 shadow-2xl"
      >
        <h3 className="text-sm font-semibold text-fg">{strings.checks.deleteCheckHeading}</h3>
        <p className="text-xs leading-relaxed text-fg-secondary">
          {strings.checks.confirmDeleteCheckBody(
            summary.check.title,
            summary.check.tasks.length,
            summary.check.runs.length,
          )}
        </p>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="h-7 rounded-lg border border-danger-border bg-danger-fill px-3 text-xs font-medium text-on-danger transition-colors hover:opacity-90 disabled:opacity-40"
          >
            {strings.checks.confirmDeleteCheckAction}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

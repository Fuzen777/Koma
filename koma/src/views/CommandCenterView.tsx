import { useEffect, useMemo, useRef, useState } from "react"
import {
  Ban,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { CommandCenterSection } from "../bindings/CommandCenterSection"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  COMMAND_CENTER_PRESETS,
  DEFAULT_SECTION_LIMIT,
  collectDistinctTaxonomyOptions,
  computeCommandCenterSummary,
  createCustomSection,
  createSectionFromPreset,
  reorderSections,
  resolveCommandCenterSections,
  sanitizeSelectedProjects,
  selectSectionTasks,
  type CommandCenterPresetId,
} from "../commandCenter"
import {
  countCatchUp,
  countWaiting,
  loadCommandCenterViewState,
  markCatchUpSeen,
  buildTaskLookup,
  saveCommandCenterViewState,
  selectCatchUp,
  selectStartWork,
  selectWaiting,
  COMMAND_CENTER_TABS,
  type CommandCenterTab,
  type CommandCenterViewState,
  type WaitingCheck,
} from "../commandCenterTabs"
import { CommandCenterCheckRunner } from "../components/CommandCenterCheckRunner"
import { CommandCenterProjectFilter } from "../components/CommandCenterProjectFilter"
import { CommandCenterSectionEditor } from "../components/CommandCenterSectionEditor"
import {
  CatchUpPanel,
  StartWorkPanel,
  WaitingOnYouPanel,
} from "../components/CommandCenterTabPanels"
import { CommitTextInput } from "../components/CommitTextInput"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { LabelChip } from "../components/LabelChip"
import { NeedsTestingBucket } from "../components/NeedsTestingBucket"
import { PriorityBadge } from "../components/PriorityBadge"
import { SegmentedControl } from "../components/SegmentedControl"
import { SortableList } from "../components/SortableList"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import { AnimatedCount } from "../components/AnimatedCount"
import { SENT_BACK_LABEL } from "../ephemeralLabels"
import { useOutstandingChecks, usePatchSettings, useSettings, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { tintedBadgeStyle } from "../taxonomyColors"
import {
  findStatusIdByGroup,
  formatLabelName,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
} from "../taskUtils"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"
import { EmptyState } from "../components/EmptyState"

interface CommandCenterViewProps {
  projects: ProjectSummary[]
  tasks: TaskRecord[]
  searchFocusTrigger: number
  onSelectProject: (projectUid: string) => void
  onSelectTask: (record: TaskRecord) => void
}

const STATUS_GROUP_COLOR: Record<StatusGroup, string | null> = {
  triage: "var(--color-group-triage)",
  pending: "var(--color-group-pending)",
  active: "var(--color-group-active)",
  review: "var(--color-group-review)",
  done: "var(--color-success)",
  parked: null,
}

function SortableSectionCard({
  section,
  projects,
  taxonomyOptions,
  editorOpen,
  onToggleEditor,
  onChange,
  onRemove,
}: {
  section: CommandCenterSection
  projects: ReadonlyArray<ProjectSummary>
  taxonomyOptions: {
    types: Array<{ id: string; label: string }>
    labels: Array<{ id: string; label: string }>
  }
  editorOpen: boolean
  onToggleEditor: () => void
  onChange: (next: CommandCenterSection) => void
  onRemove: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(section.id)

  return (
    <div
      {...rowProps}
      className={`flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors ${
        isDragging ? "border-accent-border opacity-85 shadow-lg" : "border-line"
      }`}
    >
      <div className="flex items-center gap-2">
        <Button
          {...handleProps}
          aria-label={strings.projectOrder.dragHandle}
          tooltip={strings.projectOrder.dragHandle}
          className="shrink-0 cursor-grab"
          variant="ghost"
          size="icon-sm"
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </Button>

        <CommitTextInput
          aria-label={strings.commandCenter.sectionTitleLabel}
          value={section.title}
          allowEmpty={false}
          onCommit={(title) => onChange({ ...section, title })}
          size="sm" wrapperClassName="min-w-0 flex-1" className="font-semibold"
        />

        {section.kind === "tasks" ? (
          <Button
            onClick={onToggleEditor}
            aria-expanded={editorOpen}
            className="shrink-0"
            size="sm"
          >
            <SlidersHorizontal className="size-3" aria-hidden="true" />
            <span>
              {editorOpen ? strings.commandCenter.hideFilters : strings.commandCenter.editFilters}
            </span>
            {editorOpen ? (
              <ChevronUp className="size-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3" aria-hidden="true" />
            )}
          </Button>
        ) : null}

        <Button
          onClick={onRemove}
          aria-label={strings.commandCenter.removeSection}
          tooltip={strings.commandCenter.removeSection}
          className="shrink-0"
          size="icon-sm"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {section.kind === "needs_testing" ? (
        <p className="text-xs text-fg-muted">{strings.commandCenter.needsTestingCustomizeHint}</p>
      ) : editorOpen ? (
        <CommandCenterSectionEditor
          section={section}
          projects={projects}
          types={taxonomyOptions.types}
          labels={taxonomyOptions.labels}
          onChange={onChange}
        />
      ) : null}
    </div>
  )
}

export function CommandCenterView({
  projects,
  tasks,
  searchFocusTrigger,
  onSelectProject,
  onSelectTask,
}: CommandCenterViewProps) {
  const [search, setSearch] = useState("")
  const [quickWinOnly, setQuickWinOnly] = useState(false)
  const [customizing, setCustomizing] = useState(false)
  const [viewState, setViewState] = useState(loadCommandCenterViewState)
  const [runningCheck, setRunningCheck] = useState<WaitingCheck | null>(null)
  const [expandedEditors, setExpandedEditors] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<string>>(() => new Set())

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const projectConfigMap = useMemo(() => {
    const map = new Map<string, ProjectConfig>()
    for (const proj of projects) {
      map.set(proj.uid, proj.config)
    }
    return map
  }, [projects])

  const visibleProjectSet = useMemo(() => new Set(projects.map((p) => p.uid)), [projects])

  // Archived projects stay out of the Command Center even if allTasks includes their tasks.
  const visibleTasks = useMemo(
    () => tasks.filter((rec) => visibleProjectSet.has(rec.project_uid)),
    [tasks, visibleProjectSet],
  )

  const selectedProjects = useMemo(
    () => sanitizeSelectedProjects(settings?.command_center_projects, projects),
    [settings?.command_center_projects, projects],
  )
  const selectedProjectSet = useMemo(() => new Set(selectedProjects), [selectedProjects])

  const sections = useMemo(
    () => resolveCommandCenterSections(settings?.command_center_sections),
    [settings?.command_center_sections],
  )

  const taxonomyOptions = useMemo(() => collectDistinctTaxonomyOptions(projects), [projects])

  const summary = useMemo(
    () => computeCommandCenterSummary(visibleTasks, selectedProjects),
    [visibleTasks, selectedProjects],
  )

  const { data: outstanding } = useOutstandingChecks()
  const lookup = useMemo(() => buildTaskLookup(tasks), [tasks])
  const scope = useMemo(
    () => ({ projectUids: selectedProjectSet, search }),
    [selectedProjectSet, search],
  )
  const waiting = useMemo(
    () =>
      selectWaiting(
        (outstanding ?? []).filter((item) => visibleProjectSet.has(item.project_uid)),
        visibleTasks,
        lookup,
        scope,
      ),
    [outstanding, visibleProjectSet, visibleTasks, lookup, scope],
  )
  const startWork = useMemo(() => selectStartWork(projects, scope), [projects, scope])
  const readyCount = startWork.reduce((total, project) => total + project.agent_ready_count, 0)
  const seenAt = settings?.command_center_seen_at
  const seenProjects = settings?.command_center_seen_projects
  const seen = useMemo(
    () => ({ command_center_seen_at: seenAt, command_center_seen_projects: seenProjects }),
    [seenAt, seenProjects],
  )
  const catchUp = useMemo(
    () => selectCatchUp(visibleTasks, seen, scope),
    [visibleTasks, seen, scope],
  )

  const filteredBaseTasks = useMemo(() => {
    return visibleTasks.filter((rec) => {
      if (selectedProjectSet.size > 0 && !selectedProjectSet.has(rec.project_uid)) {
        return false
      }
      if (quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })
  }, [visibleTasks, selectedProjectSet, quickWinOnly, search])

  const reportSaveError = (error: unknown) => {
    pushToast({
      tone: "error",
      title: strings.commandCenter.saveFailedTitle,
      message: formatApiError(error),
    })
  }

  const changeViewState = (next: CommandCenterViewState) => {
    setViewState(next)
    saveCommandCenterViewState(next)
  }

  const toggleGroup = (groupId: string) => {
    const { foldedGroups } = viewState
    changeViewState({
      ...viewState,
      foldedGroups: foldedGroups.includes(groupId)
        ? foldedGroups.filter((folded) => folded !== groupId)
        : [...foldedGroups, groupId],
    })
  }

  const copyCommand = (text: string, copiedTitle: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => pushToast({ tone: "success", title: copiedTitle, message: text }))
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.projectMenu.copyFailedTitle,
          message: formatApiError(error),
        }),
      )
  }

  const markSeen = () => {
    patchSettings.mutate(markCatchUpSeen(catchUp, seen, selectedProjectSet), {
      onError: reportSaveError,
      onSuccess: () =>
        pushToast({
          tone: "success",
          title: strings.commandCenter.markedAsSeenTitle,
          action: {
            label: strings.actions.undo,
            onClick: () => patchSettings.mutate(seen, { onError: reportSaveError }),
          },
        }),
    })
  }

  const removeAllSections = () => {
    const previous = settings?.command_center_sections
    patchSettings.mutate(
      { command_center_sections: undefined },
      {
        onError: reportSaveError,
        onSuccess: () =>
          pushToast({
            tone: "success",
            title: strings.commandCenter.sectionsRemovedTitle,
            action: { label: strings.actions.undo, onClick: () => saveSections(previous) },
          }),
      },
    )
  }

  const saveSections = (next: CommandCenterSection[] | undefined) => {
    patchSettings.mutate({ command_center_sections: next }, { onError: reportSaveError })
  }

  const saveSelectedProjects = (next: string[]) => {
    patchSettings.mutate({ command_center_projects: next }, { onError: reportSaveError })
  }

  const handleAddPreset = (presetId: CommandCenterPresetId) => {
    const created = createSectionFromPreset(
      presetId,
      sections.map((section) => section.id),
    )
    saveSections([...sections, created])
  }

  const handleAddCustom = () => {
    const created = createCustomSection(sections.map((section) => section.id))
    setExpandedEditors((prev) => new Set(prev).add(created.id))
    saveSections([...sections, created])
  }

  const moveToGroup = (
    record: TaskRecord,
    targetGroup: StatusGroup,
    fallbackGroup?: StatusGroup,
    addLabels?: string[],
  ) => {
    const config = projectConfigMap.get(record.project_uid)
    if (!config) {
      return
    }
    const targetStatus =
      findStatusIdByGroup(config, targetGroup) ??
      (fallbackGroup ? findStatusIdByGroup(config, fallbackGroup) : null)
    if (!targetStatus) {
      return
    }
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: record.project_uid,
        input: { status: targetStatus, add_labels: addLabels },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  const renderRowActions = (item: TaskRecord) => {
    switch (item.status_group) {
      case "review":
        return (
          <>
            <ExpandingIconButton
              actionId="sendBack"
              label={strings.actions.sendBack}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending", "triage", [SENT_BACK_LABEL])
              }}
            />
            <ExpandingIconButton
              actionId="markDone"
              label={strings.actions.markDone}
              size="sm"
              tone="success"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "done")
              }}
            />
          </>
        )
      case "active":
        return (
          <>
            <ExpandingIconButton
              actionId="parkTask"
              label={strings.actions.parkTask}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="sendToReview"
              label={strings.actions.sendToReview}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "review", "done")
              }}
            />
          </>
        )
      case "triage":
        return (
          <>
            <ExpandingIconButton
              actionId="parkTask"
              label={strings.actions.parkTask}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="moveToPending"
              label={strings.actions.moveToPending}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "active")
              }}
            />
          </>
        )
      case "pending":
        return (
          <>
            <ExpandingIconButton
              actionId="parkTask"
              label={strings.actions.parkTask}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "active")
              }}
            />
          </>
        )
      case "parked":
        return (
          <>
            <ExpandingIconButton
              actionId="moveToPending"
              label={strings.actions.moveToPending}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="sm"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "active")
              }}
            />
          </>
        )
      case "done":
        return null
    }
  }

  const renderTaskSection = (section: CommandCenterSection) => {
    const matched = selectSectionTasks(section, filteredBaseTasks, tasks)
    const limit = Math.max(1, section.limit ?? DEFAULT_SECTION_LIMIT)
    const showAll = expandedRows.has(section.id)
    const displayed = showAll ? matched : matched.slice(0, limit)
    const hiddenCount = Math.max(0, matched.length - displayed.length)
    const showGroupBadge = (section.status_groups?.length ?? 0) !== 1

    return (
      <section
        key={section.id}
        className="flex min-h-0 flex-col gap-2.5 rounded-xl border border-line bg-card p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-sm font-semibold text-fg">{section.title}</h2>
          <span className="tabular-nums shrink-0 rounded-full bg-input px-2 py-0.5 text-xs text-fg-secondary">
            <AnimatedCount value={matched.length} />
          </span>
        </div>

        {matched.length === 0 ? (
          <p className="py-4 text-xs text-fg-muted">{strings.commandCenter.emptyBucket}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {displayed.map((item) => {
              const config = projectConfigMap.get(item.project_uid)
              const blocked = isTaskBlocked(item, tasks)

              return (
                <TaskReference
                  as="div"
                  key={item.internal_uid}
                  taskId={item.task.id}
                  projectUid={item.project_uid}
                  record={item}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectTask(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      onSelectTask(item)
                    }
                  }}
                  className="flex cursor-pointer flex-col gap-2 rounded-xl border border-line bg-input/60 p-3 text-left transition-colors hover:border-line-strong hover:bg-input"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <TaskId
                        id={item.task.id}
                        projectUid={item.project_uid}
                        tintPrefix
                        className="font-mono text-xs font-medium text-fg-secondary"
                      />
                      <button
                        type="button"
                        data-tooltip={strings.commandCenter.openProjectTitle}
                        onClick={(event) => {
                          event.stopPropagation()
                          onSelectProject(item.project_uid)
                        }}
                        data-tone="neutral"
                        className="fui-badge truncate"
                      >
                        {item.project_name}
                      </button>
                      {showGroupBadge ? (
                        <span
                          style={tintedBadgeStyle(STATUS_GROUP_COLOR[item.status_group])}
                          data-tone={STATUS_GROUP_COLOR[item.status_group] ? undefined : "neutral"}
                          className="fui-badge"
                        >
                          {strings.statuses[item.status_group]}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <PriorityBadge priority={item.task.priority} />
                    </div>
                  </div>

                  <p className="line-clamp-2 text-[13px] leading-snug font-medium text-fg">
                    {item.task.title}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <TypeBadge typeId={item.task.type} projectConfig={config} />
                      {blocked ? (
                        <span data-tone="error" className="fui-badge">
                          <Ban className="size-2.5" aria-hidden="true" />
                          <span>{strings.task.blocked}</span>
                        </span>
                      ) : null}
                      {item.task.labels.map((labelId) => (
                        <LabelChip
                          key={labelId}
                          labelId={labelId}
                          labelText={formatLabelName(config, labelId)}
                          projectConfig={config}
                        />
                      ))}
                      {item.task.comments.length > 0 ? (
                        <span className="tabular-nums inline-flex items-center gap-1 px-1 text-xs text-fg-muted">
                          <MessageSquare className="size-3" aria-hidden="true" />
                          <span>{item.task.comments.length}</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1">{renderRowActions(item)}</div>
                  </div>
                </TaskReference>
              )
            })}
          </div>
        )}

        {matched.length > limit ? (
          <Button
            onClick={() =>
              setExpandedRows((prev) => {
                const next = new Set(prev)
                if (next.has(section.id)) {
                  next.delete(section.id)
                } else {
                  next.add(section.id)
                }
                return next
              })
            }
            className="mt-auto"
            size="sm"
          >
            {showAll
              ? strings.commandCenter.showLess
              : `${strings.commandCenter.showMore} (+${hiddenCount} ${strings.commandCenter.moreSuffix})`}
          </Button>
        ) : null}
      </section>
    )
  }

  const taskSectionCount = sections.filter((section) => section.kind === "tasks").length
  const gridClass =
    taskSectionCount <= 1
      ? "grid gap-4 grid-cols-1"
      : taskSectionCount === 2
        ? "grid gap-4 xl:grid-cols-2"
        : "grid gap-4 xl:grid-cols-3"

  const summaryItems: Array<{ label: string; count: number; color: string | null }> = [
    {
      label: strings.commandCenter.summaryTriage,
      count: summary.triage,
      color: STATUS_GROUP_COLOR.triage,
    },
    {
      label: strings.commandCenter.summaryPending,
      count: summary.pending,
      color: STATUS_GROUP_COLOR.pending,
    },
    {
      label: strings.commandCenter.summaryActive,
      count: summary.active,
      color: STATUS_GROUP_COLOR.active,
    },
    {
      label: strings.commandCenter.summaryReview,
      count: summary.review,
      color: STATUS_GROUP_COLOR.review,
    },
    {
      label: strings.commandCenter.summaryDoneThisWeek,
      count: summary.doneThisWeek,
      color: STATUS_GROUP_COLOR.done,
    },
  ]

  const isSearching = search.trim() !== ""
  const panel = {
    configs: projectConfigMap,
    isSearching,
    foldedGroups: viewState.foldedGroups,
    onToggleGroup: toggleGroup,
    onSelectTask,
  }
  const tabCounts: Record<CommandCenterTab, number> = {
    waiting: countWaiting(waiting),
    start: readyCount,
    catchUp: countCatchUp(catchUp),
  }

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-xl font-semibold text-fg">{strings.views.commandCenterTitle}</h1>
        {projects.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {summaryItems.map((entry) => (
              <div
                key={entry.label}
                style={tintedBadgeStyle(entry.color)}
                className="fui-badge h-7! gap-2! rounded-md! px-2.5! text-xs!"
              >
                <span>{entry.label}</span>
                <span className="tabular-nums font-semibold">
                  <AnimatedCount value={entry.count} />
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={strings.views.commandCenterEmptyTitle}
          description={strings.views.commandCenterEmptyBody}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label={strings.commandCenter.viewLabel}
              hideLabel
              value={viewState.tab}
              options={COMMAND_CENTER_TABS.map((tab) => ({
                value: tab,
                label: `${strings.commandCenter.tabs[tab]} ${tabCounts[tab]}`,
              }))}
              onChange={(tab) => changeViewState({ ...viewState, tab })}
            />
            <CommandCenterProjectFilter
              projects={projects}
              selected={selectedProjects}
              onChange={saveSelectedProjects}
            />
            <Input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={strings.commandCenter.filterPlaceholder}
              wrapperClassName="ml-auto w-56"
              leading={<Search className="size-3.5" aria-hidden="true" />}
            />
          </div>

          {viewState.tab === "waiting" ? (
            <WaitingOnYouPanel
              groups={waiting}
              renderReviewActions={renderRowActions}
              onRunCheck={setRunningCheck}
              onCopy={copyCommand}
              {...panel}
            />
          ) : viewState.tab === "start" ? (
            <StartWorkPanel
              projects={startWork}
              isSearching={isSearching}
              onSelectProject={onSelectProject}
              onCopy={copyCommand}
            />
          ) : (
            <CatchUpPanel groups={catchUp} onMarkSeen={markSeen} {...panel} />
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-fg">{strings.commandCenter.yourSections}</h2>
            <div className="flex items-center gap-2">
              {sections.length > 0 && !customizing ? (
                <ExpandingIconButton
                  actionId="quickWin"
                  label={strings.commandCenter.quickWinsOnly}
                  tone={quickWinOnly ? "accent" : "default"}
                  pressed={quickWinOnly}
                  onClick={() => setQuickWinOnly((prev) => !prev)}
                />
              ) : null}
              <Button onClick={() => setCustomizing((prev) => !prev)} active={customizing}>
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>
                  {customizing
                    ? strings.commandCenter.doneCustomizing
                    : strings.commandCenter.customize}
                </span>
              </Button>
            </div>
          </div>
        </>
      )}

      {projects.length === 0 ? null : customizing ? (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-semibold text-fg">{strings.commandCenter.addSection}</h2>
                <p className="text-xs text-fg-muted">{strings.commandCenter.dragSectionHint}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={handleAddCustom}
                  size="sm" active
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{strings.commandCenter.addCustomSection}</span>
                </Button>
                <Button
                  disabled={sections.length === 0}
                  onClick={removeAllSections}
                  size="sm"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>{strings.commandCenter.removeAllSections}</span>
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {COMMAND_CENTER_PRESETS.map((preset) => (
                <button
                  key={preset.presetId}
                  type="button"
                  onClick={() => handleAddPreset(preset.presetId)}
                  className="flex flex-col items-start gap-0.5 rounded-lg border border-line bg-input/60 p-2.5 text-left transition-colors hover:border-line-strong hover:bg-input"
                >
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
                    <Plus className="size-3 text-accent" aria-hidden="true" />
                    <span>{preset.title}</span>
                  </span>
                  <span className="text-xs leading-snug text-fg-muted">
                    {preset.description}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {sections.length === 0 ? (
            <EmptyState title={strings.commandCenter.emptyCustomLayout} />
          ) : (
            <SortableList
              itemIds={sections.map((section) => section.id)}
              withKeyboard
              layout="vertical"
              onReorder={(activeId, overId) =>
                saveSections(reorderSections(sections, activeId, overId))
              }
            >
              <div className="flex flex-col gap-3">
                {sections.map((section) => (
                  <SortableSectionCard
                    key={section.id}
                    section={section}
                    projects={projects}
                    taxonomyOptions={taxonomyOptions}
                    editorOpen={expandedEditors.has(section.id)}
                    onToggleEditor={() =>
                      setExpandedEditors((prev) => {
                        const next = new Set(prev)
                        if (next.has(section.id)) {
                          next.delete(section.id)
                        } else {
                          next.add(section.id)
                        }
                        return next
                      })
                    }
                    onChange={(nextSection) =>
                      saveSections(
                        sections.map((candidate) =>
                          candidate.id === section.id ? nextSection : candidate,
                        ),
                      )
                    }
                    onRemove={() =>
                      saveSections(sections.filter((candidate) => candidate.id !== section.id))
                    }
                  />
                ))}
              </div>
            </SortableList>
          )}
        </div>
      ) : sections.length === 0 ? (
        <p className="-mt-3 text-xs text-fg-muted">{strings.commandCenter.yourSectionsHint}</p>
      ) : (
        <div className={gridClass}>
          {sections.map((section) =>
            section.kind === "needs_testing" ? (
              <NeedsTestingBucket
                key={section.id}
                title={section.title}
                tasks={visibleTasks}
                projectUids={selectedProjectSet}
                onSelectTask={onSelectTask}
                className="col-span-full"
              />
            ) : (
              renderTaskSection(section)
            ),
          )}
        </div>
      )}

      {runningCheck ? (
        <CommandCenterCheckRunner
          check={runningCheck}
          lookup={lookup}
          onOpenTask={(record) => {
            setRunningCheck(null)
            onSelectTask(record)
          }}
          onClose={() => setRunningCheck(null)}
        />
      ) : null}
    </div>
  )
}

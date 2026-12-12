import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react"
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
  toggleSelectedProject,
  type CommandCenterPresetId,
} from "../commandCenter"
import { CommandCenterSectionEditor } from "../components/CommandCenterSectionEditor"
import { CommitTextInput } from "../components/CommitTextInput"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { LabelChip } from "../components/LabelChip"
import { NeedsTestingBucket } from "../components/NeedsTestingBucket"
import { PriorityBadge } from "../components/PriorityBadge"
import { SortableList } from "../components/SortableList"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import { AnimatedCount } from "../components/AnimatedCount"
import { usePatchSettings, useSettings, useUpdateTask } from "../queries"
import { strings } from "../strings"
import {
  findStatusIdByGroup,
  formatLabelName,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
} from "../taskUtils"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"

interface CommandCenterViewProps {
  projects: ProjectSummary[]
  tasks: TaskRecord[]
  searchFocusTrigger: number
  onSelectProject: (projectUid: string) => void
  onSelectTask: (record: TaskRecord) => void
}

const STATUS_BADGE_CLASS: Record<StatusGroup, string> = {
  triage: "border-group-triage-border bg-group-triage-soft text-group-triage",
  pending: "border-group-pending-border bg-group-pending-soft text-group-pending",
  active: "border-group-active-border bg-group-active-soft text-group-active",
  review: "border-group-review-border bg-group-review-soft text-group-review",
  done: "border-success-border bg-success-soft text-success",
  parked: "border-line bg-card text-fg-muted",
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
        <button
          type="button"
          {...handleProps}
          aria-label={strings.projectOrder.dragHandle}
          title={strings.projectOrder.dragHandle}
          className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </button>

        <CommitTextInput
          aria-label={strings.commandCenter.sectionTitleLabel}
          value={section.title}
          allowEmpty={false}
          onCommit={(title) => onChange({ ...section, title })}
          className="h-7 min-w-0 flex-1 rounded border border-line bg-input px-2 text-xs font-semibold text-fg"
        />

        {section.kind === "tasks" ? (
          <button
            type="button"
            onClick={onToggleEditor}
            aria-expanded={editorOpen}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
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
          </button>
        ) : null}

        <button
          type="button"
          onClick={onRemove}
          aria-label={strings.commandCenter.removeSection}
          title={strings.commandCenter.removeSection}
          className="flex size-7 shrink-0 items-center justify-center rounded border border-line bg-input text-fg-muted transition-colors hover:border-danger-border hover:bg-danger-soft hover:text-danger"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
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

  const moveToGroup = (record: TaskRecord, targetGroup: StatusGroup, fallbackGroup?: StatusGroup) => {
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
        input: { status: targetStatus },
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
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending", "triage")
              }}
            />
            <ExpandingIconButton
              actionId="markDone"
              label={strings.actions.markDone}
              size="xs"
              tone="primary"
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
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="sendToReview"
              label={strings.actions.sendToReview}
              size="xs"
              tone="card"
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
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="moveToPending"
              label={strings.actions.moveToPending}
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="xs"
              tone="card"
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
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "parked")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="xs"
              tone="card"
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
              size="xs"
              tone="card"
              onClick={(event) => {
                event.stopPropagation()
                moveToGroup(item, "pending")
              }}
            />
            <ExpandingIconButton
              actionId="startWork"
              label={strings.actions.startWork}
              size="xs"
              tone="card"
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
                        className="font-mono text-[11px] font-medium text-fg-secondary"
                      />
                      <button
                        type="button"
                        title={strings.commandCenter.openProjectTitle}
                        onClick={(event) => {
                          event.stopPropagation()
                          onSelectProject(item.project_uid)
                        }}
                        className="truncate rounded border border-line bg-card px-1.5 py-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                      >
                        {item.project_name}
                      </button>
                      {showGroupBadge ? (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE_CLASS[item.status_group]}`}
                        >
                          {strings.statuses[item.status_group]}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.sync_state !== "synced" ? (
                        <span title={strings.task.divergenceTitle} className="text-warning">
                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                        </span>
                      ) : null}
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
                        <span className="inline-flex h-5 items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 text-[11px] font-medium text-danger">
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
                        <span className="tabular-nums inline-flex items-center gap-1 px-1 text-[11px] text-fg-muted">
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
          <button
            type="button"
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
            className="mt-auto inline-flex h-7 items-center justify-center rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            {showAll
              ? strings.commandCenter.showLess
              : `${strings.commandCenter.showMore} (+${hiddenCount} ${strings.commandCenter.moreSuffix})`}
          </button>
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

  const summaryItems: Array<{ label: string; count: number; badgeClass: string }> = [
    {
      label: strings.commandCenter.summaryTriage,
      count: summary.triage,
      badgeClass: STATUS_BADGE_CLASS.triage,
    },
    {
      label: strings.commandCenter.summaryPending,
      count: summary.pending,
      badgeClass: STATUS_BADGE_CLASS.pending,
    },
    {
      label: strings.commandCenter.summaryActive,
      count: summary.active,
      badgeClass: STATUS_BADGE_CLASS.active,
    },
    {
      label: strings.commandCenter.summaryReview,
      count: summary.review,
      badgeClass: STATUS_BADGE_CLASS.review,
    },
    {
      label: strings.commandCenter.summaryDoneThisWeek,
      count: summary.doneThisWeek,
      badgeClass: STATUS_BADGE_CLASS.done,
    },
  ]

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg">{strings.views.commandCenterTitle}</h1>
          <p className="mt-1 text-sm text-fg-secondary">{strings.views.commandCenterSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={strings.commandCenter.filterPlaceholder}
              className="h-8 w-56 rounded-lg border border-line bg-input pr-2.5 pl-8 text-xs text-fg placeholder:text-fg-muted"
            />
          </div>

          <ExpandingIconButton
            actionId="quickWin"
            label={strings.commandCenter.quickWinsOnly}
            tone={quickWinOnly ? "accent" : "default"}
            pressed={quickWinOnly}
            onClick={() => setQuickWinOnly((prev) => !prev)}
          />

          <button
            type="button"
            aria-pressed={customizing}
            onClick={() => setCustomizing((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              customizing
                ? "border-accent-border bg-accent-soft text-accent"
                : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
            }`}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>
              {customizing ? strings.commandCenter.doneCustomizing : strings.commandCenter.customize}
            </span>
          </button>
        </div>
      </div>

      {projects.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {summaryItems.map((entry) => (
              <div
                key={entry.label}
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium ${entry.badgeClass}`}
              >
                <span>{entry.label}</span>
                <span className="tabular-nums font-semibold">
                  <AnimatedCount value={entry.count} />
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={selectedProjects.length === 0}
              onClick={() => saveSelectedProjects([])}
              className={`h-7 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                selectedProjects.length === 0
                  ? "border-line-strong bg-active text-fg"
                  : "border-line bg-input text-fg-secondary hover:bg-input-hover hover:text-fg"
              }`}
            >
              {strings.commandCenter.allProjects}
            </button>
            {projects.map((proj) => {
              const active = selectedProjectSet.has(proj.uid)
              return (
                <button
                  key={proj.uid}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    saveSelectedProjects(toggleSelectedProject(selectedProjects, proj.uid))
                  }
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-line-strong bg-active text-fg"
                      : "border-line bg-input text-fg-secondary hover:bg-input-hover hover:text-fg"
                  }`}
                >
                  <span>{proj.name}</span>
                  {proj.review_count > 0 ? (
                    <span className="tabular-nums rounded-full bg-accent-fill px-1.5 py-0.5 text-[10px] leading-none text-on-accent">
                      <AnimatedCount value={proj.review_count} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </>
      ) : null}

      {projects.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <Layers className="size-8 text-fg-muted" aria-hidden="true" />
          <h2 className="text-base font-semibold text-fg">
            {strings.views.commandCenterEmptyTitle}
          </h2>
          <p className="text-sm text-fg-secondary">{strings.views.commandCenterEmptyBody}</p>
        </div>
      ) : customizing ? (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-semibold text-fg">{strings.commandCenter.addSection}</h2>
                <p className="text-xs text-fg-muted">{strings.commandCenter.dragSectionHint}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddCustom}
                  className="inline-flex h-7 items-center gap-1 rounded border border-accent-border bg-accent-soft px-2.5 text-xs font-medium text-accent transition-colors hover:bg-active"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{strings.commandCenter.addCustomSection}</span>
                </button>
                <button
                  type="button"
                  disabled={settings?.command_center_sections === undefined}
                  onClick={() => saveSections(undefined)}
                  className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>{strings.commandCenter.resetDefaults}</span>
                </button>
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
                  <span className="text-[11px] leading-snug text-fg-muted">
                    {preset.description}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {sections.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-fg-muted">
              {strings.commandCenter.emptyCustomLayout}
            </p>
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
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-fg-muted">
          {strings.commandCenter.emptyCustomLayout}
        </p>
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
    </div>
  )
}

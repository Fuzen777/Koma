import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Ban,
  Check,
  Layers,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
  Zap,
} from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { HoverPreviewCard } from "../components/HoverPreviewCard"
import { LabelChip } from "../components/LabelChip"
import { PriorityBadge } from "../components/PriorityBadge"
import { type AnchorRect } from "../hoverPreview"
import { useUpdateTask } from "../queries"
import { strings } from "../strings"
import {
  findStatusIdByGroup,
  formatLabelName,
  formatTypeLabel,
  groupCommandCenterTasks,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
  toTaskPreview,
} from "../taskUtils"
import { useToast } from "../toast"

const HOVER_DELAY_MS = 450

interface CommandCenterViewProps {
  projects: ProjectSummary[]
  tasks: TaskRecord[]
  searchFocusTrigger: number
  onSelectProject: (projectUid: string) => void
  onSelectTask: (record: TaskRecord) => void
}

export function CommandCenterView({
  projects,
  tasks,
  searchFocusTrigger,
  onSelectProject,
  onSelectTask,
}: CommandCenterViewProps) {
  const [search, setSearch] = useState("")
  const [projectFilter, setProjectFilter] = useState<string | null>(null)
  const [quickWinOnly, setQuickWinOnly] = useState(false)
  const [hoverState, setHoverState] = useState<{
    record: TaskRecord
    anchor: AnchorRect
  } | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const hoverTimerRef = useRef<number | null>(null)
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current)
      }
    }
  }, [])

  const projectConfigMap = useMemo(() => {
    const map = new Map<string, ProjectConfig>()
    for (const proj of projects) {
      map.set(proj.uid, proj.config)
    }
    return map
  }, [projects])

  const filtered = useMemo(() => {
    return tasks.filter((rec) => {
      if (projectFilter && rec.project_uid !== projectFilter) {
        return false
      }
      if (quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })
  }, [tasks, projectFilter, quickWinOnly, search])

  const buckets = useMemo(() => groupCommandCenterTasks(filtered), [filtered])

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  const handleRowPointerEnter = (record: TaskRecord, element: HTMLElement) => {
    clearHoverTimer()
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      const rect = element.getBoundingClientRect()
      setHoverState({
        record,
        anchor: {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
      })
    }, HOVER_DELAY_MS)
  }

  const handleRowPointerLeave = () => {
    clearHoverTimer()
    setHoverState(null)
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

  const renderBucket = (
    key: "review" | "active" | "triage",
    heading: string,
    items: TaskRecord[],
  ) => (
    <section
      key={key}
      className="flex min-h-0 flex-col gap-2.5 rounded-xl border border-line bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">{heading}</h2>
        <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-xs text-fg-secondary">
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="py-4 text-xs text-fg-muted">{strings.commandCenter.emptyBucket}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item) => {
            const config = projectConfigMap.get(item.project_uid)
            const blocked = isTaskBlocked(item, tasks)

            return (
              <div
                key={item.internal_uid}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTask(item)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    onSelectTask(item)
                  }
                }}
                onPointerEnter={(event) => handleRowPointerEnter(item, event.currentTarget)}
                onPointerLeave={handleRowPointerLeave}
                onPointerDown={handleRowPointerLeave}
                className="flex cursor-pointer flex-col gap-2 rounded-xl border border-line bg-input/60 p-3 text-left transition-colors hover:border-line-strong hover:bg-input"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono text-[11px] font-medium text-fg-secondary">
                      {item.task.id}
                    </span>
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
                    <span className="rounded border border-line bg-card px-1.5 py-0.5 text-[11px] text-fg-muted">
                      {formatTypeLabel(config, item.task.type)}
                    </span>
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
                      />
                    ))}
                    {item.task.comments.length > 0 ? (
                      <span className="tabular-nums inline-flex items-center gap-1 px-1 text-[11px] text-fg-muted">
                        <MessageSquare className="size-3" aria-hidden="true" />
                        <span>{item.task.comments.length}</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1">
                    {key === "review" ? (
                      <>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "pending", "triage")
                          }}
                          title={strings.actions.sendBack}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          <span>{strings.actions.sendBack}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "done")
                          }}
                          title={strings.actions.markDone}
                          className="inline-flex h-6 items-center gap-1 rounded bg-accent-fill px-2 text-[11px] font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
                        >
                          <Check className="size-3" aria-hidden="true" />
                          <span>{strings.actions.markDone}</span>
                        </button>
                      </>
                    ) : null}

                    {key === "active" ? (
                      <>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "parked")
                          }}
                          title={strings.actions.parkTask}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                        >
                          <Archive className="size-3" aria-hidden="true" />
                          <span>{strings.actions.parkTask}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "review", "done")
                          }}
                          title={strings.actions.sendToReview}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                        >
                          <ArrowRight className="size-3" aria-hidden="true" />
                          <span>{strings.actions.sendToReview}</span>
                        </button>
                      </>
                    ) : null}

                    {key === "triage" ? (
                      <>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "parked")
                          }}
                          title={strings.actions.parkTask}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                        >
                          <Archive className="size-3" aria-hidden="true" />
                          <span>{strings.actions.parkTask}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "pending")
                          }}
                          title={strings.actions.moveToPending}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                        >
                          <ArrowRight className="size-3" aria-hidden="true" />
                          <span>{strings.actions.moveToPending}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            moveToGroup(item, "active")
                          }}
                          title={strings.actions.startWork}
                          className="inline-flex h-6 items-center gap-1 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                        >
                          <Play className="size-3" aria-hidden="true" />
                          <span>{strings.actions.startWork}</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )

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

          <button
            type="button"
            aria-pressed={quickWinOnly}
            onClick={() => setQuickWinOnly((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              quickWinOnly
                ? "border-accent-border bg-accent-soft text-accent"
                : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
            }`}
          >
            <Zap className="size-3.5" aria-hidden="true" />
            <span>{strings.commandCenter.quickWinsOnly}</span>
          </button>
        </div>
      </div>

      {projects.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={projectFilter === null}
            onClick={() => setProjectFilter(null)}
            className={`h-7 rounded-md border px-2.5 text-xs font-medium transition-colors ${
              projectFilter === null
                ? "border-line-strong bg-active text-fg"
                : "border-line bg-input text-fg-secondary hover:bg-input-hover hover:text-fg"
            }`}
          >
            {strings.commandCenter.allProjects}
          </button>
          {projects.map((proj) => {
            const active = projectFilter === proj.uid
            return (
              <button
                key={proj.uid}
                type="button"
                aria-pressed={active}
                onClick={() => setProjectFilter(active ? null : proj.uid)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-line-strong bg-active text-fg"
                    : "border-line bg-input text-fg-secondary hover:bg-input-hover hover:text-fg"
                }`}
              >
                <span>{proj.name}</span>
                {proj.review_count > 0 ? (
                  <span className="tabular-nums rounded-full bg-accent-fill px-1.5 py-0.5 text-[10px] leading-none text-on-accent">
                    {proj.review_count}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}

      {projects.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <Layers className="size-8 text-fg-muted" aria-hidden="true" />
          <h2 className="text-base font-semibold text-fg">
            {strings.views.commandCenterEmptyTitle}
          </h2>
          <p className="text-sm text-fg-secondary">{strings.views.commandCenterEmptyBody}</p>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          {renderBucket("review", strings.views.needsReviewHeading, buckets.review)}
          {renderBucket("active", strings.views.activeHeading, buckets.active)}
          {renderBucket("triage", strings.views.needsTriageHeading, buckets.triage)}
        </div>
      )}

      {hoverState ? (
        <HoverPreviewCard
          preview={toTaskPreview(hoverState.record, tasks)}
          anchor={hoverState.anchor}
          projectConfig={projectConfigMap.get(hoverState.record.project_uid)}
          onClose={() => setHoverState(null)}
        />
      ) : null}
    </div>
  )
}

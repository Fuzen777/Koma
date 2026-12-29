import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence } from "motion/react"
import { Archive, RotateCcw, Search } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { LabelChip } from "../components/LabelChip"
import { PriorityBadge } from "../components/PriorityBadge"
import { TaskContextMenu, type TaskMenuTarget } from "../components/TaskContextMenu"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import { isOfferedLabel } from "../ephemeralLabels"
import { useUpdateTask } from "../queries"
import { strings } from "../strings"
import {
  findStatusIdByGroup,
  formatLabelName,
  formatShortDate,
  matchesTaskTextQuery,
  selectArchiveTasks,
} from "../taskUtils"
import { useToast } from "../toast"

type ArchiveSortMode = "closed" | "priority" | "id" | "title"

interface ArchiveViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  searchFocusTrigger: number
  onSelectTask: (record: TaskRecord) => void
}

export function ArchiveView({
  project,
  tasks,
  searchFocusTrigger,
  onSelectTask,
}: ArchiveViewProps) {
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("")
  const [labelFilter, setLabelFilter] = useState<string>("")
  const [sortMode, setSortMode] = useState<ArchiveSortMode>("closed")
  const [cardMenu, setCardMenu] = useState<TaskMenuTarget | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const updateTask = useUpdateTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const reopenStatusId = useMemo(
    () =>
      findStatusIdByGroup(project.config, "pending") ??
      findStatusIdByGroup(project.config, "triage"),
    [project.config],
  )

  const archivedTasks = useMemo(() => {
    const base = selectArchiveTasks(tasks).filter((rec) => {
      if (typeFilter && rec.task.type.toLowerCase() !== typeFilter.toLowerCase()) {
        return false
      }
      if (
        labelFilter &&
        !rec.task.labels.some((l) => l.toLowerCase() === labelFilter.toLowerCase())
      ) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })

    if (sortMode === "closed") {
      return base
    }
    return [...base].sort((a, b) => {
      if (sortMode === "priority") {
        return b.task.priority - a.task.priority || a.task.id.localeCompare(b.task.id)
      }
      if (sortMode === "title") {
        return a.task.title.localeCompare(b.task.title)
      }
      return a.task.id.localeCompare(b.task.id)
    })
  }, [tasks, typeFilter, labelFilter, search, sortMode])

  const handleReopen = (record: TaskRecord) => {
    if (!reopenStatusId) {
      return
    }
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { status: reopenStatusId },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-fg">{strings.archive.title}</h2>
            <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-xs text-fg-secondary">
              {archivedTasks.length}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-fg-secondary">{strings.archive.subtitle}</p>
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
              placeholder={strings.archive.searchPlaceholder}
              className="h-8 w-56 rounded-lg border border-line bg-input pr-2.5 pl-8 text-xs text-fg placeholder:text-fg-muted"
            />
          </div>

          <select
            aria-label={strings.list.columns.type}
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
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
            value={labelFilter}
            onChange={(event) => setLabelFilter(event.target.value)}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
          >
            <option value="">{strings.list.allLabels}</option>
            {project.config.labels
              .filter((label) => isOfferedLabel(label.id, []))
              .map((label) => (
                <option key={label.id} value={label.id}>
                  {label.label}
                </option>
              ))}
          </select>

          <select
            aria-label={strings.archive.sortLabel}
            value={sortMode}
            onChange={(event) => setSortMode(event.target.value as ArchiveSortMode)}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg-secondary"
          >
            <option value="closed">{strings.archive.sortClosedNewest}</option>
            <option value="priority">{strings.archive.sortPriorityHigh}</option>
            <option value="id">{strings.archive.sortIdAsc}</option>
            <option value="title">{strings.archive.sortTitleAsc}</option>
          </select>
        </div>
      </div>

      {archivedTasks.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <Archive className="size-8 text-fg-muted" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-fg">{strings.archive.emptyTitle}</h3>
          <p className="text-xs text-fg-secondary">{strings.archive.emptyBody}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {archivedTasks.map((rec) => (
            <TaskReference
              as="div"
              key={rec.internal_uid}
              taskId={rec.task.id}
              projectUid={rec.project_uid}
              record={rec}
              role="button"
              tabIndex={0}
              onClick={() => onSelectTask(rec)}
              onContextMenu={(event) => {
                event.preventDefault()
                setCardMenu({ record: rec, x: event.clientX, y: event.clientY })
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  onSelectTask(rec)
                }
              }}
              className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 transition-colors hover:border-line-strong"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <TaskId
                  id={rec.task.id}
                  className="shrink-0 font-mono text-xs font-medium text-fg-secondary"
                />
                <span className="truncate text-sm font-medium text-fg">{rec.task.title}</span>
                <TypeBadge
                  typeId={rec.task.type}
                  projectConfig={project.config}
                  className="shrink-0"
                />
                {rec.task.labels.map((labelId) => (
                  <LabelChip
                    key={labelId}
                    labelId={labelId}
                    labelText={formatLabelName(project.config, labelId)}
                    projectConfig={project.config}
                  />
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <PriorityBadge priority={rec.task.priority} />
                <span className="tabular-nums text-xs text-fg-muted">
                  {strings.archive.closedLabel}{" "}
                  {formatShortDate(rec.task.closed_at ?? rec.task.updated_at)}
                </span>
                {reopenStatusId ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      handleReopen(rec)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:bg-input-hover hover:text-fg"
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    <span>{strings.actions.reopenTask}</span>
                  </button>
                ) : null}
              </div>
            </TaskReference>
          ))}
        </div>
      )}

      <AnimatePresence>
        {cardMenu ? (
          <TaskContextMenu
            key="archive-card-menu"
            target={cardMenu}
            projectConfig={project.config}
            onClose={() => setCardMenu(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  )
}

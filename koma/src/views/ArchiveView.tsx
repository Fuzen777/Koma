import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence } from "motion/react"
import { Archive, RotateCcw, Search } from "lucide-react"
import { Button, Select, Input } from "@fuzen/ui/react"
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
import { EmptyState } from "../components/EmptyState"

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
          <Input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={strings.archive.searchPlaceholder}
              wrapperClassName="w-56" leading={<Search className="size-3.5" aria-hidden="true" />}
            />

          <Select
            className="w-auto!"
            ariaLabel={strings.list.columns.type}
            value={typeFilter}
            options={[
              { value: "", label: strings.list.allTypes },
              ...project.config.types.map((item) => ({ value: item.id, label: item.label })),
            ]}
            onChange={(next) => setTypeFilter(next)}
          />

          <Select
            className="w-auto!"
            ariaLabel={strings.list.columns.labels}
            value={labelFilter}
            options={[
              { value: "", label: strings.list.allLabels },
              ...project.config.labels
                .filter((label) => isOfferedLabel(label.id, [])).map((label) => ({ value: label.id, label: label.label })),
            ]}
            onChange={(next) => setLabelFilter(next)}
          />

          <Select
            className="w-auto!"
            ariaLabel={strings.archive.sortLabel}
            value={sortMode}
            options={[
              { value: "closed", label: strings.archive.sortClosedNewest },
              { value: "priority", label: strings.archive.sortPriorityHigh },
              { value: "id", label: strings.archive.sortIdAsc },
              { value: "title", label: strings.archive.sortTitleAsc },
            ]}
            onChange={(next) => setSortMode(next as ArchiveSortMode)}
          />
        </div>
      </div>

      {archivedTasks.length === 0 ? (
        <EmptyState
          icon={Archive}
          title={strings.archive.emptyTitle}
          description={strings.archive.emptyBody}
        />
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
                  <Button
                    onClick={(event) => {
                      event.stopPropagation()
                      handleReopen(rec)
                    }}
                    size="sm"
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    <span>{strings.actions.reopenTask}</span>
                  </Button>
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

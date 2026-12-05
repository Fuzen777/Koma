import { useEffect, useMemo, useRef, useState } from "react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useQueryClient } from "@tanstack/react-query"
import { Archive, Columns3, Plus, Search, Tag, X, Zap } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  applyOptimisticBoardReorder,
  columnDropId,
  columnWidthKey,
  computeBoardReorderPayload,
  groupOpenTasksByType,
  parseColumnDropId,
  resolveDropStatus,
  resolveDropType,
  sortColumnTasks,
  withColumnWidth,
  type BoardGrouping,
} from "../boardMath"
import { ColumnResizeHandle } from "../components/ColumnResizeHandle"
import { ContextMenu } from "../components/ContextMenu"
import { SegmentedControl } from "../components/SegmentedControl"
import { TaskCard } from "../components/TaskCard"
import { TaskContextMenu, type TaskMenuTarget } from "../components/TaskContextMenu"
import {
  queryKeys,
  usePatchSettings,
  useReorderTask,
  useSettings,
  useUpdateTask,
} from "../queries"
import { strings } from "../strings"
import { useSuppressTaskHover } from "../taskHover"
import {
  filterBoardDoneTasks,
  formatStatusLabel,
  getBoardColumns,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
} from "../taskUtils"
import { useToast } from "../toast"

interface ProjectBoardViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  doneBoardDays: number
  doneBoardLimit: number
  searchFocusTrigger: number
  onOpenArchive: () => void
  onSelectTask: (record: TaskRecord) => void
  onNewTaskInStatus: (statusId: string | null, typeId?: string) => void
}

/**
 * Prefers what is under the pointer, cards before columns, so a card dragged into the
 * neighbouring column targets that column instead of the closest corner left behind in its own.
 * Falls back to the closest corners when the pointer is outside every droppable (e.g. a header).
 */
const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args)
  if (pointerHits.length === 0) {
    return closestCorners(args)
  }
  const cardHits = pointerHits.filter((hit) => parseColumnDropId(String(hit.id)) === null)
  return cardHits.length > 0 ? cardHits : pointerHits
}

/** A board column: a status on the Status board, a type on the Type board. */
interface BoardColumnDef {
  id: string
  label: string
  /** Set for status columns only; type columns have no group. */
  statusGroup?: StatusGroup
}

/** Type columns have no manual order, so cards stay put while another card is dragged. */
const keepCardsInPlace: SortingStrategy = () => null

function SortableTaskItem({
  record,
  projectConfig,
  isBlocked,
  disabled,
  onSelect,
  onOpenMenu,
  contextLabel,
}: {
  record: TaskRecord
  projectConfig: ProjectConfig
  isBlocked: boolean
  disabled: boolean
  onSelect: (record: TaskRecord) => void
  onOpenMenu: (record: TaskRecord, point: { x: number; y: number }) => void
  contextLabel?: string
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: record.internal_uid,
    disabled,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={disabled ? undefined : "touch-none"}
    >
      <TaskCard
        record={record}
        projectConfig={projectConfig}
        isBlocked={isBlocked}
        isDragging={isDragging}
        onSelect={onSelect}
        onOpenMenu={onOpenMenu}
        contextLabel={contextLabel}
      />
    </div>
  )
}

function BoardColumn({
  column,
  projectConfig,
  cards,
  totalCount,
  hiddenDoneCount,
  allTasks,
  dragDisabled,
  isDropTarget,
  onOpenArchive,
  onSelectTask,
  onNewTask,
  onOpenColumnMenu,
  onOpenCardMenu,
  minWidth,
  isLastColumn,
  onPreviewWidth,
  onCommitWidth,
}: {
  column: BoardColumnDef
  projectConfig: ProjectConfig
  cards: TaskRecord[]
  totalCount: number
  hiddenDoneCount: number
  allTasks: TaskRecord[]
  dragDisabled: boolean
  isDropTarget: boolean
  onOpenArchive: () => void
  onSelectTask: (record: TaskRecord) => void
  onNewTask: () => void
  onOpenColumnMenu: (point: { x: number; y: number }) => void
  onOpenCardMenu: (record: TaskRecord, point: { x: number; y: number }) => void
  /** Minimum width in px; 0 is auto. */
  minWidth: number
  isLastColumn: boolean
  onPreviewWidth: (width: number) => void
  onCommitWidth: (width: number | null) => void
}) {
  const sectionRef = useRef<HTMLElement | null>(null)
  const newTaskLabel = `${strings.board.newTaskInColumn} ${column.label}`
  const { setNodeRef } = useDroppable({
    id: columnDropId(column.id),
  })

  return (
    <section
      ref={sectionRef}
      style={minWidth > 0 ? { minWidth } : undefined}
      onContextMenu={(event) => {
        // Cards open their own menu and mark the event handled.
        if (event.defaultPrevented) {
          return
        }
        event.preventDefault()
        onOpenColumnMenu({ x: event.clientX, y: event.clientY })
      }}
      className={`relative flex h-full min-w-72 flex-1 basis-0 flex-col rounded-xl border transition-colors ${
        isDropTarget
          ? "border-accent-border bg-accent-soft/40"
          : "border-line bg-card/60"
      }`}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[13px] font-semibold text-fg">{column.label}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-[11px] font-medium text-fg-secondary">
            {totalCount}
          </span>
          <button
            type="button"
            aria-label={newTaskLabel}
            title={newTaskLabel}
            onClick={onNewTask}
            className="flex size-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        ref={setNodeRef}
        className="koma-scroll flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto p-2.5"
      >
        <SortableContext
          items={cards.map((c) => c.internal_uid)}
          strategy={column.statusGroup ? verticalListSortingStrategy : keepCardsInPlace}
        >
          {cards.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-fg-muted">
              {strings.board.emptyColumn}
            </div>
          ) : (
            cards.map((card) => (
              <SortableTaskItem
                key={card.internal_uid}
                record={card}
                projectConfig={projectConfig}
                isBlocked={isTaskBlocked(card, allTasks)}
                disabled={dragDisabled}
                onSelect={onSelectTask}
                onOpenMenu={onOpenCardMenu}
                contextLabel={
                  column.statusGroup ? undefined : formatStatusLabel(projectConfig, card.task.status)
                }
              />
            ))
          )}
        </SortableContext>

        {column.statusGroup === "done" && hiddenDoneCount > 0 ? (
          <button
            type="button"
            onClick={onOpenArchive}
            className="mt-1 inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:bg-input-hover hover:text-fg"
          >
            <Archive className="size-3.5" aria-hidden="true" />
            <span>
              {strings.board.viewOlderPrefix} {hiddenDoneCount} {strings.board.viewOlderSuffix}
            </span>
          </button>
        ) : null}
      </div>

      <ColumnResizeHandle
        label={strings.board.resizeColumn}
        minWidth={minWidth}
        getCurrentWidth={() => sectionRef.current?.getBoundingClientRect().width ?? 0}
        onPreview={onPreviewWidth}
        onCommit={onCommitWidth}
        isLastColumn={isLastColumn}
      />
    </section>
  )
}

export function ProjectBoardView({
  project,
  tasks,
  doneBoardDays,
  doneBoardLimit,
  searchFocusTrigger,
  onOpenArchive,
  onSelectTask,
  onNewTaskInStatus,
}: ProjectBoardViewProps) {
  const [search, setSearch] = useState("")
  const [quickWinOnly, setQuickWinOnly] = useState(false)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  useSuppressTaskHover("board-drag", activeTaskId !== null)
  const [dropColumnId, setDropColumnId] = useState<string | null>(null)
  const [cardMenu, setCardMenu] = useState<TaskMenuTarget | null>(null)
  const [columnMenu, setColumnMenu] = useState<{
    column: BoardColumnDef
    x: number
    y: number
  } | null>(null)
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const updateTask = useUpdateTask()
  const typeViewProjects = settings?.board_type_view_projects ?? []
  const grouping: BoardGrouping = typeViewProjects.includes(project.uid) ? "type" : "status"

  const handleGroupingChange = (next: BoardGrouping) => {
    const others = typeViewProjects.filter((uid) => uid !== project.uid)
    patchSettings.mutate(
      { board_type_view_projects: next === "type" ? [...others, project.uid] : others },
      {
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.board.groupBySaveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )
  }

  /** The column being resized and its width, shown until the saved width comes back. */
  const [draftWidth, setDraftWidth] = useState<{ key: string; width: number } | null>(null)
  const allColumnWidths = settings?.board_column_widths ?? {}
  const projectColumnWidths = allColumnWidths[project.uid] ?? {}
  const columnMinWidth = (key: string) =>
    draftWidth?.key === key ? draftWidth.width : (projectColumnWidths[key] ?? 0)

  const saveColumnWidth = (key: string, width: number | null) => {
    setDraftWidth(width === null ? null : { key, width })
    patchSettings.mutate(
      { board_column_widths: withColumnWidth(allColumnWidths, project.uid, key, width) },
      {
        onSettled: () => setDraftWidth(null),
        onError: (error) =>
          pushToast({
            tone: "error",
            title: strings.board.columnWidthSaveFailedTitle,
            message: formatApiError(error),
          }),
      },
    )
  }

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const queryClient = useQueryClient()
  const reorderTask = useReorderTask()
  const { pushToast } = useToast()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [searchFocusTrigger])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const statusColumns = useMemo(() => getBoardColumns(project.config), [project.config])
  const isFiltered = search.trim().length > 0 || quickWinOnly

  const columns: BoardColumnDef[] = useMemo(
    () =>
      grouping === "type"
        ? project.config.types.map((taskType) => ({ id: taskType.id, label: taskType.label }))
        : statusColumns.map((status) => ({
            id: status.id,
            label: status.label,
            statusGroup: status.group,
          })),
    [grouping, project.config.types, statusColumns],
  )

  const openNewTaskInColumn = (column: BoardColumnDef) => {
    if (column.statusGroup) {
      onNewTaskInStatus(column.id)
    } else {
      onNewTaskInStatus(null, column.id)
    }
  }

  const filteredTasks = useMemo(() => {
    if (!isFiltered) {
      return tasks
    }
    return tasks.filter((rec) => {
      if (quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })
  }, [tasks, isFiltered, quickWinOnly, search])

  const tasksByType = useMemo(
    () => groupOpenTasksByType(filteredTasks, project.config),
    [filteredTasks, project.config],
  )

  const activeTask = useMemo(
    () => (activeTaskId ? tasks.find((t) => t.internal_uid === activeTaskId) ?? null : null),
    [tasks, activeTaskId],
  )

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTaskId(String(event.active.id))
  }

  const handleDragOver = (event: DragOverEvent) => {
    const overId = event.over ? String(event.over.id) : null
    setDropColumnId(
      grouping === "type" ? resolveDropType(tasks, overId) : resolveDropStatus(tasks, overId),
    )
  }

  const handleDragCancel = () => {
    setActiveTaskId(null)
    setDropColumnId(null)
  }

  const changeTypeByDrop = async (activeId: string, overId: string) => {
    const record = tasks.find((t) => t.internal_uid === activeId)
    const targetType = resolveDropType(tasks, overId)
    if (!record || !targetType || targetType.toLowerCase() === record.task.type.toLowerCase()) {
      return
    }
    const cacheKey = queryKeys.tasks({ project_uid: project.uid, include_archived: true })
    const previousTasks = queryClient.getQueryData<TaskRecord[]>(cacheKey)
    queryClient.setQueryData<TaskRecord[]>(cacheKey, (current) =>
      current?.map((row) =>
        row.internal_uid === activeId ? { ...row, task: { ...row.task, type: targetType } } : row,
      ),
    )
    try {
      await updateTask.mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { type: targetType },
      })
    } catch (error) {
      if (previousTasks !== undefined) {
        queryClient.setQueryData(cacheKey, previousTasks)
      }
      pushToast({
        tone: "error",
        title: strings.board.changeTypeFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const activeId = String(event.active.id)
    setActiveTaskId(null)
    setDropColumnId(null)
    if (!event.over || isFiltered) {
      return
    }
    if (grouping === "type") {
      await changeTypeByDrop(activeId, String(event.over.id))
      return
    }

    const computed = computeBoardReorderPayload({
      tasks,
      projectUid: project.uid,
      activeInternalUid: activeId,
      overId: String(event.over.id),
    })
    if (!computed) {
      return
    }

    const cacheKey = queryKeys.tasks({ project_uid: project.uid, include_archived: true })
    const previousTasks = queryClient.getQueryData<TaskRecord[]>(cacheKey)
    const optimisticNow = new Date().toISOString().replace(/\.\d{3}Z$/, "Z")

    queryClient.setQueryData<TaskRecord[]>(cacheKey, (current) =>
      current
        ? applyOptimisticBoardReorder(
            current,
            computed.input,
            computed.optimisticOrder,
            project.config,
            optimisticNow,
          )
        : current,
    )

    try {
      await reorderTask.mutateAsync(computed.input)
    } catch (error) {
      if (previousTasks !== undefined) {
        queryClient.setQueryData(cacheKey, previousTasks)
      }
      pushToast({
        tone: "error",
        title: strings.board.moveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-6">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label={strings.board.groupBy}
            hideLabel
            options={[
              { value: "status", label: strings.board.groupByStatus },
              { value: "type", label: strings.board.groupByType },
            ]}
            value={grouping}
            onChange={handleGroupingChange}
          />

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
              placeholder={strings.board.searchPlaceholder}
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
            <span>{strings.board.quickWinsOnly}</span>
          </button>

          {isFiltered ? (
            <button
              type="button"
              onClick={() => {
                setSearch("")
                setQuickWinOnly(false)
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>{strings.actions.clearFilters}</span>
            </button>
          ) : null}
        </div>

        {isFiltered ? (
          <p className="text-xs text-fg-muted">{strings.board.dragDisabledNotice}</p>
        ) : grouping === "type" ? (
          <p className="text-xs text-fg-muted">{strings.board.typeBoardNotice}</p>
        ) : null}
      </div>

      {columns.length === 0 ? (
        <div className="flex max-w-lg flex-col items-start gap-2 rounded-xl border border-line bg-card p-6">
          <Columns3 className="size-8 text-fg-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-fg">{strings.board.noColumnsTitle}</h2>
          <p className="text-xs text-fg-secondary">{strings.board.noColumnsBody}</p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragCancel={handleDragCancel}
          onDragEnd={(event) => void handleDragEnd(event)}
        >
          <div className="koma-scroll flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
            {columns.map((column, columnIndex) => {
              const widthKey = columnWidthKey(grouping, column.id)
              const rawColumnTasks =
                grouping === "type"
                  ? (tasksByType.get(column.id.toLowerCase()) ?? [])
                  : sortColumnTasks(
                      filteredTasks.filter(
                        (t) => t.task.status.toLowerCase() === column.id.toLowerCase(),
                      ),
                    )
              const donePartition =
                column.statusGroup === "done"
                  ? filterBoardDoneTasks(rawColumnTasks, doneBoardDays, doneBoardLimit)
                  : { visible: rawColumnTasks, hiddenCount: 0 }

              return (
                <BoardColumn
                  key={column.id}
                  column={column}
                  projectConfig={project.config}
                  cards={donePartition.visible}
                  totalCount={rawColumnTasks.length}
                  hiddenDoneCount={donePartition.hiddenCount}
                  allTasks={tasks}
                  dragDisabled={isFiltered}
                  isDropTarget={
                    activeTaskId !== null &&
                    dropColumnId?.toLowerCase() === column.id.toLowerCase()
                  }
                  onOpenArchive={onOpenArchive}
                  onSelectTask={onSelectTask}
                  onNewTask={() => openNewTaskInColumn(column)}
                  onOpenCardMenu={(record, point) => setCardMenu({ record, ...point })}
                  onOpenColumnMenu={(point) => setColumnMenu({ column, ...point })}
                  minWidth={columnMinWidth(widthKey)}
                  isLastColumn={columnIndex === columns.length - 1}
                  onPreviewWidth={(width) => setDraftWidth({ key: widthKey, width })}
                  onCommitWidth={(width) => saveColumnWidth(widthKey, width)}
                />
              )
            })}
          </div>

          <DragOverlay>
            {activeTask ? (
              <div className="w-full cursor-grabbing">
                <TaskCard
                  record={activeTask}
                  projectConfig={project.config}
                  isBlocked={isTaskBlocked(activeTask, tasks)}
                  isOverlay
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {columnMenu ? (
        <ContextMenu
          x={columnMenu.x}
          y={columnMenu.y}
          onClose={() => setColumnMenu(null)}
          groups={[
            {
              id: "new-task",
              items: [
                {
                  id: "new-task-here",
                  label: strings.board.newTaskHere,
                  icon: <Plus className="size-3.5" aria-hidden="true" />,
                  onSelect: () => openNewTaskInColumn(columnMenu.column),
                },
                ...(columnMenu.column.statusGroup
                  ? [
                      {
                        id: "new-task-with-type",
                        label: strings.board.newTaskWithType,
                        icon: <Tag className="size-3.5" aria-hidden="true" />,
                        submenu: project.config.types.map((taskType) => ({
                          id: `type-${taskType.id}`,
                          label: taskType.label,
                          onSelect: () => onNewTaskInStatus(columnMenu.column.id, taskType.id),
                        })),
                      },
                    ]
                  : []),
              ],
            },
          ]}
        />
      ) : null}

      {cardMenu ? (
        <TaskContextMenu
          target={cardMenu}
          projectConfig={project.config}
          onClose={() => setCardMenu(null)}
        />
      ) : null}

    </div>
  )
}

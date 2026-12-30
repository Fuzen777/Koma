import {
  createContext,
  useContext, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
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
  defaultAnimateLayoutChanges,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useQueryClient } from "@tanstack/react-query"
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Columns3,
  EyeOff,
  Layers,
  List,
  Plus,
  Search,
  Tag,
  X,
} from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { CustomBoardColumn } from "../bindings/CustomBoardColumn"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SortPrefs } from "../bindings/SortPrefs"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  HIDDEN_COLUMN_DRAG_KIND,
  applyOptimisticBoardReorder,
  buildCustomBoard,
  collectOffBoardMatches,
  columnDropId,
  columnWidthKey,
  computeContainerReorder,
  defaultSubGroups,
  formatOffBoardBreakdown,
  groupOpenTasksByType,
  isBoardColumnVisible,
  moveSubGroup,
  orderSubGroups,
  otherAxis,
  parseColumnDropId,
  parseSubGroupDropId,
  reorderCustomColumnSubGroups,
  resolveBoardDoneCutoff,
  landingSubGroupId,
  resolveBoardDropTarget,
  resolveDropFields,
  sortColumnTasks,
  splitIntoSubGroups,
  subGroupDropId,
  toggleCustomColumnSubGroupByType,
  withColumnWidth,
  type BoardAxis,
  type BoardDropTarget,
  type BoardGrouping,
  type SubGroupDef,
} from "../boardMath"
import { resolveHideEmptyTriageColumn, useBoardViewPrefs } from "../boardViewPrefs"
import { canOverrideColumnSort, resolveColumnSort, setColumnSortOverride } from "../columnSort"
import { isOngoing } from "../ongoing"
import { AnimatedCount } from "../components/AnimatedCount"
import { ColumnResizeHandle } from "../components/ColumnResizeHandle"
import { ContextMenu } from "../components/ContextMenu"
import { EffortFilterSelect } from "../components/EffortBadge"
import { ExpandingIconButton } from "../components/ExpandingIconButton"
import { HiddenColumnStrip } from "../components/HiddenColumnStrip"
import { LabelIcon } from "../components/LabelIcon"
import { SubprojectBadge, SubprojectFilterSelect } from "../components/SubprojectControls"
import { SegmentedControl } from "../components/SegmentedControl"
import { SortControl } from "../components/SortControl"
import { StatusPill } from "../components/StatusPill"
import { TaskCard } from "../components/TaskCard"
import { TaskContextMenu, type TaskMenuTarget } from "../components/TaskContextMenu"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import {
  queryKeys,
  usePatchSettings,
  useReorderTask,
  useUpdateTask,
} from "../queries"
import { matchesEffortFilter, type EffortFilterValue } from "../effort"
import { isConcern, withoutConcernType } from "../concerns"
import { resolveBoardColumnColor, tintedColumnStyle } from "../taxonomyColors"
import {
  BOARD_CARD_MOTION,
  MOTION_EASE,
  MOTION_EXIT_DURATION,
  COLLAPSE_MOTION,
  getBoardDropAnimation,
  shouldAnimateBoardLayout,
} from "../motion"
import { strings } from "../strings"
import { matchesSubprojectFilter } from "../subprojects"
import { useSuppressTaskHover } from "../taskHover"
import { SORT_KEYS, defaultDescending, isManualSort, sortTasks } from "../taskSort"
import {
  filterBoardDoneTasks,
  formatStatusLabel,
  getBoardColumns,
  hasActiveQuickWin,
  isTaskBlocked,
  matchesTaskTextQuery,
} from "../taskUtils"
import { useToast } from "../toast"
import { EmptyState } from "../components/EmptyState"

interface ProjectBoardViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  /** Full project task list used for cross-folder blocker resolution when viewing a subproject folder. */
  allProjectTasks?: TaskRecord[]
  inSubprojectFolder?: boolean
  doneBoardDays: number
  doneBoardLimit: number
  searchFocusTrigger: number
  onOpenArchive: () => void
  onSelectTask: (record: TaskRecord) => void
  onNewTaskInStatus: (statusId: string | null, typeId?: string) => void
  /** Opens the List with only these tasks: the open work the Custom board leaves out. */
  onShowHiddenTasks: (internalUids: string[]) => void
  /** Subproject the board is filtered to (`none` = tasks without one); kept with the List view. */
  subprojectFilter?: string | null
  onSubprojectFilterChange?: (subprojectId: string | null) => void
}

type DragKind = "card" | "sub-group"

function dragKindOf(data: { current?: Record<string, unknown> } | null | undefined): DragKind {
  return data?.current?.kind === "sub-group" ? "sub-group" : "card"
}

/**
 * A dragged card prefers what is under the pointer: floating hidden columns first, as they cover
 * the board, then cards, then sub-groups, then columns, so a card dragged into the neighbouring
 * column targets that column instead of the closest corner left behind in its own. Falls back to
 * the closest corners when the pointer is outside every droppable. A dragged sub-group only
 * targets the other sub-groups of its own column.
 */
const boardCollisionDetection: CollisionDetection = (args) => {
  if (dragKindOf(args.active.data) === "sub-group") {
    const columnId = args.active.data.current?.columnId
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (container) => parseSubGroupDropId(String(container.id))?.columnId === columnId,
      ),
    })
  }
  const floatingIds = new Set(
    args.droppableContainers
      .filter((container) => container.data.current?.kind === HIDDEN_COLUMN_DRAG_KIND)
      .map((container) => container.id),
  )
  const pointerHits = pointerWithin(args)
  if (pointerHits.length === 0) {
    // The keyboard has no pointer and may reach the floating columns; a pointer has to be on them.
    if (!args.pointerCoordinates) {
      return closestCorners(args)
    }
    // Between sub-grouped columns the pointer is in no sub-group, so only the column counts.
    const hasSubGroups = args.droppableContainers.some(
      (container) => parseSubGroupDropId(String(container.id)) !== null,
    )
    return closestCorners({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (container) =>
          !floatingIds.has(container.id) &&
          (!hasSubGroups || parseColumnDropId(String(container.id)) !== null),
      ),
    })
  }
  const floatingHits = pointerHits.filter((hit) => floatingIds.has(hit.id))
  if (floatingHits.length > 0) {
    return floatingHits
  }
  const cardHits = pointerHits.filter((hit) => {
    const id = String(hit.id)
    return parseColumnDropId(id) === null && parseSubGroupDropId(id) === null
  })
  if (cardHits.length > 0) {
    return cardHits
  }
  const subGroupHits = pointerHits.filter((hit) => parseSubGroupDropId(String(hit.id)) !== null)
  return subGroupHits.length > 0 ? subGroupHits : pointerHits
}

/** A board column: a status on the Status board, a type on the Type board. */
interface BoardColumnDef {
  /** Unique on the board: the status or type ID, prefixed with its axis on the Custom board. */
  id: string
  axis: BoardAxis
  /** The status or type ID the column shows. */
  valueId: string
  label: string
  /** Set for status columns only; type columns have no group. */
  statusGroup?: StatusGroup
}

/** A column as rendered, with the cards it shows. */
interface RenderedColumn {
  column: BoardColumnDef
  cards: TaskRecord[]
  subGroups: ColumnSubGroup[] | null
  /** Ongoing cards, kept apart at the bottom; null when there are none, and in Done. */
  ongoing: OngoingGroup | null
  totalCount: number
  hiddenDoneCount: number
  columnSort: SortPrefs
  hasSortOverride: boolean
  manualOrder: boolean
  /** Left out while empty. */
  hideWhenEmpty?: boolean
  /** Offers a floating drop target during a drag while left out (Custom columns, not Triage). */
  isDropTargetWhenHidden?: boolean
}

/** A sub-group as shown inside one column. */
interface ColumnSubGroup {
  def: SubGroupDef
  cards: TaskRecord[]
  collapseKey: string
}

interface OngoingGroup {
  cards: TaskRecord[]
  collapseKey: string
}

/** Never a type or status ID, so its collapsed state can't be mistaken for a sub-group's. */
const ONGOING_GROUP_KEY = "@ongoing"

/** Type columns have no manual order, so cards stay put while another card is dragged. */
const keepCardsInPlace: SortingStrategy = () => null

function SortableTaskItem({
  record,
  projectConfig,
  isBlocked,
  disabled,
  isBoardDragging,
  onSelect,
  onOpenMenu,
  showStatusContext,
}: {
  record: TaskRecord
  projectConfig: ProjectConfig
  isBlocked: boolean
  disabled: boolean
  isBoardDragging: boolean
  onSelect: (record: TaskRecord) => void
  onOpenMenu: (record: TaskRecord, point: { x: number; y: number }) => void
  showStatusContext?: boolean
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
    data: { kind: "card" },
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
      <motion.div
        layout={shouldAnimateBoardLayout(isBoardDragging, isDragging) ? "position" : false}
        initial={isBoardDragging ? false : BOARD_CARD_MOTION.initial}
        animate={BOARD_CARD_MOTION.animate}
        exit={BOARD_CARD_MOTION.exit}
        transition={BOARD_CARD_MOTION.transition}
      >
        <TaskCard
          record={record}
          projectConfig={projectConfig}
          isBlocked={isBlocked}
          isDragging={isDragging}
          onSelect={onSelect}
          onOpenMenu={onOpenMenu}
          showStatusContext={showStatusContext}
        />
      </motion.div>
    </div>
  )
}

/** The card being dragged and the droppable under it, for the list that opens a slot. */
const BoardDragContext = createContext<{ draggedUid: string; overId: string | null } | null>(null)

/** The dashed zone that opens where a dragged card would land. */
function LandingSlot() {
  return (
    <motion.div
      aria-hidden="true"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 64, opacity: 1 }}
      exit={{ height: 0, opacity: 0, transition: { duration: MOTION_EXIT_DURATION.fast } }}
      transition={{ duration: 0.18, ease: MOTION_EASE.out }}
      className="shrink-0 rounded-xl border border-dashed border-accent-border bg-accent-soft"
    />
  )
}

/** Renders a list of sortable cards; shared by plain columns and sub-groups. */
function CardList({
  cards,
  sortable,
  isLanding = false,
  renderCard,
}: {
  cards: TaskRecord[]
  sortable: boolean
  /** The dragged card would land in this list. */
  isLanding?: boolean
  renderCard: (card: TaskRecord) => ReactNode
}) {
  const drag = useContext(BoardDragContext)
  // Inside its own list the dragged card already makes room for itself.
  const showSlot =
    isLanding && drag !== null && !cards.some((card) => card.internal_uid === drag.draggedUid)
  const overIndex = cards.findIndex((card) => card.internal_uid === drag?.overId)
  // Under a sort the card's place isn't the pointer's, so the slot only marks the list.
  const slotIndex = !sortable ? 0 : overIndex === -1 ? cards.length : overIndex
  const rendered = cards.map(renderCard)
  if (showSlot) {
    rendered.splice(slotIndex, 0, <LandingSlot key="landing-slot" />)
  }
  return (
    <SortableContext
      items={cards.map((c) => c.internal_uid)}
      strategy={sortable ? verticalListSortingStrategy : keepCardsInPlace}
    >
      <AnimatePresence initial={false}>
        {rendered}
      </AnimatePresence>
    </SortableContext>
  )
}

function SubGroupSection({
  columnId,
  subGroup,
  collapsed,
  dragDisabled,
  isDropTarget,
  onToggleCollapsed,
  renderCard,
  manualOrder,
}: {
  columnId: string
  subGroup: ColumnSubGroup
  collapsed: boolean
  dragDisabled: boolean
  isDropTarget: boolean
  onToggleCollapsed: () => void
  renderCard: (card: TaskRecord) => ReactNode
  /** Cards make room for a dragged card only under Manual sort. */
  manualOrder: boolean
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: subGroupDropId(columnId, subGroup.def.id),
    data: { kind: "sub-group", columnId },
    disabled: { draggable: dragDisabled, droppable: false },
    // While a card is dragged, sub-groups don't slide: their drop areas would lag behind them.
    animateLayoutChanges: (args) =>
      args.active !== null &&
      dragKindOf(args.active.data) === "sub-group" &&
      defaultAnimateLayoutChanges(args),
  })
  const toggleLabel = `${collapsed ? strings.board.expandSubGroup : strings.board.collapseSubGroup} ${subGroup.def.label}`

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex shrink-0 flex-col gap-2 rounded-lg transition-colors ${
        isDropTarget ? "bg-accent-soft/40 outline outline-accent-border" : ""
      } ${isDragging ? "opacity-50" : ""}`}
    >
      <header className="flex h-7 items-center gap-1 text-xs">
        <Button
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          tooltip={toggleLabel}
          onClick={onToggleCollapsed}
          className="shrink-0"
          variant="ghost"
          size="icon-sm"
        >
          <ChevronRight
            className={`size-3.5 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${collapsed ? "" : "rotate-90"}`}
            aria-hidden="true"
          />
        </Button>
        <div
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          data-tooltip={dragDisabled ? undefined : strings.board.reorderSubGroup}
          className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-1 py-1 ${
            dragDisabled ? "" : "cursor-grab touch-none"
          }`}
        >
          <span className="truncate font-medium text-fg-secondary">{subGroup.def.label}</span>
          <span className="tabular-nums text-xs text-fg-muted">
            <AnimatedCount value={subGroup.cards.length} />
          </span>
        </div>
      </header>
      <AnimatePresence initial={false}>
        {/* An empty sub-group, shown during a drag, is one line, so the column keeps free space. */}
        {collapsed || (subGroup.cards.length === 0 && !isDropTarget) ? null : (
          <motion.div key="sub-group-body" {...COLLAPSE_MOTION} className="overflow-hidden">
            <div className="flex flex-col gap-2">
              <CardList
                cards={subGroup.cards}
                sortable={manualOrder}
                isLanding={isDropTarget}
                renderCard={renderCard}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

/**
 * A column's ongoing tasks. Unlike a sub-group it is no drop target of its own: a card is ongoing
 * by its label, so dropping here only places it in the column.
 */
function OngoingSection({
  group,
  collapsed,
  onToggleCollapsed,
  renderCard,
  manualOrder,
}: {
  group: OngoingGroup
  collapsed: boolean
  onToggleCollapsed: () => void
  renderCard: (card: TaskRecord) => ReactNode
  manualOrder: boolean
}) {
  return (
    <section className="flex shrink-0 flex-col gap-2 border-t border-line pt-1">
      <Button
        aria-expanded={!collapsed}
        onClick={onToggleCollapsed}
        className="w-full"
        variant="ghost"
        size="sm"
      >
        <span className="flex size-6 shrink-0 items-center justify-center">
          <ChevronRight
            className={`size-3.5 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${collapsed ? "" : "rotate-90"}`}
            aria-hidden="true"
          />
        </span>
        <LabelIcon labelId="ongoing" className="size-3.5" />
        <span className="min-w-0 flex-1 truncate text-left font-medium text-fg-secondary">
          {strings.board.ongoingGroup}
        </span>
        <span className="tabular-nums text-xs">
          <AnimatedCount value={group.cards.length} />
        </span>
      </Button>
      <AnimatePresence initial={false}>
        {collapsed ? null : (
          <motion.div key="ongoing-body" {...COLLAPSE_MOTION} className="overflow-hidden">
            <div className="flex flex-col gap-2">
              <CardList cards={group.cards} sortable={manualOrder} renderCard={renderCard} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

function BoardColumn({
  column,
  projectConfig,
  cards,
  subGroups,
  ongoing,
  manualOrder,
  columnSort,
  hasSortOverride,
  sectionsReorderable,
  collapsedSubGroups,
  showEmptySubGroups,
  dropTarget,
  draggedTask,
  totalCount,
  hiddenDoneCount,
  allTasks,
  dragDisabled,
  isBoardDragging,
  isDropTarget,
  onOpenArchive,
  onSelectTask,
  onNewTask,
  onOpenColumnMenu,
  onOpenCardMenu,
  onToggleSubGroup,
  onFlipColumnDirection,
  onResetColumnSort,
  minWidth,
  isLastColumn,
  onPreviewWidth,
  onCommitWidth,
}: {
  column: BoardColumnDef
  projectConfig: ProjectConfig
  cards: TaskRecord[]
  /** Set when the board is sub-grouped: the column's cards split into headed sections. */
  subGroups: ColumnSubGroup[] | null
  ongoing: OngoingGroup | null
  /** Under Manual sort cards can be reordered within a column. */
  manualOrder: boolean
  columnSort: SortPrefs
  hasSortOverride: boolean
  /** Off on the Custom board, whose sub-group order comes from its layout. */
  sectionsReorderable: boolean
  collapsedSubGroups: ReadonlySet<string>
  showEmptySubGroups: boolean
  dropTarget: BoardDropTarget | null
  draggedTask: TaskRecord | null
  totalCount: number
  hiddenDoneCount: number
  allTasks: TaskRecord[]
  dragDisabled: boolean
  isBoardDragging: boolean
  isDropTarget: boolean
  onOpenArchive: () => void
  onSelectTask: (record: TaskRecord) => void
  onNewTask: () => void
  onOpenColumnMenu: (point: { x: number; y: number }) => void
  onOpenCardMenu: (record: TaskRecord, point: { x: number; y: number }) => void
  onToggleSubGroup: (collapseKey: string) => void
  onFlipColumnDirection: () => void
  onResetColumnSort: () => void
  /** Minimum width in px; 0 is auto. */
  minWidth: number
  isLastColumn: boolean
  onPreviewWidth: (width: number) => void
  onCommitWidth: (width: number | null) => void
}) {
  const sectionRef = useRef<HTMLElement | null>(null)
  const newTaskLabel = `${strings.board.newTaskInColumn} ${column.label}`
  // Without sub-groups the card list is the column's drop target. With them the whole column is:
  // sub-groups and cards take precedence over it, and the space around them keeps the card's own.
  const { setNodeRef } = useDroppable({
    id: columnDropId(column.id),
  })
  const isSubGrouped = subGroups !== null
  const setSectionRef = useCallback(
    (element: HTMLElement | null) => {
      sectionRef.current = element
      if (isSubGrouped) {
        setNodeRef(element)
      }
    },
    [isSubGrouped, setNodeRef],
  )

  const renderCard = (card: TaskRecord) => (
    <SortableTaskItem
      key={card.internal_uid}
      record={card}
      projectConfig={projectConfig}
      isBlocked={isTaskBlocked(card, allTasks)}
      disabled={dragDisabled}
      isBoardDragging={isBoardDragging}
      onSelect={onSelectTask}
      onOpenMenu={onOpenCardMenu}
      showStatusContext={!column.statusGroup && !subGroups}
    />
  )

  const landingId =
    dropTarget && draggedTask && !isOngoing(draggedTask.task.labels) ? landingSubGroupId(dropTarget, draggedTask, column.axis) : null
  const visibleSubGroups = subGroups?.filter(
    (subGroup) => showEmptySubGroups || subGroup.cards.length > 0,
  )
  const columnColor = resolveBoardColumnColor(column, projectConfig)
  const columnStyle: CSSProperties | undefined = (() => {
    const tint = isDropTarget ? undefined : tintedColumnStyle(columnColor)
    if (minWidth <= 0) {
      return tint
    }
    return tint ? { minWidth, ...tint } : { minWidth }
  })()

  return (
    <section
      ref={setSectionRef}
      style={columnStyle}
      onContextMenu={(event) => {
        // Cards open their own menu and mark the event handled.
        if (event.defaultPrevented) {
          return
        }
        event.preventDefault()
        onOpenColumnMenu({ x: event.clientX, y: event.clientY })
      }}
      className={`relative flex h-full min-h-0 min-w-64 flex-1 basis-0 flex-col rounded-xl border transition-colors ${
        isDropTarget
          ? "border-accent-border bg-accent-soft/40 ring-1 ring-inset ring-accent-border"
          : columnColor
            ? "koma-tinted-column"
            : "border-line bg-card/60"
      }`}
    >
      <header
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-line px-3.5 py-2.5 ${
          !isDropTarget && columnColor ? "koma-tinted-column-header rounded-t-[11px]" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[13px] font-semibold text-fg">{column.label}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasSortOverride ? (
            <span className="inline-flex h-5 items-center overflow-hidden rounded-full border border-accent-border bg-accent-soft text-[11px] font-medium text-accent">
              {columnSort.key === "manual" ? (
                <span className="px-1.5" data-tooltip={`${strings.sort.columnOverridePrefix}: ${strings.sort.keys.manual}`}>
                  {strings.sort.keys.manual}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onFlipColumnDirection}
                  aria-label={`${strings.sort.columnOverridePrefix}: ${strings.sort.keys[columnSort.key]} (${columnSort.descending ? strings.sort.descending : strings.sort.ascending})`}
                  data-tooltip={`${strings.sort.keys[columnSort.key]} — ${strings.sort.flipColumnDirection}`}
                  className="inline-flex h-full items-center gap-0.5 pl-1.5 pr-1 transition-colors hover:bg-active"
                >
                  <span>{strings.sort.keys[columnSort.key]}</span>
                  {columnSort.descending ? (
                    <ArrowDown className="size-2.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ArrowUp className="size-2.5 shrink-0" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onResetColumnSort}
                aria-label={strings.sort.resetColumnSort}
                data-tooltip={strings.sort.resetColumnSort}
                className="flex h-full items-center px-1 transition-colors hover:bg-active"
              >
                <X className="size-2.5 shrink-0" aria-hidden="true" />
              </button>
            </span>
          ) : null}
          <span className="tabular-nums rounded-full bg-input px-2 py-0.5 text-[11px] font-medium text-fg-secondary">
            <AnimatedCount value={totalCount} />
          </span>
          <Button
            aria-label={newTaskLabel}
            tooltip={newTaskLabel}
            onClick={onNewTask}
            variant="ghost"
            size="icon-sm"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div
        ref={subGroups ? undefined : setNodeRef}
        className="koma-scroll relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5"
      >
        {visibleSubGroups ? (
          visibleSubGroups.length === 0 ? ongoing ? null : (
            <EmptyState className="flex-1" title={strings.board.emptyColumn} />
          ) : (
            <SortableContext
              items={visibleSubGroups.map((subGroup) => subGroupDropId(column.id, subGroup.def.id))}
              strategy={verticalListSortingStrategy}
            >
              {visibleSubGroups.map((subGroup) => (
                <SubGroupSection
                  key={subGroup.def.id}
                  columnId={column.id}
                  subGroup={subGroup}
                  collapsed={collapsedSubGroups.has(subGroup.collapseKey)}
                  dragDisabled={dragDisabled || !sectionsReorderable}
                  isDropTarget={
                    dropTarget !== null &&
                    dropTarget.columnId.toLowerCase() === column.id.toLowerCase() &&
                    landingId?.toLowerCase() === subGroup.def.id.toLowerCase()
                  }
                  onToggleCollapsed={() => onToggleSubGroup(subGroup.collapseKey)}
                  renderCard={renderCard}
                  manualOrder={manualOrder}
                />
              ))}
            </SortableContext>
          )
        ) : cards.length === 0 && !isDropTarget ? ongoing ? null : (
          <EmptyState className="flex-1" title={strings.board.emptyColumn} />
        ) : (
          <CardList
            cards={cards}
            sortable={manualOrder && column.axis === "status"}
            isLanding={isDropTarget}
            renderCard={renderCard}
          />
        )}

        {ongoing ? (
          <OngoingSection
            group={ongoing}
            collapsed={collapsedSubGroups.has(ongoing.collapseKey)}
            onToggleCollapsed={() => onToggleSubGroup(ongoing.collapseKey)}
            renderCard={renderCard}
            manualOrder={manualOrder && column.axis === "status"}
          />
        ) : null}

        {column.statusGroup === "done" && hiddenDoneCount > 0 ? (
          <Button
            onClick={onOpenArchive}
            className="mt-1 shrink-0"
          >
            <Archive className="size-3.5" aria-hidden="true" />
            <span>
              {strings.board.viewOlderPrefix} {hiddenDoneCount} {strings.board.viewOlderSuffix}
            </span>
          </Button>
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
  project: fullProject,
  tasks: allTasks,
  allProjectTasks,
  inSubprojectFolder = false,
  doneBoardDays,
  doneBoardLimit,
  searchFocusTrigger,
  onOpenArchive,
  onSelectTask,
  onNewTaskInStatus,
  onShowHiddenTasks,
  subprojectFilter = null,
  onSubprojectFilterChange,
}: ProjectBoardViewProps) {
  const blockerTasks = useMemo(
    () => allProjectTasks ?? allTasks,
    [allProjectTasks, allTasks],
  )
  const effectiveSubprojectFilter = inSubprojectFolder ? null : subprojectFilter
  // Concerns are observations, not work: the board leaves them (and their type column) out
  // unless Show Concerns is on.
  const [showConcerns, setShowConcerns] = useState(false)
  const concernCount = useMemo(() => allTasks.filter(isConcern).length, [allTasks])
  const project = useMemo(
    () => (showConcerns ? fullProject : withoutConcernType(fullProject)),
    [fullProject, showConcerns],
  )
  const tasks = useMemo(
    () => (showConcerns ? allTasks : allTasks.filter((rec) => !isConcern(rec))),
    [allTasks, showConcerns],
  )
  const [search, setSearch] = useState("")
  const [quickWinOnly, setQuickWinOnly] = useState(false)
  const [effortFilter, setEffortFilter] = useState<EffortFilterValue>(null)
  const [offBoardTrayOpen, setOffBoardTrayOpen] = useState(false)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [activeSubGroup, setActiveSubGroup] = useState<{ id: string; label: string } | null>(null)
  const reducedMotion = useReducedMotion()
  useSuppressTaskHover("board-drag", activeTaskId !== null || activeSubGroup !== null)
  const [dropTarget, setDropTarget] = useState<BoardDropTarget | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [cardMenu, setCardMenu] = useState<TaskMenuTarget | null>(null)
  const [columnMenu, setColumnMenu] = useState<{
    column: BoardColumnDef
    x: number
    y: number
  } | null>(null)
  const {
    settings,
    prefs: viewPrefs,
    save: saveViewPrefs,
    followGlobalSort,
  } = useBoardViewPrefs(project.uid)
  const hideEmptyTriage = resolveHideEmptyTriageColumn(viewPrefs, settings)
  const patchSettings = usePatchSettings()
  const updateTask = useUpdateTask()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const queryClient = useQueryClient()
  const reorderTask = useReorderTask()
  const { pushToast } = useToast()

  const grouping: BoardGrouping =
    viewPrefs.group_by ??
    ((settings?.board_type_view_projects ?? []).includes(project.uid) ? "type" : "status")
  /** The axis status and type boards split their columns by; the Custom board mixes both. */
  const boardAxis: BoardAxis | null = grouping === "custom" ? null : grouping
  const subGrouped = boardAxis !== null && viewPrefs.sub_grouped.includes(boardAxis)
  const sort = viewPrefs.sort
  const manualOrder = isManualSort(sort)
  const projectCustomLayout = viewPrefs.custom_layout
  const globalCustomLayout = settings?.board_custom_layout
  const customLayout = useMemo(
    () => projectCustomLayout ?? globalCustomLayout ?? [],
    [projectCustomLayout, globalCustomLayout],
  )
  const collapsedSubGroups = useMemo(
    () => new Set(viewPrefs.collapsed_sub_groups),
    [viewPrefs.collapsed_sub_groups],
  )

  const handleSubGroupingChange = (next: BoardAxis | "none") => {
    if (boardAxis === null) {
      return
    }
    const others = viewPrefs.sub_grouped.filter((entry) => entry !== boardAxis)
    saveViewPrefs({ sub_grouped: next === "none" ? others : [...others, boardAxis] })
  }

  const toggleSubGroupCollapsed = (collapseKey: string) => {
    const collapsed = viewPrefs.collapsed_sub_groups
    saveViewPrefs({
      collapsed_sub_groups: collapsed.includes(collapseKey)
        ? collapsed.filter((key) => key !== collapseKey)
        : [...collapsed, collapseKey],
    })
  }

  const updateColumnSort = (column: BoardColumnDef, next: SortPrefs | null) => {
    saveViewPrefs({
      column_sorts: setColumnSortOverride(viewPrefs.column_sorts, grouping, column.id, next),
    })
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
  const isFiltered =
    search.trim().length > 0 ||
    quickWinOnly ||
    effortFilter !== null ||
    effectiveSubprojectFilter !== null

  const filteredAllTasks = useMemo(() => {
    if (!isFiltered) {
      return allTasks
    }
    return allTasks.filter((rec) => {
      if (quickWinOnly && !hasActiveQuickWin(rec.task.labels)) {
        return false
      }
      if (!matchesEffortFilter(rec.task.effort, effortFilter)) {
        return false
      }
      if (!matchesSubprojectFilter(rec.task.subproject, effectiveSubprojectFilter)) {
        return false
      }
      return matchesTaskTextQuery(rec, search)
    })
  }, [allTasks, isFiltered, quickWinOnly, effortFilter, effectiveSubprojectFilter, search])

  const filteredTasks = useMemo(
    () => (showConcerns ? filteredAllTasks : filteredAllTasks.filter((rec) => !isConcern(rec))),
    [filteredAllTasks, showConcerns],
  )

  const subGroupDefs = useMemo(
    () =>
      boardAxis === null
        ? []
        : orderSubGroups(
            defaultSubGroups(boardAxis, project.config, tasks),
            viewPrefs.sub_group_order[boardAxis],
          ),
    [boardAxis, project.config, tasks, viewPrefs.sub_group_order],
  )

  const { renderedColumns, hiddenTasks } = useMemo(() => {
    const collapseKeyOf = (columnId: string, subGroupId: string) =>
      `${grouping}:${columnId.toLowerCase()}:${subGroupId.toLowerCase()}`
    const toSubGroups = (
      columnId: string,
      cards: TaskRecord[],
      defs: SubGroupDef[],
      subAxis: BoardAxis,
    ): ColumnSubGroup[] => {
      const split = splitIntoSubGroups(cards, defs, subAxis)
      return defs.map((def) => ({
        def,
        cards: split.get(def.id.toLowerCase()) ?? [],
        collapseKey: collapseKeyOf(columnId, def.id),
      }))
    }
    const splitOngoing = (column: BoardColumnDef, cards: TaskRecord[]) => {
      const ongoing =
        column.statusGroup === "done"
          ? []
          : cards.filter((card) => isOngoing(card.task.labels))
      return {
        cards: ongoing.length > 0 ? cards.filter((card) => !ongoing.includes(card)) : cards,
        ongoing:
          ongoing.length > 0
            ? { cards: ongoing, collapseKey: collapseKeyOf(column.id, ONGOING_GROUP_KEY) }
            : null,
      }
    }
    // Done keeps its closed-date cutoff order whatever the sort; filtering bypasses the cutoff so older matches show in place.
    const doneCutoff = resolveBoardDoneCutoff(isFiltered, doneBoardDays, doneBoardLimit)
    const withDoneCutoff = (
      column: BoardColumnDef,
      columnTasks: TaskRecord[],
      columnSort: SortPrefs,
    ) =>
      column.statusGroup === "done"
        ? filterBoardDoneTasks(columnTasks, doneCutoff.days, doneCutoff.limit)
        : { visible: sortTasks(columnTasks, columnSort, blockerTasks), hiddenCount: 0 }

    const resolveSortForColumn = (column: BoardColumnDef) => {
      const allowOverride = canOverrideColumnSort(column)
      const resolved = allowOverride
        ? resolveColumnSort(sort, viewPrefs.column_sorts, grouping, column.id)
        : { sort, isOverride: false }
      return {
        columnSort: resolved.sort,
        hasSortOverride: resolved.isOverride,
        manualOrder: allowOverride && isManualSort(resolved.sort),
      }
    }

    if (grouping === "custom") {
      const custom = buildCustomBoard(
        customLayout,
        project.config,
        filteredTasks,
        viewPrefs.sub_group_order?.status,
      )
      const columns = custom.columns.map((content): RenderedColumn => {
        const entry = customLayout.find(
          (candidate) =>
            candidate.kind === content.axis &&
            candidate.id.toLowerCase() === content.valueId.toLowerCase(),
        )
        const column: BoardColumnDef = {
          id: `${content.axis}:${content.valueId}`,
          axis: content.axis,
          valueId: content.valueId,
          label: content.label,
          statusGroup:
            content.axis === "status"
              ? project.config.statuses.find((status) => status.id === content.valueId)?.group
              : undefined,
        }
        const sortState = resolveSortForColumn(column)
        const partition = withDoneCutoff(column, content.tasks, sortState.columnSort)
        const { cards, ongoing } = splitOngoing(column, partition.visible)
        return {
          column,
          cards,
          ongoing,
          subGroups: content.subGroups
            ? toSubGroups(column.id, cards, content.subGroups, otherAxis(content.axis))
            : null,
          totalCount: content.tasks.length,
          hiddenDoneCount: partition.hiddenCount,
          ...sortState,
          hideWhenEmpty: entry?.hide_when_empty ?? false,
          isDropTargetWhenHidden: true,
        }
      })
      return { renderedColumns: columns, hiddenTasks: custom.hiddenTasks }
    }

    const tasksByType =
      grouping === "type" ? groupOpenTasksByType(filteredTasks, project.config) : null
    const columnDefs: BoardColumnDef[] =
      grouping === "type"
        ? project.config.types.map((taskType) => ({
            id: taskType.id,
            axis: "type",
            valueId: taskType.id,
            label: taskType.label,
          }))
        : statusColumns.map((status) => ({
            id: status.id,
            axis: "status",
            valueId: status.id,
            label: status.label,
            statusGroup: status.group,
          }))
    const columns = columnDefs.map((column): RenderedColumn => {
      const columnTasks = tasksByType
        ? (tasksByType.get(column.id.toLowerCase()) ?? [])
        : sortColumnTasks(
            filteredTasks.filter((t) => t.task.status.toLowerCase() === column.id.toLowerCase()),
          )
      const sortState = resolveSortForColumn(column)
      const partition = withDoneCutoff(column, columnTasks, sortState.columnSort)
      const { cards, ongoing } = splitOngoing(column, partition.visible)
      return {
        column,
        cards,
        ongoing,
        subGroups: subGrouped
          ? toSubGroups(column.id, cards, subGroupDefs, otherAxis(column.axis))
          : null,
        totalCount: columnTasks.length,
        hiddenDoneCount: partition.hiddenCount,
        ...sortState,
        hideWhenEmpty: grouping === "status" && hideEmptyTriage && column.statusGroup === "triage",
      }
    })
    return { renderedColumns: columns, hiddenTasks: [] as TaskRecord[] }
  }, [
    grouping,
    customLayout,
    project.config,
    filteredTasks,
    statusColumns,
    subGrouped,
    subGroupDefs,
    isFiltered,
    doneBoardDays,
    doneBoardLimit,
    sort,
    viewPrefs.column_sorts,
    viewPrefs.sub_group_order?.status,
    hideEmptyTriage,
    blockerTasks,
  ])

  /** Where each shown card sits, so a drop on a card lands in that card's column and sub-group. */
  const placement = useMemo(() => {
    const map = new Map<string, BoardDropTarget>()
    for (const rendered of renderedColumns) {
      if (rendered.subGroups) {
        for (const subGroup of rendered.subGroups) {
          for (const card of subGroup.cards) {
            map.set(card.internal_uid, {
              columnId: rendered.column.id,
              subGroupId: subGroup.def.id,
            })
          }
        }
      } else {
        for (const card of rendered.cards) {
          map.set(card.internal_uid, { columnId: rendered.column.id, subGroupId: null })
        }
      }
      for (const card of rendered.ongoing?.cards ?? []) {
        map.set(card.internal_uid, { columnId: rendered.column.id, subGroupId: null })
      }
    }
    return map
  }, [renderedColumns])

  const shownTaskUids = useMemo(() => {
    const uids = new Set<string>()
    for (const rendered of renderedColumns) {
      for (const card of [...rendered.cards, ...(rendered.ongoing?.cards ?? [])]) {
        uids.add(card.internal_uid)
      }
    }
    return uids
  }, [renderedColumns])

  const offBoardSummary = useMemo(
    () =>
      isFiltered ? collectOffBoardMatches(filteredAllTasks, shownTaskUids, showConcerns) : null,
    [isFiltered, filteredAllTasks, shownTaskUids, showConcerns],
  )

  const offBoardBreakdown = offBoardSummary
    ? formatOffBoardBreakdown(offBoardSummary.counts, {
        done: strings.board.offBoardBucketDone,
        parked: strings.board.offBoardBucketParked,
        hidden: strings.board.offBoardBucketHidden,
        concernSingular: strings.board.offBoardBucketConcernSingular,
        concernPlural: strings.board.offBoardBucketConcernPlural,
      })
    : ""

  const openNewTaskInColumn = (column: BoardColumnDef) => {
    if (column.axis === "status") {
      onNewTaskInStatus(column.valueId)
    } else {
      onNewTaskInStatus(null, column.valueId)
    }
  }

  const activeTask = useMemo(
    () => (activeTaskId ? tasks.find((t) => t.internal_uid === activeTaskId) ?? null : null),
    [tasks, activeTaskId],
  )

  const handleDragStart = (event: DragStartEvent) => {
    if (dragKindOf(event.active.data) === "sub-group") {
      const parsed = parseSubGroupDropId(String(event.active.id))
      const def =
        grouping === "custom"
          ? renderedColumns
              .find((col) => col.column.id.toLowerCase() === parsed?.columnId.toLowerCase())
              ?.subGroups?.find(
                (sg) => sg.def.id.toLowerCase() === parsed?.subGroupId.toLowerCase(),
              )?.def
          : subGroupDefs.find(
              (entry) => entry.id.toLowerCase() === parsed?.subGroupId.toLowerCase(),
            )
      setActiveSubGroup(def ? { id: def.id, label: def.label } : null)
      return
    }
    setActiveTaskId(String(event.active.id))
  }

  const handleDragOver = (event: DragOverEvent) => {
    if (dragKindOf(event.active.data) === "sub-group") {
      return
    }
    setOverId(event.over ? String(event.over.id) : null)
    setDropTarget(resolveBoardDropTarget(event.over ? String(event.over.id) : null, placement))
  }

  const boardDrag = useMemo(
    () => (activeTaskId ? { draggedUid: activeTaskId, overId } : null),
    [activeTaskId, overId],
  )

  const clearDrag = () => {
    setActiveTaskId(null)
    setActiveSubGroup(null)
    setDropTarget(null)
    setOverId(null)
  }

  /**
   * Moves a card: sets its type when it changes, then places it with the reorder payload, which
   * also carries a status change. Applied optimistically and rolled back on failure.
   */
  const moveCard = async (
    record: TaskRecord,
    nextType: string,
    reorder: ReturnType<typeof computeContainerReorder>,
    failedTitle: string,
  ) => {
    const typeChanged = nextType.toLowerCase() !== record.task.type.toLowerCase()
    if (!typeChanged && !reorder) {
      return
    }
    const cacheKey = queryKeys.tasks({ project_uid: project.uid, include_archived: true })
    const previousTasks = queryClient.getQueryData<TaskRecord[]>(cacheKey)
    const optimisticNow = new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
    queryClient.setQueryData<TaskRecord[]>(cacheKey, (current) => {
      if (!current) {
        return current
      }
      const retyped = typeChanged
        ? current.map((row) =>
            row.internal_uid === record.internal_uid
              ? { ...row, task: { ...row.task, type: nextType } }
              : row,
          )
        : current
      return reorder
        ? applyOptimisticBoardReorder(
            retyped,
            reorder.input,
            reorder.optimisticOrder,
            project.config,
            optimisticNow,
          )
        : retyped
    })
    try {
      if (typeChanged) {
        await updateTask.mutateAsync({
          idOrAlias: record.task.id,
          projectUid: project.uid,
          input: { type: nextType },
        })
      }
      if (reorder) {
        await reorderTask.mutateAsync(reorder.input)
      }
    } catch (error) {
      if (previousTasks !== undefined) {
        queryClient.setQueryData(cacheKey, previousTasks)
      }
      pushToast({ tone: "error", title: failedTitle, message: formatApiError(error) })
    }
  }

  const saveActiveCustomLayout = (nextLayout: CustomBoardColumn[]) => {
    if (projectCustomLayout !== null && projectCustomLayout !== undefined) {
      saveViewPrefs({ custom_layout: nextLayout })
    } else {
      patchSettings.mutate(
        { board_custom_layout: nextLayout },
        {
          onError: (error) =>
            pushToast({
              tone: "error",
              title: strings.customLayout.saveFailedTitle,
              message: formatApiError(error),
            }),
        },
      )
    }
  }

  const reorderSubGroups = (activeId: string, overId: string) => {
    const active = parseSubGroupDropId(activeId)
    const over = parseSubGroupDropId(overId)
    if (!active || !over || active.subGroupId.toLowerCase() === over.subGroupId.toLowerCase()) {
      return
    }
    if (grouping === "custom") {
      if (active.columnId.toLowerCase() !== over.columnId.toLowerCase()) {
        return
      }
      const targetColumn = renderedColumns.find(
        (col) => col.column.id.toLowerCase() === active.columnId.toLowerCase(),
      )
      if (!targetColumn) {
        return
      }
      const entry = customLayout.find(
        (candidate) =>
          candidate.kind === targetColumn.column.axis &&
          candidate.id.toLowerCase() === targetColumn.column.valueId.toLowerCase(),
      )
      if (targetColumn.column.axis === "status" && (entry?.types?.length ?? 0) === 0) {
        saveViewPrefs({
          sub_group_order: {
            ...viewPrefs.sub_group_order,
            status: moveSubGroup(
              (targetColumn.subGroups ?? []).map((sg) => sg.def.id),
              active.subGroupId,
              over.subGroupId,
            ),
          },
        })
        return
      }
      const nextLayout = reorderCustomColumnSubGroups(
        customLayout,
        targetColumn.column.valueId,
        active.subGroupId,
        over.subGroupId,
        targetColumn.column.axis,
      )
      if (!nextLayout) {
        return
      }
      saveActiveCustomLayout(nextLayout)
      return
    }
    if (boardAxis === null) {
      return
    }
    saveViewPrefs({
      sub_group_order: {
        ...viewPrefs.sub_group_order,
        [boardAxis]: moveSubGroup(
          subGroupDefs.map((def) => def.id),
          active.subGroupId,
          over.subGroupId,
        ),
      },
    })
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const activeId = String(event.active.id)
    const kind = dragKindOf(event.active.data)
    clearDrag()
    if (!event.over || isFiltered) {
      return
    }
    const overId = String(event.over.id)
    if (kind === "sub-group") {
      reorderSubGroups(activeId, overId)
      return
    }
    const record = tasks.find((t) => t.internal_uid === activeId)
    const target = resolveBoardDropTarget(overId, placement)
    const column = renderedColumns.find(
      (rendered) => rendered.column.id.toLowerCase() === target?.columnId.toLowerCase(),
    )?.column
    if (!record || !target || !column) {
      return
    }
    const fields = resolveDropFields(record, column, target.subGroupId)
    // Under a sort, a card keeps its manual place unless its status changes; it then lands last.
    const statusChanged = fields.status.toLowerCase() !== record.task.status.toLowerCase()
    const targetSort = canOverrideColumnSort(column)
      ? resolveColumnSort(sort, viewPrefs.column_sorts, grouping, column.id).sort
      : sort
    const columnManualOrder = canOverrideColumnSort(column) && isManualSort(targetSort)
    const overTask = columnManualOrder
      ? (tasks.find((t) => t.internal_uid === overId) ?? null)
      : null
    const canonicalStatus =
      project.config.statuses.find(
        (status) => status.id.toLowerCase() === fields.status.toLowerCase(),
      )?.id ?? fields.status
    const reorderInto = (container: TaskRecord[]) =>
      !columnManualOrder && !statusChanged
        ? null
        : computeContainerReorder({
            container: sortColumnTasks(container),
            projectUid: project.uid,
            activeTask: record,
            overTask,
            targetStatus: canonicalStatus,
          })
    const inProject = tasks.filter((t) => t.project_uid === project.uid)
    const sameStatus = (t: TaskRecord) =>
      t.task.status.toLowerCase() === fields.status.toLowerCase()

    if (target.subGroupId !== null) {
      // Into a sub-group: both dimensions may change, and the card lands among that sub-group's cards.
      const container = inProject.filter(
        (t) => sameStatus(t) && t.task.type.toLowerCase() === fields.type.toLowerCase(),
      )
      await moveCard(record, fields.type, reorderInto(container), strings.board.moveFailedTitle)
      return
    }
    if (column.axis === "type") {
      // Type columns without sub-groups have no manual order: only the type changes.
      await moveCard(record, fields.type, null, strings.board.changeTypeFailedTitle)
      return
    }
    // A status column, or its header when sub-grouped (the card then lands at the end).
    await moveCard(
      record,
      record.task.type,
      reorderInto(inProject.filter(sameStatus)),
      strings.board.moveFailedTitle,
    )
  }

  const boardNotice = isFiltered
    ? strings.board.dragDisabledNotice
    : !manualOrder
      ? strings.sort.sortedBoardNotice
      : grouping === "type"
      ? subGrouped
        ? strings.board.typeBoardSubGroupNotice
        : strings.board.typeBoardNotice
      : grouping === "status" && subGrouped
        ? strings.board.statusBoardSubGroupNotice
        : null

  const isDragging = activeTaskId !== null || activeSubGroup !== null
  const shownColumns = renderedColumns.filter(isBoardColumnVisible)
  const floatingColumns =
    activeTaskId === null
      ? []
      : renderedColumns
          .filter((rendered) => rendered.isDropTargetWhenHidden && !isBoardColumnVisible(rendered))
          .map((rendered) => rendered.column)
  const subAxis = boardAxis === null ? null : otherAxis(boardAxis)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-6">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<BoardGrouping>
            label={strings.board.groupBy}
            hideLabel
            options={[
              { value: "status", label: strings.board.groupByStatus },
              { value: "type", label: strings.board.groupByType },
              { value: "custom", label: strings.board.groupByCustom },
            ]}
            value={grouping}
            onChange={(next) => saveViewPrefs({ group_by: next })}
          />

          {subAxis ? (
            <SegmentedControl<BoardAxis | "none">
              label={strings.board.subGroupBy}
              className="text-xs text-fg-muted"
              options={[
                { value: "none", label: strings.board.subGroupByNone },
                {
                  value: subAxis,
                  label: subAxis === "type" ? strings.board.groupByType : strings.board.groupByStatus,
                },
              ]}
              value={subGrouped ? subAxis : "none"}
              onChange={handleSubGroupingChange}
            />
          ) : null}

          <SortControl
            sort={sort}
            onChange={(next) => saveViewPrefs({ sort: next })}
            onUseGlobal={followGlobalSort}
          />

          <Input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={strings.board.searchPlaceholder}
              wrapperClassName="w-56" leading={<Search className="size-3.5" aria-hidden="true" />}
            />

          <ExpandingIconButton
            actionId="quickWin"
            label={strings.board.quickWinsOnly}
            tone={quickWinOnly ? "accent" : "default"}
            pressed={quickWinOnly}
            onClick={() => setQuickWinOnly((prev) => !prev)}
          />

          <EffortFilterSelect value={effortFilter} onChange={setEffortFilter} />

          {concernCount > 0 ? (
            <ExpandingIconButton
              actionId="showConcerns"
              label={strings.concerns.showOnBoard}
              title={strings.concerns.showOnBoardTitle}
              badge={concernCount}
              tone={showConcerns ? "active" : "default"}
              pressed={showConcerns}
              onClick={() => setShowConcerns((prev) => !prev)}
            />
          ) : null}

          {!inSubprojectFolder ? (
            <SubprojectFilterSelect
              projectUid={project.uid}
              config={project.config}
              value={subprojectFilter}
              onChange={(value) => onSubprojectFilterChange?.(value)}
            />
          ) : null}

          {isFiltered ? (
            <ExpandingIconButton
              actionId="clearFilters"
              label={strings.actions.clearFilters}
              onClick={() => {
                setSearch("")
                setQuickWinOnly(false)
                setEffortFilter(null)
                setOffBoardTrayOpen(false)
                if (!inSubprojectFolder) {
                  onSubprojectFilterChange?.(null)
                }
              }}
            />
          ) : null}

          {!isFiltered && hiddenTasks.length > 0 ? (
            <Button
              onClick={() => onShowHiddenTasks(hiddenTasks.map((t) => t.internal_uid))}
              variant="ghost"
            >
              <EyeOff className="size-3.5" aria-hidden="true" />
              <span className="tabular-nums">
                {hiddenTasks.length}{" "}
                {hiddenTasks.length === 1
                  ? strings.board.taskNotShownSuffix
                  : strings.board.tasksNotShownSuffix}
              </span>
            </Button>
          ) : null}

          {isFiltered && offBoardSummary && offBoardSummary.matches.length > 0 ? (
            <Button
              aria-expanded={offBoardTrayOpen}
              tooltip={strings.board.offBoardTrayHeading}
              onClick={() => setOffBoardTrayOpen((prev) => !prev)}
              className="koma-warning-action"
            >
              <ChevronRight
                className={`size-3.5 shrink-0 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${
                  offBoardTrayOpen ? "rotate-90" : ""
                }`}
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {offBoardSummary.matches.length} {strings.board.offBoardSuffix}
              </span>
              {offBoardBreakdown ? (
                <span className="opacity-80">({offBoardBreakdown})</span>
              ) : null}
            </Button>
          ) : null}
        </div>

        {boardNotice ? <p className="text-xs text-fg-muted">{boardNotice}</p> : null}
      </div>

      <AnimatePresence initial={false}>
        {isFiltered &&
        offBoardTrayOpen &&
        offBoardSummary &&
        offBoardSummary.matches.length > 0 ? (
          <motion.div
            key="off-board-tray"
            {...COLLAPSE_MOTION}
            className="overflow-hidden"
          >
            <div className="rounded-xl border border-warning-border bg-surface p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="tabular-nums text-xs font-semibold text-warning">
                  {strings.board.offBoardTrayHeading} ({offBoardSummary.matches.length})
                </span>
                <Button
                  onClick={() =>
                    onShowHiddenTasks(offBoardSummary.matches.map((match) => match.record.internal_uid))
                  }
                  size="sm"
                >
                  <List className="size-3.5" aria-hidden="true" />
                  <span>{strings.board.offBoardOpenInList}</span>
                </Button>
              </div>
              <div className="koma-scroll mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
                {offBoardSummary.matches.map(({ record, bucket }) => (
                  <TaskReference
                    key={record.internal_uid}
                    as="button"
                    type="button"
                    taskId={record.task.id}
                    projectUid={record.project_uid}
                    record={record}
                    onClick={() => onSelectTask(record)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-input"
                  >
                    <StatusPill
                      label={formatStatusLabel(fullProject.config, record.task.status)}
                      group={record.status_group}
                      statusId={record.task.status}
                      projectConfig={fullProject.config}
                    />
                    {bucket === "concern" ? (
                      <TypeBadge typeId={record.task.type} projectConfig={fullProject.config} />
                    ) : null}
                    <TaskId
                      id={record.task.id}
                      className="shrink-0 font-mono text-xs font-medium text-fg-secondary"
                    />
                    <span className="min-w-0 flex-1 truncate text-xs text-fg">
                      {record.task.title}
                    </span>
                    {!inSubprojectFolder && record.task.subproject ? (
                      <SubprojectBadge
                        projectUid={project.uid}
                        config={fullProject.config}
                        subprojectId={record.task.subproject}
                      />
                    ) : null}
                  </TaskReference>
                ))}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {renderedColumns.length === 0 ? (
        <EmptyState
          icon={Columns3}
          title={grouping === "custom" ? strings.board.noCustomColumnsTitle : strings.board.noColumnsTitle}
          description={grouping === "custom" ? strings.board.noCustomColumnsBody : strings.board.noColumnsBody}
        />
      ) : (
        <BoardDragContext value={boardDrag}>
        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragCancel={clearDrag}
          onDragEnd={(event) => void handleDragEnd(event)}
        >
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="koma-scroll flex min-h-0 flex-1 gap-3 overflow-x-auto overflow-y-hidden pb-2">
              {shownColumns.map((rendered, columnIndex) => {
                const { column } = rendered
                const widthKey = columnWidthKey(grouping, column.id)
                return (
                  <BoardColumn
                    key={column.id}
                    column={column}
                    projectConfig={project.config}
                    cards={rendered.cards}
                    subGroups={rendered.subGroups}
                    ongoing={rendered.ongoing}
                    manualOrder={rendered.manualOrder}
                    columnSort={rendered.columnSort}
                    hasSortOverride={rendered.hasSortOverride}
                    sectionsReorderable
                    collapsedSubGroups={collapsedSubGroups}
                    showEmptySubGroups={isDragging}
                    dropTarget={dropTarget}
                    draggedTask={activeTask}
                    totalCount={rendered.totalCount}
                    hiddenDoneCount={rendered.hiddenDoneCount}
                    allTasks={blockerTasks}
                    dragDisabled={isFiltered}
                    isBoardDragging={isDragging}
                    isDropTarget={
                      activeTaskId !== null &&
                      dropTarget?.columnId.toLowerCase() === column.id.toLowerCase()
                    }
                    onOpenArchive={onOpenArchive}
                    onSelectTask={onSelectTask}
                    onNewTask={() => openNewTaskInColumn(column)}
                    onOpenCardMenu={(record, point) => setCardMenu({ record, ...point })}
                    onOpenColumnMenu={(point) => setColumnMenu({ column, ...point })}
                    onToggleSubGroup={toggleSubGroupCollapsed}
                    onFlipColumnDirection={() =>
                      updateColumnSort(column, {
                        ...rendered.columnSort,
                        descending: !rendered.columnSort.descending,
                      })
                    }
                    onResetColumnSort={() => updateColumnSort(column, null)}
                    minWidth={columnMinWidth(widthKey)}
                    isLastColumn={columnIndex === shownColumns.length - 1}
                    onPreviewWidth={(width) => setDraftWidth({ key: widthKey, width })}
                    onCommitWidth={(width) => saveColumnWidth(widthKey, width)}
                  />
                )
              })}
            </div>
            {floatingColumns.length > 0 ? (
              <HiddenColumnStrip
                columns={floatingColumns}
                projectConfig={project.config}
                dropColumnId={dropTarget?.columnId ?? null}
              />
            ) : null}
          </div>

          <DragOverlay dropAnimation={getBoardDropAnimation(reducedMotion)}>
            {activeTask ? (
              <div className="w-full origin-center rotate-[1.4deg] scale-[1.015] cursor-grabbing motion-reduce:rotate-0 motion-reduce:scale-100">
                <TaskCard
                  record={activeTask}
                  projectConfig={project.config}
                  isBlocked={isTaskBlocked(activeTask, blockerTasks)}
                  isOverlay
                />
              </div>
            ) : activeSubGroup ? (
              <div className="flex h-7 cursor-grabbing items-center rounded-md border border-line bg-popup px-2.5 text-xs font-medium text-fg shadow-lg">
                {activeSubGroup.label}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
        </BoardDragContext>
      )}

      <AnimatePresence>
        {columnMenu ? (
          <ContextMenu
            key="board-column-menu"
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
                  ...(columnMenu.column.axis === "status"
                    ? [
                        {
                          id: "new-task-with-type",
                          label: strings.board.newTaskWithType,
                          icon: <Tag className="size-3.5" aria-hidden="true" />,
                          submenu: project.config.types.map((taskType) => ({
                            id: `type-${taskType.id}`,
                            label: taskType.label,
                            onSelect: () =>
                              onNewTaskInStatus(columnMenu.column.valueId, taskType.id),
                          })),
                        },
                      ]
                    : []),
                ],
              },
              ...(grouping === "custom" && columnMenu.column.axis === "status"
                ? [
                    (() => {
                      const activeEntry = customLayout.find(
                        (entry) =>
                          entry.kind === "status" &&
                          entry.id.toLowerCase() === columnMenu.column.valueId.toLowerCase(),
                      )
                      return {
                        id: "custom-status-sub-group",
                        items: [
                          {
                            id: "toggle-sub-group-by-type",
                            label: strings.customLayout.subGroupByType,
                            icon: <Layers className="size-3.5" aria-hidden="true" />,
                            isCurrent: Boolean(activeEntry?.sub_group_by_type),
                            onSelect: () =>
                              saveActiveCustomLayout(
                                toggleCustomColumnSubGroupByType(
                                  customLayout,
                                  columnMenu.column.valueId,
                                ),
                              ),
                          },
                        ],
                      }
                    })(),
                  ]
                : []),
              ...(canOverrideColumnSort(columnMenu.column)
                ? [
                    (() => {
                      const resolved = resolveColumnSort(
                        sort,
                        viewPrefs.column_sorts,
                        grouping,
                        columnMenu.column.id,
                      )
                      const activeSort = resolved.sort
                      return {
                        id: "column-sort",
                        items: [
                          {
                            id: "column-sort-by",
                            label: strings.sort.sortBy,
                            icon: <ArrowUpDown className="size-3.5" aria-hidden="true" />,
                            submenu: [
                              {
                                id: "column-sort-default",
                                label: strings.sort.columnDefault,
                                isCurrent: !resolved.isOverride,
                                onSelect: () => updateColumnSort(columnMenu.column, null),
                              },
                              ...SORT_KEYS.map((key) => ({
                                id: `column-sort-${key}`,
                                label: strings.sort.keys[key],
                                isCurrent: resolved.isOverride && activeSort.key === key,
                                onSelect: () =>
                                  updateColumnSort(columnMenu.column, {
                                    ...activeSort,
                                    key,
                                    descending: defaultDescending(key),
                                  }),
                              })),
                            ],
                          },
                          ...(activeSort.key !== "manual"
                            ? [
                                {
                                  id: "column-sort-direction",
                                  label: `${strings.sort.columnDirectionToggle}: ${activeSort.descending ? strings.sort.descending : strings.sort.ascending}`,
                                  icon: activeSort.descending ? (
                                    <ArrowDown className="size-3.5" aria-hidden="true" />
                                  ) : (
                                    <ArrowUp className="size-3.5" aria-hidden="true" />
                                  ),
                                  onSelect: () =>
                                    updateColumnSort(columnMenu.column, {
                                      ...activeSort,
                                      descending: !activeSort.descending,
                                    }),
                                },
                                {
                                  id: "column-ready-first",
                                  label: strings.sort.readyFirst,
                                  isCurrent: activeSort.ready_first,
                                  onSelect: () =>
                                    updateColumnSort(columnMenu.column, {
                                      ...activeSort,
                                      ready_first: !activeSort.ready_first,
                                    }),
                                },
                              ]
                            : []),
                        ],
                      }
                    })(),
                  ]
                : []),
            ]}
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {cardMenu ? (
          <TaskContextMenu
            key="board-card-menu"
            target={cardMenu}
            projectConfig={project.config}
            onClose={() => setCardMenu(null)}
          />
        ) : null}
      </AnimatePresence>

    </div>
  )
}

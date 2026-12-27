import type { BoardGrouping } from "./bindings/BoardGrouping"
import type { CustomBoardColumn } from "./bindings/CustomBoardColumn"
import type { CustomColumnKind } from "./bindings/CustomColumnKind"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"
import { isConcern } from "./concerns"

export type { BoardGrouping }

export const COLUMN_DROP_PREFIX = "col:"
export const SUB_GROUP_DROP_PREFIX = "sub:"
const ORDER_STEP = 1000

export function columnDropId(statusId: string): string {
  return `${COLUMN_DROP_PREFIX}${statusId}`
}

export function parseColumnDropId(id: string): string | null {
  if (!id.startsWith(COLUMN_DROP_PREFIX)) {
    return null
  }
  const statusId = id.slice(COLUMN_DROP_PREFIX.length)
  return statusId || null
}

/** Status of the column a drag would land in: the hovered column itself, or the hovered card's column. */
export function resolveDropStatus(
  tasks: ReadonlyArray<TaskRecord>,
  overId: string | null,
): string | null {
  if (!overId) {
    return null
  }
  return (
    parseColumnDropId(overId) ??
    tasks.find((t) => t.internal_uid === overId)?.task.status ??
    null
  )
}

export function sortColumnTasks(tasks: ReadonlyArray<TaskRecord>): TaskRecord[] {
  return [...tasks].sort(
    (a, b) =>
      a.task.order - b.task.order || a.task.created_at.localeCompare(b.task.created_at),
  )
}

export function computeBoardReorderPayload(params: {
  tasks: ReadonlyArray<TaskRecord>
  projectUid: string
  activeInternalUid: string
  overId: string
}): { input: ReorderTaskInput; optimisticOrder: number } | null {
  const { tasks, projectUid, activeInternalUid, overId } = params
  if (activeInternalUid === overId) {
    return null
  }
  const columnTarget = parseColumnDropId(overId)
  const overTask = columnTarget
    ? undefined
    : tasks.find((t) => t.internal_uid === overId)
  const targetStatus = columnTarget ?? overTask?.task.status
  if (!targetStatus) {
    return null
  }
  const activeTask = tasks.find((t) => t.internal_uid === activeInternalUid)
  if (!activeTask) {
    return null
  }
  return computeContainerReorder({
    container: sortColumnTasks(
      tasks.filter((t) => t.project_uid === projectUid && t.task.status === targetStatus),
    ),
    projectUid,
    activeTask,
    overTask: overTask ?? null,
    targetStatus,
  })
}

/**
 * Reorder payload for dropping a card into a container of cards sharing one status: a status
 * column, or a sub-group. Lands before or after the hovered card, or at the end without one.
 */
export function computeContainerReorder(params: {
  /** The container's cards in display order; may include the dragged card. */
  container: ReadonlyArray<TaskRecord>
  projectUid: string
  activeTask: TaskRecord
  overTask: TaskRecord | null
  targetStatus: string
}): { input: ReorderTaskInput; optimisticOrder: number } | null {
  const { container, projectUid, activeTask, overTask, targetStatus } = params
  const activeInternalUid = activeTask.internal_uid
  if (overTask?.internal_uid === activeInternalUid) {
    return null
  }
  const oldIndex = container.findIndex((t) => t.internal_uid === activeInternalUid)
  const targetWithoutActive = container.filter((t) => t.internal_uid !== activeInternalUid)

  let insertIndex = targetWithoutActive.length
  if (overTask) {
    const idxInRemaining = targetWithoutActive.findIndex(
      (t) => t.internal_uid === overTask.internal_uid,
    )
    if (idxInRemaining !== -1) {
      if (oldIndex !== -1) {
        const originalOverIndex = container.findIndex(
          (t) => t.internal_uid === overTask.internal_uid,
        )
        insertIndex = originalOverIndex > oldIndex ? idxInRemaining + 1 : idxInRemaining
      } else {
        insertIndex = idxInRemaining
      }
    }
  }

  if (oldIndex !== -1 && insertIndex === oldIndex) {
    return null
  }

  const prevTask = insertIndex > 0 ? targetWithoutActive[insertIndex - 1] : null
  const nextTask =
    insertIndex < targetWithoutActive.length
      ? targetWithoutActive[insertIndex]
      : null

  const prevOrder = prevTask ? prevTask.task.order : null
  const nextOrder = nextTask ? nextTask.task.order : null

  let optimisticOrder = ORDER_STEP
  if (prevOrder !== null && nextOrder !== null) {
    optimisticOrder = (prevOrder + nextOrder) / 2
  } else if (prevOrder !== null) {
    optimisticOrder = prevOrder + ORDER_STEP
  } else if (nextOrder !== null) {
    optimisticOrder = nextOrder / 2
  }

  return {
    input: {
      project_uid: projectUid,
      task_id: activeTask.task.id,
      target_status: targetStatus,
      prev_order: prevOrder,
      next_order: nextOrder,
    },
    optimisticOrder,
  }
}

export function applyOptimisticBoardReorder(
  tasks: ReadonlyArray<TaskRecord>,
  input: ReorderTaskInput,
  optimisticOrder: number,
  config: ProjectConfig,
  nowIso: string,
): TaskRecord[] {
  const nextGroup: StatusGroup =
    config.statuses.find((s) => s.id === input.target_status)?.group ?? "pending"

  return tasks.map((row) => {
    if (row.project_uid !== input.project_uid || row.task.id !== input.task_id) {
      return row
    }
    let nextClosedAt = row.task.closed_at
    if (row.status_group !== "done" && nextGroup === "done") {
      nextClosedAt = nowIso
    } else if (row.status_group === "done" && nextGroup !== "done") {
      nextClosedAt = null
    }
    return {
      ...row,
      status_group: nextGroup,
      task: {
        ...row.task,
        status: input.target_status,
        order: optimisticOrder,
        updated_at: nowIso,
        closed_at: nextClosedAt,
      },
    }
  })
}


/** The narrowest a board column can be, so its cards never break. */
export const BOARD_COLUMN_FLOOR = 288
/** How far one arrow key press moves a column edge. */
export const COLUMN_RESIZE_STEP = 16

/** Widths are kept apart per grouping, so a Status column and a Type column never share one. */
export function columnWidthKey(grouping: BoardGrouping, columnId: string): string {
  return `${grouping}:${columnId.toLowerCase()}`
}

export function clampColumnWidth(width: number): number {
  return Math.max(BOARD_COLUMN_FLOOR, Math.round(width))
}

/** Returns the saved widths with one column's minimum width set, or removed when `width` is null. */
export function withColumnWidth(
  allWidths: Readonly<Record<string, Record<string, number>>>,
  projectUid: string,
  key: string,
  width: number | null,
): Record<string, Record<string, number>> {
  const projectWidths = { ...(allWidths[projectUid] ?? {}) }
  if (width === null) {
    delete projectWidths[key]
  } else {
    projectWidths[key] = clampColumnWidth(width)
  }
  const next = { ...allWidths, [projectUid]: projectWidths }
  if (Object.keys(projectWidths).length === 0) {
    delete next[projectUid]
  }
  return next
}

/** Type column a drag would land in: the hovered type column itself, or the hovered card's type. */
export function resolveDropType(
  tasks: ReadonlyArray<TaskRecord>,
  overId: string | null,
): string | null {
  if (!overId) {
    return null
  }
  return (
    parseColumnDropId(overId) ??
    tasks.find((t) => t.internal_uid === overId)?.task.type ??
    null
  )
}

/**
 * Open work for the Type board: tasks in a visible, non-Done board status, grouped by type
 * (case-insensitive) and ordered by board status, then by their position within that status.
 */
export function groupOpenTasksByType(
  tasks: ReadonlyArray<TaskRecord>,
  config: ProjectConfig,
): Map<string, TaskRecord[]> {
  const statusRank = new Map(
    [...config.statuses]
      .filter((status) => status.visible_on_board && status.group !== "done")
      .sort((a, b) => a.order - b.order)
      .map((status, index) => [status.id.toLowerCase(), index]),
  )
  const groups = new Map<string, TaskRecord[]>()
  for (const record of tasks) {
    const rank = statusRank.get(record.task.status.toLowerCase())
    if (rank === undefined) {
      continue
    }
    const typeKey = record.task.type.toLowerCase()
    groups.set(typeKey, [...(groups.get(typeKey) ?? []), record])
  }
  for (const [typeKey, records] of groups) {
    groups.set(
      typeKey,
      [...records].sort(
        (a, b) =>
          (statusRank.get(a.task.status.toLowerCase()) ?? 0) -
            (statusRank.get(b.task.status.toLowerCase()) ?? 0) ||
          a.task.order - b.task.order ||
          a.task.created_at.localeCompare(b.task.created_at),
      ),
    )
  }
  return groups
}

/** A dimension a column or a sub-group splits by: status or type. */
export type BoardAxis = Exclude<BoardGrouping, "custom">

/** The other dimension: a Status board sub-groups by type, a Type board by status. */
export function otherAxis(axis: BoardAxis): BoardAxis {
  return axis === "status" ? "type" : "status"
}

/** The task's status or type, whichever the axis splits by. */
export function taskAxisValue(record: TaskRecord, axis: BoardAxis): string {
  return axis === "status" ? record.task.status : record.task.type
}

export function subGroupDropId(columnId: string, subGroupId: string): string {
  return `${SUB_GROUP_DROP_PREFIX}${encodeURIComponent(columnId)}:${encodeURIComponent(subGroupId)}`
}

export function parseSubGroupDropId(
  id: string,
): { columnId: string; subGroupId: string } | null {
  if (!id.startsWith(SUB_GROUP_DROP_PREFIX)) {
    return null
  }
  const [columnPart, subGroupPart] = id.slice(SUB_GROUP_DROP_PREFIX.length).split(":")
  if (!columnPart || !subGroupPart) {
    return null
  }
  return { columnId: decodeURIComponent(columnPart), subGroupId: decodeURIComponent(subGroupPart) }
}

export interface SubGroupDef {
  id: string
  label: string
}

/** Open board statuses, most advanced first (Review, Current, Pending, Triage). */
function openStatusesMostAdvancedFirst(config: ProjectConfig): SubGroupDef[] {
  return [...config.statuses]
    .filter((status) => status.visible_on_board && status.group !== "done")
    .sort((a, b) => b.order - a.order)
    .map((status) => ({ id: status.id, label: status.label }))
}

/**
 * Sub-groups in their default order. The Type board splits by open board statuses, most
 * advanced first; the Status board splits by the project's types in their configured order,
 * then any other type a task carries.
 */
export function defaultSubGroups(
  columnAxis: BoardAxis,
  config: ProjectConfig,
  tasks: ReadonlyArray<TaskRecord>,
): SubGroupDef[] {
  if (columnAxis === "type") {
    return openStatusesMostAdvancedFirst(config)
  }
  const defs = config.types.map((taskType) => ({ id: taskType.id, label: taskType.label }))
  const known = new Set(defs.map((def) => def.id.toLowerCase()))
  for (const record of tasks) {
    const typeKey = record.task.type.toLowerCase()
    if (!known.has(typeKey)) {
      known.add(typeKey)
      defs.push({ id: record.task.type, label: record.task.type })
    }
  }
  return defs
}

/** Applies a saved order: saved sub-groups first, in that order, then the rest in default order. */
export function orderSubGroups(
  defs: ReadonlyArray<SubGroupDef>,
  savedOrder: ReadonlyArray<string> | undefined,
): SubGroupDef[] {
  const rank = new Map((savedOrder ?? []).map((id, index) => [id.toLowerCase(), index]))
  return defs
    .map((def, index) => ({ def, index, saved: rank.get(def.id.toLowerCase()) }))
    .sort(
      (a, b) =>
        (a.saved ?? Number.MAX_SAFE_INTEGER) - (b.saved ?? Number.MAX_SAFE_INTEGER) ||
        a.index - b.index,
    )
    .map((entry) => entry.def)
}

/** Moves one item onto another's place; returns the full new order of IDs. */
export function moveSubGroup(
  orderedIds: ReadonlyArray<string>,
  activeId: string,
  overId: string,
): string[] {
  const from = orderedIds.findIndex((id) => id.toLowerCase() === activeId.toLowerCase())
  const to = orderedIds.findIndex((id) => id.toLowerCase() === overId.toLowerCase())
  if (from === -1 || to === -1 || from === to) {
    return [...orderedIds]
  }
  const next = [...orderedIds]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/** Splits a column's cards into its sub-groups, keeping their order. */
export function splitIntoSubGroups(
  columnTasks: ReadonlyArray<TaskRecord>,
  subGroups: ReadonlyArray<SubGroupDef>,
  subAxis: BoardAxis,
): Map<string, TaskRecord[]> {
  const split = new Map<string, TaskRecord[]>(subGroups.map((def) => [def.id.toLowerCase(), []]))
  for (const record of columnTasks) {
    split.get(taskAxisValue(record, subAxis).toLowerCase())?.push(record)
  }
  return split
}

/** Where a card drop lands: a column, and the sub-group inside it unless dropped outside them. */
export interface BoardDropTarget {
  columnId: string
  subGroupId: string | null
}

/**
 * Resolves the hovered droppable: a column, a sub-group, or a card, which lands
 * where that card is shown (`placement`, by internal UID).
 */
export function resolveBoardDropTarget(
  overId: string | null,
  placement: ReadonlyMap<string, BoardDropTarget>,
): BoardDropTarget | null {
  if (!overId) {
    return null
  }
  const columnId = parseColumnDropId(overId)
  if (columnId) {
    return { columnId, subGroupId: null }
  }
  return parseSubGroupDropId(overId) ?? placement.get(overId) ?? null
}

/**
 * The status and type a card takes when dropped: the column sets its own dimension, and a
 * sub-group sets the other. Dropped on the column outside its sub-groups, the other is kept.
 */
export function resolveDropFields(
  record: TaskRecord,
  column: { axis: BoardAxis; valueId: string },
  subGroupId: string | null,
): { status: string; type: string } {
  const fields = { status: record.task.status, type: record.task.type }
  fields[column.axis] = column.valueId
  if (subGroupId !== null) {
    fields[otherAxis(column.axis)] = subGroupId
  }
  return fields
}

/** The sub-group a dragged card would land in: the hovered one, or its own outside of them. */
export function landingSubGroupId(
  target: BoardDropTarget,
  dragged: TaskRecord,
  columnAxis: BoardAxis,
): string {
  return target.subGroupId ?? taskAxisValue(dragged, otherAxis(columnAxis))
}

/** A column of the Custom board with the cards it claims. */
export interface CustomColumnContent {
  axis: BoardAxis
  valueId: string
  label: string
  tasks: TaskRecord[]
  /** Type columns with chosen statuses: the statuses shown as sub-groups, in layout order. */
  subGroups: SubGroupDef[] | null
}

/**
 * Lays out the Custom board. Status columns claim their tasks first (all types when `types` is
 * empty, or only their listed types so remaining tasks can fall through to Type columns); type
 * columns then show remaining tasks of their type whose status they list (every open board status
 * when they list none). Columns whose status or type is no longer configured drop out. Open board
 * tasks no column shows are returned as `hiddenTasks`.
 */
export function buildCustomBoard(
  layout: ReadonlyArray<CustomBoardColumn>,
  config: ProjectConfig,
  tasks: ReadonlyArray<TaskRecord>,
  savedStatusSubGroupOrder?: ReadonlyArray<string>,
): { columns: CustomColumnContent[]; hiddenTasks: TaskRecord[] } {
  const statusById = new Map(config.statuses.map((status) => [status.id.toLowerCase(), status]))
  const typeById = new Map(config.types.map((taskType) => [taskType.id.toLowerCase(), taskType]))
  const openStatuses = openStatusesMostAdvancedFirst(config)
  const seen = new Set<string>()
  const entries = layout.filter((entry) => {
    const key = `${entry.kind}:${entry.id.toLowerCase()}`
    const exists =
      entry.kind === "status"
        ? statusById.has(entry.id.toLowerCase())
        : typeById.has(entry.id.toLowerCase())
    if (!exists || seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })

  // Pass 1: Status columns claim only the tasks they actually display.
  const claimedTaskUids = new Set<string>()
  const statusClaims = new Map<string, { claimAll: boolean; claimedTypes: Set<string> }>()
  const builtByKey = new Map<string, CustomColumnContent>()

  for (const entry of entries) {
    if (entry.kind !== "status") {
      continue
    }
    const statusKey = entry.id.toLowerCase()
    const status = statusById.get(statusKey)!
    const rawTypes = entry.types ?? []
    const seenTypes = new Set<string>()
    const listedTypes: SubGroupDef[] = []
    for (const id of rawTypes) {
      const key = id.toLowerCase()
      const taskType = typeById.get(key)
      if (taskType && !seenTypes.has(key)) {
        seenTypes.add(key)
        listedTypes.push({ id: taskType.id, label: taskType.label })
      }
    }

    const existingClaim = statusClaims.get(statusKey) ?? {
      claimAll: false,
      claimedTypes: new Set<string>(),
    }
    if (rawTypes.length === 0) {
      existingClaim.claimAll = true
    } else {
      for (const def of listedTypes) {
        existingClaim.claimedTypes.add(def.id.toLowerCase())
      }
    }
    statusClaims.set(statusKey, existingClaim)

    const allowedTypes = new Set(listedTypes.map((def) => def.id.toLowerCase()))
    const columnTasks = sortColumnTasks(
      tasks.filter(
        (t) =>
          t.task.status.toLowerCase() === statusKey &&
          (rawTypes.length === 0 || allowedTypes.has(t.task.type.toLowerCase())),
      ),
    )
    columnTasks.forEach((t) => claimedTaskUids.add(t.internal_uid))

    const subGroups = !entry.sub_group_by_type
      ? null
      : rawTypes.length > 0
        ? listedTypes
        : orderSubGroups(defaultSubGroups("status", config, columnTasks), savedStatusSubGroupOrder)

    builtByKey.set(`status:${statusKey}`, {
      axis: "status",
      valueId: status.id,
      label: status.label,
      tasks: columnTasks,
      subGroups,
    })
  }

  const isStatusClaimedForType = (statusKey: string, typeKey: string): boolean => {
    const claim = statusClaims.get(statusKey)
    return Boolean(claim && (claim.claimAll || claim.claimedTypes.has(typeKey)))
  }

  // Pass 2: Type columns show remaining unclaimed tasks.
  for (const entry of entries) {
    if (entry.kind !== "type") {
      continue
    }
    const typeKey = entry.id.toLowerCase()
    const taskType = typeById.get(typeKey)!
    const listed = entry.statuses
      .map((id) => statusById.get(id.toLowerCase()))
      .filter((status) => status !== undefined)
      .filter((status) => !isStatusClaimedForType(status.id.toLowerCase(), typeKey))
      .map((status) => ({ id: status.id, label: status.label }))
    const allowed =
      entry.statuses.length > 0
        ? listed
        : openStatuses.filter((status) => !isStatusClaimedForType(status.id.toLowerCase(), typeKey))
    const rank = new Map(allowed.map((def, index) => [def.id.toLowerCase(), index]))
    const columnTasks = tasks
      .filter(
        (t) =>
          t.task.type.toLowerCase() === typeKey &&
          !claimedTaskUids.has(t.internal_uid) &&
          rank.has(t.task.status.toLowerCase()),
      )
      .sort(
        (a, b) =>
          (rank.get(a.task.status.toLowerCase()) ?? 0) -
            (rank.get(b.task.status.toLowerCase()) ?? 0) ||
          a.task.order - b.task.order ||
          a.task.created_at.localeCompare(b.task.created_at),
      )
    builtByKey.set(`type:${typeKey}`, {
      axis: "type",
      valueId: taskType.id,
      label: taskType.label,
      tasks: columnTasks,
      subGroups: entry.statuses.length > 0 ? listed : null,
    })
  }

  const shown = new Set<string>()
  const columns = entries.map((entry): CustomColumnContent => {
    const content = builtByKey.get(`${entry.kind}:${entry.id.toLowerCase()}`)!
    content.tasks.forEach((t) => shown.add(t.internal_uid))
    return content
  })

  const openStatusIds = new Set(openStatuses.map((def) => def.id.toLowerCase()))
  const hiddenTasks = tasks.filter(
    (t) => !shown.has(t.internal_uid) && openStatusIds.has(t.task.status.toLowerCase()),
  )
  return { columns, hiddenTasks }
}

/**
 * Toggles `sub_group_by_type` on a Custom board Status column without altering other columns.
 */
export function toggleCustomColumnSubGroupByType(
  layout: ReadonlyArray<CustomBoardColumn>,
  statusId: string,
): CustomBoardColumn[] {
  const key = statusId.toLowerCase()
  return layout.map((col) =>
    col.kind === "status" && col.id.toLowerCase() === key
      ? { ...col, sub_group_by_type: !col.sub_group_by_type }
      : col,
  )
}

/**
 * Toggles a status ID inside a Custom board Type column's sub-group list without re-sorting:
 * removing preserves the remaining order, and adding appends to the end.
 */
export function toggleCustomColumnStatus(
  current: ReadonlyArray<string>,
  statusId: string,
): string[] {
  const key = statusId.toLowerCase()
  if (current.some((id) => id.toLowerCase() === key)) {
    return current.filter((id) => id.toLowerCase() !== key)
  }
  return [...current, statusId]
}

/**
 * Moves a sub-group onto another inside one Custom board column (`statuses` for Type columns,
 * `types` for Status columns), preserving any other configured entries. Returns `null` when the
 * column is missing, has fewer than 2 explicit items, or the order does not change.
 */
export function reorderCustomColumnSubGroups(
  layout: ReadonlyArray<CustomBoardColumn>,
  columnValueId: string,
  activeSubGroupId: string,
  overSubGroupId: string,
  columnKind: CustomColumnKind = "type",
): CustomBoardColumn[] | null {
  if (activeSubGroupId.toLowerCase() === overSubGroupId.toLowerCase()) {
    return null
  }
  const columnIndex = layout.findIndex(
    (entry) => entry.kind === columnKind && entry.id.toLowerCase() === columnValueId.toLowerCase(),
  )
  if (columnIndex === -1) {
    return null
  }
  const entry = layout[columnIndex]
  const current = columnKind === "status" ? (entry.types ?? []) : entry.statuses
  if (current.length < 2) {
    return null
  }
  const hasActive = current.some((id) => id.toLowerCase() === activeSubGroupId.toLowerCase())
  const hasOver = current.some((id) => id.toLowerCase() === overSubGroupId.toLowerCase())
  if (!hasActive || !hasOver) {
    return null
  }
  const nextOrder = moveSubGroup(current, activeSubGroupId, overSubGroupId)
  const changed = nextOrder.some((id, index) => id !== current[index])
  if (!changed) {
    return null
  }
  return layout.map((col, index) =>
    index === columnIndex
      ? columnKind === "status"
        ? { ...col, types: nextOrder }
        : { ...col, statuses: nextOrder }
      : col,
  )
}

/**
 * The statuses and types a Custom layout can use, merged by ID across the given project
 * configurations in first-seen order. Statuses come most advanced first, as sub-groups do.
 */
export function customLayoutOptions(configs: ReadonlyArray<ProjectConfig>): {
  statuses: SubGroupDef[]
  types: SubGroupDef[]
} {
  const statuses = new Map<string, SubGroupDef>()
  const types = new Map<string, SubGroupDef>()
  for (const config of configs) {
    for (const status of [...config.statuses].sort((a, b) => b.order - a.order)) {
      if (!statuses.has(status.id.toLowerCase())) {
        statuses.set(status.id.toLowerCase(), { id: status.id, label: status.label })
      }
    }
    for (const taskType of config.types) {
      if (!types.has(taskType.id.toLowerCase())) {
        types.set(taskType.id.toLowerCase(), { id: taskType.id, label: taskType.label })
      }
    }
  }
  return { statuses: [...statuses.values()], types: [...types.values()] }
}

/** Droppable kind of a hidden column's floating target, which wins over the board beneath it. */
export const HIDDEN_COLUMN_DRAG_KIND = "hidden-column"

/**
 * Whether a board column has a place in the row. This never depends on a drag: a column that
 * appeared mid-drag would push the others, and the dragged card, away from the pointer.
 */
export function isBoardColumnVisible(column: {
  hideWhenEmpty?: boolean
  totalCount: number
}): boolean {
  return !column.hideWhenEmpty || column.totalCount > 0
}

export type OffBoardBucket = "done" | "parked" | "other" | "concern"

export interface OffBoardMatch {
  record: TaskRecord
  bucket: OffBoardBucket
}

export interface OffBoardSummary {
  matches: OffBoardMatch[]
  counts: Record<OffBoardBucket, number>
}

const OFF_BOARD_BUCKET_ORDER: ReadonlyArray<OffBoardBucket> = [
  "done",
  "parked",
  "other",
  "concern",
]

function timestampMsOrZero(iso: string | null | undefined): number {
  if (!iso) {
    return 0
  }
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

/**
 * Classifies filtered project tasks that are not currently rendered in any board column:
 * hidden Concerns (when Show Concerns is off), Done (when no Done column exists), Parked,
 * and other unclaimed open tasks (such as Custom-board gaps or off-board statuses).
 */
export function collectOffBoardMatches(
  filteredAllTasks: ReadonlyArray<TaskRecord>,
  shownTaskUids: ReadonlySet<string>,
  showConcerns: boolean,
): OffBoardSummary {
  const counts: Record<OffBoardBucket, number> = {
    done: 0,
    parked: 0,
    other: 0,
    concern: 0,
  }
  const matches: OffBoardMatch[] = []

  for (const record of filteredAllTasks) {
    if (shownTaskUids.has(record.internal_uid)) {
      continue
    }
    let bucket: OffBoardBucket
    if (!showConcerns && isConcern(record)) {
      bucket = "concern"
    } else if (record.status_group === "done") {
      bucket = "done"
    } else if (record.status_group === "parked") {
      bucket = "parked"
    } else {
      bucket = "other"
    }
    counts[bucket] += 1
    matches.push({ record, bucket })
  }

  matches.sort((a, b) => {
    const bucketDiff =
      OFF_BOARD_BUCKET_ORDER.indexOf(a.bucket) - OFF_BOARD_BUCKET_ORDER.indexOf(b.bucket)
    if (bucketDiff !== 0) {
      return bucketDiff
    }
    if (a.bucket === "done") {
      return (
        timestampMsOrZero(b.record.task.closed_at ?? b.record.task.updated_at) -
          timestampMsOrZero(a.record.task.closed_at ?? a.record.task.updated_at) ||
        a.record.task.id.localeCompare(b.record.task.id)
      )
    }
    return (
      b.record.task.priority - a.record.task.priority ||
      timestampMsOrZero(b.record.task.updated_at) - timestampMsOrZero(a.record.task.updated_at) ||
      a.record.task.created_at.localeCompare(b.record.task.created_at)
    )
  })

  return { matches, counts }
}

export function formatOffBoardBreakdown(
  counts: Record<OffBoardBucket, number>,
  labels: {
    done: string
    parked: string
    hidden: string
    concernSingular: string
    concernPlural: string
  },
): string {
  const parts: string[] = []
  if (counts.done > 0) {
    parts.push(`${counts.done} ${labels.done}`)
  }
  if (counts.parked > 0) {
    parts.push(`${counts.parked} ${labels.parked}`)
  }
  if (counts.other > 0) {
    parts.push(`${counts.other} ${labels.hidden}`)
  }
  if (counts.concern > 0) {
    parts.push(
      `${counts.concern} ${counts.concern === 1 ? labels.concernSingular : labels.concernPlural}`,
    )
  }
  return parts.join(" · ")
}

/** Bypasses the Done column recency/limit cutoff while a board filter is active. */
export function resolveBoardDoneCutoff(
  isFiltered: boolean,
  doneBoardDays: number,
  doneBoardLimit: number,
): { days: number; limit: number } {
  return isFiltered ? { days: 0, limit: 0 } : { days: doneBoardDays, limit: doneBoardLimit }
}

import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ReorderTaskInput } from "./bindings/ReorderTaskInput"
import type { StatusGroup } from "./bindings/StatusGroup"
import type { TaskRecord } from "./bindings/TaskRecord"

export const COLUMN_DROP_PREFIX = "col:"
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

  const activeTask = tasks.find((t) => t.internal_uid === activeInternalUid)
  if (!activeTask) {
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

  const fullTargetColumn = sortColumnTasks(
    tasks.filter(
      (t) => t.project_uid === projectUid && t.task.status === targetStatus,
    ),
  )
  const oldIndex = fullTargetColumn.findIndex(
    (t) => t.internal_uid === activeInternalUid,
  )
  const targetWithoutActive = fullTargetColumn.filter(
    (t) => t.internal_uid !== activeInternalUid,
  )

  let insertIndex = targetWithoutActive.length
  if (overTask) {
    const idxInRemaining = targetWithoutActive.findIndex(
      (t) => t.internal_uid === overTask.internal_uid,
    )
    if (idxInRemaining !== -1) {
      if (oldIndex !== -1) {
        const originalOverIndex = fullTargetColumn.findIndex(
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

export type BoardGrouping = "status" | "type"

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

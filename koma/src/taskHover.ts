import { createContext, useContext, useEffect } from "react"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { AnchorRect } from "./hoverPreview"

/** How long the pointer rests on a task reference before its hover card opens. */
export const TASK_HOVER_DELAY_MS = 450

export interface TaskHoverTarget {
  /** The referenced task's ID or alias. */
  taskId: string
  /** Narrows the lookup when the same ID could exist in several projects. */
  projectUid?: string | null
  /** The record itself when the caller already has it, so the card shows its latest state. */
  record?: TaskRecord
}

export interface TaskHoverContextValue {
  /** Starts the hover delay for a reference, anchored to the element under the pointer. */
  scheduleShow: (target: TaskHoverTarget, element: HTMLElement) => void
  /** Cancels a pending card and closes the open one. */
  hide: () => void
  /** Closes the card only if it belongs to this element (e.g. when the element unmounts). */
  hideFor: (element: HTMLElement) => void
  /** Keeps every card closed while a reason is active (e.g. a card being dragged). */
  setSuppressed: (key: string, suppressed: boolean) => void
}

export const TaskHoverContext = createContext<TaskHoverContextValue | null>(null)

/** True inside a `TaskReference`, so a nested `TaskId` renders as plain text. */
export const TaskReferenceScopeContext = createContext(false)

/**
 * Low-level access to the shared hover card. Only `TaskReference` and the Markdown mention
 * delegate use it; screens render task references through `TaskReference` / `TaskId` instead.
 */
export function useTaskHover(): TaskHoverContextValue | null {
  return useContext(TaskHoverContext)
}

/** Keeps the shared hover card closed while `suppressed` is true. */
export function useSuppressTaskHover(key: string, suppressed: boolean): void {
  const ctx = useContext(TaskHoverContext)
  useEffect(() => {
    if (!ctx) {
      return
    }
    ctx.setSuppressed(key, suppressed)
    return () => ctx.setSuppressed(key, false)
  }, [ctx, key, suppressed])
}

export function rectToAnchor(rect: DOMRect): AnchorRect {
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  }
}

/** Finds a task by ID or alias (case-insensitive), preferring the given project. */
export function findTaskRecord(
  tasks: ReadonlyArray<TaskRecord>,
  idOrAlias: string,
  projectUid?: string | null,
): TaskRecord | null {
  const needle = idOrAlias.trim().toLowerCase()
  if (!needle) {
    return null
  }
  const matches = tasks.filter(
    (record) =>
      record.task.id.toLowerCase() === needle ||
      record.task.aliases.some((alias) => alias.toLowerCase() === needle),
  )
  if (matches.length === 0) {
    return null
  }
  if (projectUid) {
    return matches.find((record) => record.project_uid === projectUid) ?? matches[0]
  }
  return matches[0]
}

interface StoredTaskElement {
  target: TaskHoverTarget
  element: HTMLElement
}

let hoveredTaskTarget: StoredTaskElement | null = null
let focusedTaskTarget: StoredTaskElement | null = null

export function setHoveredTaskTarget(target: TaskHoverTarget, element: HTMLElement): void {
  hoveredTaskTarget = { target, element }
}

export function clearHoveredTaskTarget(element?: HTMLElement): void {
  if (!hoveredTaskTarget) {
    return
  }
  if (!element || hoveredTaskTarget.element === element) {
    hoveredTaskTarget = null
  }
}

export function setFocusedTaskTarget(target: TaskHoverTarget, element: HTMLElement): void {
  focusedTaskTarget = { target, element }
}

export function clearFocusedTaskTarget(element?: HTMLElement): void {
  if (!focusedTaskTarget) {
    return
  }
  if (!element || focusedTaskTarget.element === element) {
    focusedTaskTarget = null
  }
}

function resolveStoredTarget(
  entry: StoredTaskElement | null,
  tasks: ReadonlyArray<TaskRecord>,
): { record: TaskRecord; anchor: AnchorRect; element: HTMLElement } | null {
  if (!entry || !entry.element.isConnected) {
    return null
  }
  const record =
    findTaskRecord(tasks, entry.target.taskId, entry.target.projectUid) ?? entry.target.record
  if (!record) {
    return null
  }
  return {
    record,
    anchor: rectToAnchor(entry.element.getBoundingClientRect()),
    element: entry.element,
  }
}

/**
 * Returns the currently hovered task card/row, falling back to the keyboard-focused task card/row
 * when nothing is hovered (used by global card-action shortcuts in KOMA-023).
 */
export function getActiveTaskTarget(
  tasks: ReadonlyArray<TaskRecord>,
): { record: TaskRecord; anchor: AnchorRect; element: HTMLElement } | null {
  if (hoveredTaskTarget && !hoveredTaskTarget.element.isConnected) {
    hoveredTaskTarget = null
  }
  if (focusedTaskTarget && !focusedTaskTarget.element.isConnected) {
    focusedTaskTarget = null
  }
  return resolveStoredTarget(hoveredTaskTarget, tasks) ?? resolveStoredTarget(focusedTaskTarget, tasks)
}

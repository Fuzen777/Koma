import { useEffect } from "react"

export type ShortcutAction = "command-palette" | "new-task" | "focus-search"

export type NewTaskShortcutId = "ctrl+shift+n" | "ctrl+m" | "alt+n" | "ctrl+n"

export const DEFAULT_NEW_TASK_SHORTCUT: NewTaskShortcutId = "ctrl+shift+n"

export const NEW_TASK_SHORTCUT_OPTIONS: ReadonlyArray<{
  id: NewTaskShortcutId
  label: string
}> = [
  { id: "ctrl+shift+n", label: "Ctrl+Shift+N" },
  { id: "ctrl+m", label: "Ctrl+M" },
  { id: "alt+n", label: "Alt+N" },
  { id: "ctrl+n", label: "Ctrl+N" },
]

export function normalizeNewTaskShortcut(raw?: string | null): NewTaskShortcutId {
  const normalized = raw?.trim().toLowerCase()
  switch (normalized) {
    case "ctrl+shift+n":
    case "ctrl+m":
    case "alt+n":
    case "ctrl+n":
      return normalized
    default:
      return DEFAULT_NEW_TASK_SHORTCUT
  }
}

export function formatShortcutLabel(id: NewTaskShortcutId): string {
  const found = NEW_TASK_SHORTCUT_OPTIONS.find((opt) => opt.id === id)
  return found ? found.label : "Ctrl+Shift+N"
}

export interface ShortcutEventLike {
  code: string
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  shiftKey: boolean
  target: EventTarget | { tagName?: string; isContentEditable?: boolean } | null
}

const NATIVE_CLIPBOARD_CODES = new Set(["KeyC", "KeyV", "KeyX", "KeyA", "KeyZ", "KeyY"])

function isEditableTarget(target: ShortcutEventLike["target"]): boolean {
  if (!target || typeof target !== "object") {
    return false
  }
  if ("isContentEditable" in target && target.isContentEditable) {
    return true
  }
  const tagName =
    "tagName" in target && typeof target.tagName === "string"
      ? target.tagName.toUpperCase()
      : ""
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT"
}

function matchesNewTaskBinding(
  event: ShortcutEventLike,
  shortcut: NewTaskShortcutId,
): boolean {
  switch (shortcut) {
    case "ctrl+shift+n":
      return event.ctrlKey && event.shiftKey && !event.altKey && event.code === "KeyN"
    case "ctrl+m":
      return event.ctrlKey && !event.shiftKey && !event.altKey && event.code === "KeyM"
    case "alt+n":
      return !event.ctrlKey && !event.shiftKey && event.altKey && event.code === "KeyN"
    case "ctrl+n":
      return event.ctrlKey && !event.shiftKey && !event.altKey && event.code === "KeyN"
  }
}

/**
 * Matches Koma's global chords by Windows physical `event.code` (`VK_A`–`VK_Z` / `Slash`)
 * so split layouts like BÉPO work reliably while preserving `AltGr` (`ctrlKey && altKey`) and clipboard chords.
 */
export function matchGlobalShortcut(
  event: ShortcutEventLike,
  newTaskShortcut: NewTaskShortcutId = DEFAULT_NEW_TASK_SHORTCUT,
): ShortcutAction | null {
  if ((event.ctrlKey && event.altKey) || event.metaKey) {
    return null
  }
  if (event.ctrlKey && !event.shiftKey && NATIVE_CLIPBOARD_CODES.has(event.code)) {
    return null
  }

  if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === "KeyK") {
    return "command-palette"
  }

  if (isEditableTarget(event.target)) {
    return null
  }

  if (matchesNewTaskBinding(event, newTaskShortcut)) {
    return "new-task"
  }
  if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === "Slash") {
    return "focus-search"
  }
  return null
}

export type ShortcutHandlers = Partial<Record<ShortcutAction, () => void>>

export function useGlobalShortcuts(
  handlers: ShortcutHandlers,
  newTaskShortcut: NewTaskShortcutId = DEFAULT_NEW_TASK_SHORTCUT,
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchGlobalShortcut(event, newTaskShortcut)
      if (!action) {
        return
      }
      const handler = handlers[action]
      if (!handler) {
        return
      }
      event.preventDefault()
      handler()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [handlers, newTaskShortcut])
}

export type NewTaskModalShortcut =
  | { kind: "template"; index: number }
  | { kind: "type"; index: number }
  | { kind: "submit" }

const FUNCTION_KEY_PATTERN = /^F([1-9]|1[0-2])$/

/**
 * New Task modal chords: `F1`–`F12` pick a template, `Ctrl+F1`–`Ctrl+F12` pick a type,
 * and `Ctrl+Enter` creates the task from any field.
 */
export function matchNewTaskModalShortcut(
  event: Omit<ShortcutEventLike, "target">,
): NewTaskModalShortcut | null {
  if (event.altKey || event.metaKey || event.shiftKey) {
    return null
  }
  if (event.ctrlKey && (event.code === "Enter" || event.code === "NumpadEnter")) {
    return { kind: "submit" }
  }
  const functionKey = FUNCTION_KEY_PATTERN.exec(event.code)
  if (!functionKey) {
    return null
  }
  const index = Number(functionKey[1]) - 1
  return event.ctrlKey ? { kind: "type", index } : { kind: "template", index }
}

/** Label for the function key that picks the item at `index`, or `null` past F12. */
export function functionKeyLabel(index: number, withCtrl: boolean): string | null {
  if (index < 0 || index > 11) {
    return null
  }
  return `${withCtrl ? "Ctrl+" : ""}F${index + 1}`
}

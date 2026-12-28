import { useEffect } from "react"
import type { AppSettings } from "./bindings/AppSettings"
import { strings } from "./strings"

export type ShortcutGroup = "navigation" | "card" | "projects"

export type ShortcutActionId =
  | "command-palette"
  | "command-palette-quick"
  | "new-task"
  | "new-task-quick"
  | "focus-search"
  | "nav-command-center"
  | "nav-board"
  | "nav-list"
  | "nav-concerns"
  | "nav-checks"
  | "nav-changelog"
  | "nav-parked"
  | "nav-archive"
  | "nav-projects"
  | "nav-templates"
  | "nav-settings"
  | "nav-project-1"
  | "nav-project-2"
  | "nav-project-3"
  | "nav-project-4"
  | "nav-project-5"
  | "nav-project-6"
  | "nav-project-7"
  | "nav-project-8"
  | "nav-project-9"
  | "card-open"
  | "card-mark-done"
  | "card-move-to"
  | "card-assign-type"
  | "card-set-priority"
  | "card-copy-id"

export interface ShortcutActionDef {
  id: ShortcutActionId
  group: ShortcutGroup
  label: string
  defaultBinding: string
  /** Whether a Ctrl/Alt chord matching this action may also fire inside editable inputs. */
  allowInEditable?: boolean
}

export const DEFAULT_NEW_TASK_SHORTCUT = "ctrl+n"

/** The only actions that still work while an overlay is open. */
const PALETTE_ACTION_IDS: ReadonlySet<ShortcutActionId> = new Set([
  "command-palette",
  "command-palette-quick",
])

const LEGACY_CARRIED_NEW_TASK_SHORTCUTS = new Set(["ctrl+m", "alt+n"])

export const SHORTCUT_ACTIONS: ReadonlyArray<ShortcutActionDef> = [
  {
    id: "command-palette",
    group: "navigation",
    label: strings.shortcuts.actions.commandPalette,
    defaultBinding: "ctrl+k",
    allowInEditable: true,
  },
  {
    id: "command-palette-quick",
    group: "navigation",
    label: strings.shortcuts.actions.commandPaletteQuick,
    defaultBinding: "f1",
  },
  {
    id: "new-task",
    group: "navigation",
    label: strings.shortcuts.actions.newTask,
    defaultBinding: "ctrl+n",
    allowInEditable: true,
  },
  {
    id: "new-task-quick",
    group: "navigation",
    label: strings.shortcuts.actions.newTaskQuick,
    defaultBinding: "n",
  },
  {
    id: "focus-search",
    group: "navigation",
    label: strings.shortcuts.actions.focusSearch,
    defaultBinding: "ctrl+/",
  },
  {
    id: "nav-command-center",
    group: "navigation",
    label: strings.shortcuts.actions.navCommandCenter,
    defaultBinding: "f2",
  },
  {
    id: "nav-projects",
    group: "navigation",
    label: strings.shortcuts.actions.navProjects,
    defaultBinding: "f3",
  },
  {
    id: "nav-board",
    group: "navigation",
    label: strings.shortcuts.actions.navBoard,
    defaultBinding: "f4",
  },
  {
    id: "nav-list",
    group: "navigation",
    label: strings.shortcuts.actions.navList,
    defaultBinding: "f5",
  },
  {
    id: "nav-concerns",
    group: "navigation",
    label: strings.shortcuts.actions.navConcerns,
    defaultBinding: "f6",
  },
  {
    id: "nav-checks",
    group: "navigation",
    label: strings.shortcuts.actions.navChecks,
    defaultBinding: "f7",
  },
  {
    id: "nav-changelog",
    group: "navigation",
    label: strings.shortcuts.actions.navChangelog,
    defaultBinding: "f8",
  },
  {
    id: "nav-parked",
    group: "navigation",
    label: strings.shortcuts.actions.navParked,
    defaultBinding: "f9",
  },
  {
    id: "nav-archive",
    group: "navigation",
    label: strings.shortcuts.actions.navArchive,
    defaultBinding: "f10",
  },
  {
    id: "nav-templates",
    group: "navigation",
    label: strings.shortcuts.actions.navTemplates,
    defaultBinding: "f11",
  },
  {
    id: "nav-settings",
    group: "navigation",
    label: strings.shortcuts.actions.navSettings,
    defaultBinding: "f12",
  },
  {
    id: "card-open",
    group: "card",
    label: strings.shortcuts.actions.cardOpen,
    defaultBinding: "enter",
  },
  {
    id: "card-mark-done",
    group: "card",
    label: strings.shortcuts.actions.cardMarkDone,
    defaultBinding: "d",
  },
  {
    id: "card-move-to",
    group: "card",
    label: strings.shortcuts.actions.cardMoveTo,
    defaultBinding: "m",
  },
  {
    id: "card-assign-type",
    group: "card",
    label: strings.shortcuts.actions.cardAssignType,
    defaultBinding: "t",
  },
  {
    id: "card-set-priority",
    group: "card",
    label: strings.shortcuts.actions.cardSetPriority,
    defaultBinding: "p",
  },
  {
    id: "card-copy-id",
    group: "card",
    label: strings.shortcuts.actions.cardCopyId,
    defaultBinding: "c",
  },
  ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map(
    (slot): ShortcutActionDef => ({
      id: `nav-project-${slot}` as ShortcutActionId,
      group: "projects",
      label: `${strings.shortcuts.navProjectPrefix} ${slot}`,
      defaultBinding: `alt+${slot}`,
    }),
  ),
]

const RESERVED_CHORDS = new Set(["ctrl+c", "ctrl+v", "ctrl+x", "ctrl+a", "ctrl+z", "ctrl+y"])

const CODE_PUNCTUATION: Record<string, string> = {
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
}

const NAMED_CODE_TOKENS: Record<string, string> = {
  Enter: "enter",
  NumpadEnter: "enter",
  Space: "space",
  ArrowUp: "arrowup",
  ArrowDown: "arrowdown",
  ArrowLeft: "arrowleft",
  ArrowRight: "arrowright",
  Backspace: "backspace",
  Delete: "delete",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
}

const DISPLAY_KEY_LABELS: Record<string, string> = {
  enter: "Enter",
  space: "Space",
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
  backspace: "Backspace",
  delete: "Delete",
  home: "Home",
  end: "End",
  pageup: "Page Up",
  pagedown: "Page Down",
}

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
])

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph"])

let shortcutRecordingActive = false

/** Pauses global shortcut matching while a Settings recorder field is listening for a key. */
export function setShortcutRecording(active: boolean): void {
  shortcutRecordingActive = active
}

export function isShortcutRecording(): boolean {
  return shortcutRecordingActive
}

export type ResolvedKeybinds = Record<ShortcutActionId, string>

export function normalizeBinding(raw?: string | null): string {
  const trimmed = raw?.trim().toLowerCase() ?? ""
  if (!trimmed) {
    return ""
  }
  const parts = trimmed
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
  let ctrl = false
  let alt = false
  let shift = false
  let keyToken = ""

  for (const part of parts) {
    if (part === "ctrl" || part === "control") {
      ctrl = true
    } else if (part === "alt") {
      alt = true
    } else if (part === "shift") {
      shift = true
    } else {
      keyToken = part === "slash" ? "/" : part
    }
  }

  if (!keyToken || keyToken === "escape" || keyToken === "tab") {
    return ""
  }

  const out: string[] = []
  if (ctrl) out.push("ctrl")
  if (alt) out.push("alt")
  if (shift) out.push("shift")
  out.push(keyToken)
  return out.join("+")
}

export function isReservedChord(binding: string): boolean {
  return RESERVED_CHORDS.has(normalizeBinding(binding))
}

export function formatBindingLabel(binding: string): string {
  const normalized = normalizeBinding(binding)
  if (!normalized) {
    return strings.shortcuts.unbound
  }
  const parts = normalized.split("+")
  const formatted = parts.map((part) => {
    if (part === "ctrl") return "Ctrl"
    if (part === "alt") return "Alt"
    if (part === "shift") return "Shift"
    if (DISPLAY_KEY_LABELS[part]) return DISPLAY_KEY_LABELS[part]
    if (/^f([1-9]|1[0-2])$/.test(part)) return part.toUpperCase()
    if (part.length === 1) return part.toUpperCase()
    return part[0].toUpperCase() + part.slice(1)
  })
  return formatted.join("+")
}

export function resolveKeybinds(
  settings?: Partial<Pick<AppSettings, "keybinds" | "new_task_shortcut">> | null,
): ResolvedKeybinds {
  const overrides = settings?.keybinds ?? {}
  const legacyNewTask = settings?.new_task_shortcut?.trim().toLowerCase() ?? ""
  const resolved = {} as ResolvedKeybinds

  for (const action of SHORTCUT_ACTIONS) {
    if (Object.prototype.hasOwnProperty.call(overrides, action.id)) {
      resolved[action.id] = normalizeBinding(overrides[action.id])
    } else if (action.id === "new-task" && LEGACY_CARRIED_NEW_TASK_SHORTCUTS.has(legacyNewTask)) {
      resolved[action.id] = legacyNewTask
    } else {
      resolved[action.id] = action.defaultBinding
    }
  }
  return resolved
}

export function hasCustomKeybinds(
  settings?: Partial<Pick<AppSettings, "keybinds" | "new_task_shortcut">> | null,
): boolean {
  if (Object.keys(settings?.keybinds ?? {}).length > 0) {
    return true
  }
  const legacy = settings?.new_task_shortcut?.trim().toLowerCase() ?? ""
  return LEGACY_CARRIED_NEW_TASK_SHORTCUTS.has(legacy)
}

export function formatNewTaskShortcutLabel(bindings: ResolvedKeybinds): string {
  if (bindings["new-task"]) {
    return formatBindingLabel(bindings["new-task"])
  }
  if (bindings["new-task-quick"]) {
    return formatBindingLabel(bindings["new-task-quick"])
  }
  return ""
}

export function findShortcutConflicts(
  bindings: ResolvedKeybinds,
): Partial<Record<ShortcutActionId, ShortcutActionId[]>> {
  const byBinding = new Map<string, ShortcutActionId[]>()
  for (const action of SHORTCUT_ACTIONS) {
    const binding = bindings[action.id]
    if (!binding) {
      continue
    }
    const list = byBinding.get(binding) ?? []
    list.push(action.id)
    byBinding.set(binding, list)
  }

  const conflicts: Partial<Record<ShortcutActionId, ShortcutActionId[]>> = {}
  for (const list of byBinding.values()) {
    if (list.length < 2) {
      continue
    }
    for (const id of list) {
      conflicts[id] = list.filter((other) => other !== id)
    }
  }
  return conflicts
}

export interface ShortcutEventLike {
  code: string
  key?: string
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  shiftKey: boolean
  target: EventTarget | { tagName?: string; isContentEditable?: boolean } | null
}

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

export type BindingCaptureResult =
  | { ok: true; binding: string }
  | { ok: false; reason: "modifier-only" | "altgr" | "meta" | "reserved" | "unsupported" }

const FUNCTION_KEY_PATTERN = /^F([1-9]|1[0-2])$/

function resolvePhysicalToken(code: string): string | null {
  const fnMatch = FUNCTION_KEY_PATTERN.exec(code)
  if (fnMatch) {
    return `f${fnMatch[1]}`
  }
  if (NAMED_CODE_TOKENS[code]) {
    return NAMED_CODE_TOKENS[code]
  }
  const keyMatch = /^Key([A-Z])$/.exec(code)
  if (keyMatch) {
    return keyMatch[1].toLowerCase()
  }
  const digitMatch = /^Digit([0-9])$/.exec(code)
  if (digitMatch) {
    return digitMatch[1]
  }
  return CODE_PUNCTUATION[code] ?? null
}

/**
 * Converts a KeyboardEvent into a canonical Koma shortcut string.
 * For `Ctrl`/`Alt` chords, physical `event.code` (`VK_A`–`VK_Z`) takes priority so split layouts
 * such as BÉPO `azerty-ctrl` trigger the intended physical letter; single-key shortcuts match
 * the typed `event.key` character. Always rejects `AltGr`, `Meta`, and native clipboard chords.
 */
export function eventToBinding(
  event: Omit<ShortcutEventLike, "target">,
): BindingCaptureResult {
  if ((event.key && MODIFIER_KEYS.has(event.key)) || MODIFIER_CODES.has(event.code)) {
    return { ok: false, reason: "modifier-only" }
  }
  if (event.ctrlKey && event.altKey) {
    return { ok: false, reason: "altgr" }
  }
  if (event.metaKey) {
    return { ok: false, reason: "meta" }
  }

  let token: string | null = null

  if (event.ctrlKey || event.altKey) {
    token = resolvePhysicalToken(event.code)
  } else {
    const fnMatch = FUNCTION_KEY_PATTERN.exec(event.code)
    if (fnMatch) {
      token = `f${fnMatch[1]}`
    } else if (NAMED_CODE_TOKENS[event.code]) {
      token = NAMED_CODE_TOKENS[event.code]
    } else if (event.key && event.key.length === 1 && event.key.trim().length === 1) {
      token = event.key.toLowerCase()
    } else if (!event.key) {
      token = resolvePhysicalToken(event.code)
    }
  }

  if (!token || token === "escape" || token === "tab") {
    return { ok: false, reason: "unsupported" }
  }

  const parts: string[] = []
  if (event.ctrlKey) parts.push("ctrl")
  if (event.altKey) parts.push("alt")
  if (event.shiftKey) parts.push("shift")
  parts.push(token)
  const binding = parts.join("+")

  if (isReservedChord(binding)) {
    return { ok: false, reason: "reserved" }
  }

  return { ok: true, binding }
}

export interface ShortcutMatchOptions {
  hasCardTarget?: boolean
  overlayOpen?: boolean
  modalOpen?: boolean
  interactiveElementFocused?: boolean
}

export function matchGlobalShortcut(
  event: ShortcutEventLike,
  bindings: ResolvedKeybinds = resolveKeybinds(),
  options: ShortcutMatchOptions = {},
): ShortcutActionId | null {
  if (shortcutRecordingActive || options.modalOpen) {
    return null
  }
  const captured = eventToBinding(event)
  if (!captured.ok) {
    return null
  }

  const editable = isEditableTarget(event.target)
  const usesModifier = event.ctrlKey || event.altKey

  // A key the user chose wins over another action's default on the same key.
  const candidates = SHORTCUT_ACTIONS.filter((action) => bindings[action.id] === captured.binding)
  const isDefault = (action: ShortcutActionDef) => action.defaultBinding === captured.binding
  const ordered = [
    ...candidates.filter((action) => !isDefault(action)),
    ...candidates.filter(isDefault),
  ]

  for (const action of ordered) {
    if (options.overlayOpen && !PALETTE_ACTION_IDS.has(action.id)) {
      continue
    }
    if (editable && !(action.allowInEditable && usesModifier)) {
      continue
    }
    if (action.group === "card") {
      if (!options.hasCardTarget) {
        continue
      }
      if (
        (captured.binding === "enter" || captured.binding === "space") &&
        options.interactiveElementFocused
      ) {
        continue
      }
    }
    return action.id
  }
  return null
}

export function isInteractiveNonCardElement(
  activeElement: Element | null,
  cardElement: HTMLElement | null,
): boolean {
  if (!activeElement || activeElement === cardElement) {
    return false
  }
  const tag = activeElement.tagName.toUpperCase()
  if (tag === "BUTTON" || tag === "A" || tag === "SELECT" || tag === "SUMMARY") {
    return true
  }
  const role = activeElement.getAttribute("role")
  return role === "button" || role === "menuitem" || role === "tab"
}

export type ShortcutHandlers = Partial<Record<ShortcutActionId, () => void>>

export function useGlobalShortcuts(
  handlers: ShortcutHandlers,
  bindings: ResolvedKeybinds,
  options: {
    modalOpen: boolean
    overlayOpen: boolean
    hasCardTarget: () => { hasTarget: boolean; cardElement: HTMLElement | null }
  },
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const targetInfo = options.hasCardTarget()
      const action = matchGlobalShortcut(event, bindings, {
        hasCardTarget: targetInfo.hasTarget,
        overlayOpen: options.overlayOpen,
        modalOpen:
          options.modalOpen ||
          Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]')),
        interactiveElementFocused: isInteractiveNonCardElement(
          document.activeElement,
          targetInfo.cardElement,
        ),
      })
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
  }, [handlers, bindings, options])
}

export type NewTaskModalShortcut =
  | { kind: "template"; index: number }
  | { kind: "type"; index: number }
  | { kind: "submit" }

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

/** `Ctrl+Tab` in New Task and the task drawer: jumps to the first description box. */
export function isDescriptionJump(event: Omit<ShortcutEventLike, "target">): boolean {
  return (
    event.code === "Tab" &&
    event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    !event.shiftKey
  )
}

/**
 * Moves focus to the first text box in `description` when `Ctrl+Tab` is pressed in a field before
 * it. From the description onwards the chord does nothing.
 */
export function jumpToDescription(
  event: Omit<ShortcutEventLike, "target"> & { target: EventTarget; preventDefault: () => void },
  description: HTMLElement | null,
) {
  if (!description || !isDescriptionJump(event)) {
    return
  }
  event.preventDefault()
  const isBefore =
    event.target instanceof Node &&
    (event.target.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  if (isBefore) {
    description.querySelector<HTMLElement>(".cm-content")?.focus()
  }
}

/** Label for the function key that picks the item at `index`, or `null` past F12. */
export function functionKeyLabel(index: number, withCtrl: boolean): string | null {
  if (index < 0 || index > 11) {
    return null
  }
  return `${withCtrl ? "Ctrl+" : ""}F${index + 1}`
}

/** True only for an unmodified Enter press (never Ctrl/Meta/Alt/Shift+Enter or IME composition). */
export function isPlainEnterSubmit(event: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
}): boolean {
  return (
    event.key === "Enter" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.isComposing
  )
}

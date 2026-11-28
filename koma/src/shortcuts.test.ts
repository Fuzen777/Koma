import { describe, expect, it } from "vitest"
import {
  DEFAULT_NEW_TASK_SHORTCUT,
  formatShortcutLabel,
  matchGlobalShortcut,
  normalizeNewTaskShortcut,
  type ShortcutEventLike,
} from "./shortcuts"

function makeEvent(overrides: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return {
    code: "KeyK",
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    target: { tagName: "DIV", isContentEditable: false },
    ...overrides,
  }
}

describe("matchGlobalShortcut", () => {
  it("defaults New Task to Ctrl+Shift+N so bare Ctrl+N never clashes with Everything", () => {
    expect(DEFAULT_NEW_TASK_SHORTCUT).toBe("ctrl+shift+n")
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN", shiftKey: false }))).toBeNull()
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN", shiftKey: true }))).toBe("new-task")
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK" }))).toBe("command-palette")
    expect(matchGlobalShortcut(makeEvent({ code: "Slash" }))).toBe("focus-search")
  })

  it("supports rebound New Task shortcuts and normalizes invalid strings", () => {
    expect(normalizeNewTaskShortcut("invalid")).toBe("ctrl+shift+n")
    expect(formatShortcutLabel("ctrl+m")).toBe("Ctrl+M")

    expect(matchGlobalShortcut(makeEvent({ code: "KeyM" }), "ctrl+m")).toBe("new-task")
    expect(
      matchGlobalShortcut(
        makeEvent({ code: "KeyN", ctrlKey: false, altKey: true }),
        "alt+n",
      ),
    ).toBe("new-task")
  })

  it("ignores AltGr chords (ctrlKey && altKey) and Meta modifiers", () => {
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK", altKey: true }))).toBeNull()
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN", altKey: true }), "alt+n")).toBeNull()
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN", metaKey: true, shiftKey: true }))).toBeNull()
  })

  it("never intercepts native clipboard or undo/redo shortcuts", () => {
    for (const code of ["KeyC", "KeyV", "KeyX", "KeyA", "KeyZ", "KeyY"]) {
      expect(matchGlobalShortcut(makeEvent({ code }))).toBeNull()
    }
  })

  it("skips new-task and focus-search inside editable fields while keeping Ctrl+K active", () => {
    for (const target of [
      { tagName: "INPUT" },
      { tagName: "textarea" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true },
    ]) {
      expect(matchGlobalShortcut(makeEvent({ code: "KeyK", target }))).toBe("command-palette")
      expect(matchGlobalShortcut(makeEvent({ code: "KeyN", shiftKey: true, target }))).toBeNull()
      expect(matchGlobalShortcut(makeEvent({ code: "Slash", target }))).toBeNull()
    }
  })
})

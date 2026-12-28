import { afterEach, describe, expect, it } from "vitest"
import {
  DEFAULT_NEW_TASK_SHORTCUT,
  eventToBinding,
  findShortcutConflicts,
  formatBindingLabel,
  formatNewTaskShortcutLabel,
  functionKeyLabel,
  hasCustomKeybinds,
  isPlainEnterSubmit,
  matchGlobalShortcut,
  isDescriptionJump,
  matchNewTaskModalShortcut,
  normalizeBinding,
  resolveKeybinds,
  setShortcutRecording,
  type ShortcutEventLike,
} from "./shortcuts"

const newTaskModalSources = import.meta.glob<string>("./components/NewTaskModal.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
})

function makeEvent(overrides: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return {
    code: "KeyK",
    key: "k",
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    target: { tagName: "DIV", isContentEditable: false },
    ...overrides,
  }
}

afterEach(() => {
  setShortcutRecording(false)
})

describe("resolveKeybinds & defaults", () => {
  it("uses sensible defaults (Ctrl+N / N, F1–F12, Alt+1–Alt+9, card actions)", () => {
    expect(DEFAULT_NEW_TASK_SHORTCUT).toBe("ctrl+n")
    const bindings = resolveKeybinds(null)
    expect(bindings["new-task"]).toBe("ctrl+n")
    expect(bindings["new-task-quick"]).toBe("n")
    expect(bindings["command-palette"]).toBe("ctrl+k")
    expect(bindings["command-palette-quick"]).toBe("f1")
    expect(bindings["nav-command-center"]).toBe("f2")
    expect(bindings["nav-changelog"]).toBe("f8")
    expect(bindings["nav-board"]).toBe("f4")
    expect(bindings["nav-list"]).toBe("f5")
    expect(bindings["nav-concerns"]).toBe("f6")
    expect(bindings["nav-checks"]).toBe("f7")
    expect(bindings["nav-parked"]).toBe("f9")
    expect(bindings["nav-archive"]).toBe("f10")
    expect(bindings["nav-projects"]).toBe("f3")
    expect(bindings["nav-templates"]).toBe("f11")
    expect(bindings["nav-settings"]).toBe("f12")
    expect(bindings["nav-project-1"]).toBe("alt+1")
    expect(bindings["card-open"]).toBe("enter")
    expect(bindings["card-mark-done"]).toBe("d")
    expect(bindings["card-move-to"]).toBe("m")
    expect(bindings["card-assign-type"]).toBe("t")
    expect(bindings["card-set-priority"]).toBe("p")
    expect(bindings["card-copy-id"]).toBe("c")
    expect(findShortcutConflicts(bindings)).toEqual({})
  })

  it("carries over older custom new_task_shortcut options and lets keybinds override everything", () => {
    expect(resolveKeybinds({ new_task_shortcut: "ctrl+shift+n" })["new-task"]).toBe("ctrl+n")
    expect(hasCustomKeybinds({ new_task_shortcut: "ctrl+shift+n" })).toBe(false)

    expect(resolveKeybinds({ new_task_shortcut: "ctrl+m" })["new-task"]).toBe("ctrl+m")
    expect(hasCustomKeybinds({ new_task_shortcut: "ctrl+m" })).toBe(true)

    expect(resolveKeybinds({ new_task_shortcut: "alt+n" })["new-task"]).toBe("alt+n")

    const custom = resolveKeybinds({
      new_task_shortcut: "ctrl+m",
      keybinds: { "new-task": "", "card-mark-done": "Shift+D" },
    })
    expect(custom["new-task"]).toBe("")
    expect(custom["card-mark-done"]).toBe("shift+d")
    expect(formatNewTaskShortcutLabel(custom)).toBe("N")
  })
})

describe("eventToBinding & BÉPO azerty-ctrl safety", () => {
  it("resolves Ctrl+letter by physical event.code when event.key differs (BÉPO azerty-ctrl)", () => {
    const result = eventToBinding({
      code: "KeyN",
      key: "é",
      ctrlKey: true,
      altKey: false,
      metaKey: false,
      shiftKey: false,
    })
    expect(result).toEqual({ ok: true, binding: "ctrl+n" })
  })

  it("resolves unmodified single-key shortcuts by typed event.key character", () => {
    const result = eventToBinding({
      code: "Semicolon",
      key: "n",
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      shiftKey: false,
    })
    expect(result).toEqual({ ok: true, binding: "n" })
  })

  it("rejects AltGr, Meta, bare modifiers, and reserved clipboard/undo chords", () => {
    expect(
      eventToBinding({ code: "KeyK", key: "k", ctrlKey: true, altKey: true, metaKey: false, shiftKey: false }),
    ).toEqual({ ok: false, reason: "altgr" })
    expect(
      eventToBinding({ code: "KeyK", key: "k", ctrlKey: false, altKey: false, metaKey: true, shiftKey: false }),
    ).toEqual({ ok: false, reason: "meta" })
    expect(
      eventToBinding({ code: "ControlLeft", key: "Control", ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }),
    ).toEqual({ ok: false, reason: "modifier-only" })
    for (const code of ["KeyC", "KeyV", "KeyX", "KeyA", "KeyZ", "KeyY"]) {
      expect(
        eventToBinding({ code, key: code.slice(-1).toLowerCase(), ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }),
      ).toEqual({ ok: false, reason: "reserved" })
    }
  })

  it("normalizes and formats bindings consistently", () => {
    expect(normalizeBinding("Shift+Ctrl+D")).toBe("ctrl+shift+d")
    expect(formatBindingLabel("ctrl+shift+d")).toBe("Ctrl+Shift+D")
    expect(formatBindingLabel("f10")).toBe("F10")
    expect(formatBindingLabel("")).toBe("Unbound")
  })
})

describe("matchGlobalShortcut", () => {
  const defaults = resolveKeybinds(null)

  it("matches Navigation, Jump to Project, and Card Actions with target awareness", () => {
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK" }), defaults)).toBe("command-palette")
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN" }), defaults)).toBe("new-task")
    expect(
      matchGlobalShortcut(makeEvent({ code: "KeyN", key: "n", ctrlKey: false }), defaults),
    ).toBe("new-task-quick")
    expect(matchGlobalShortcut(makeEvent({ code: "F4", key: "F4", ctrlKey: false }), defaults)).toBe(
      "nav-board",
    )
    expect(
      matchGlobalShortcut(makeEvent({ code: "Digit3", key: "3", ctrlKey: false, altKey: true }), defaults),
    ).toBe("nav-project-3")

    // Card actions require a hovered/focused target and non-button focus for Enter.
    const dKey = makeEvent({ code: "KeyD", key: "d", ctrlKey: false })
    expect(matchGlobalShortcut(dKey, defaults, { hasCardTarget: false })).toBeNull()
    expect(matchGlobalShortcut(dKey, defaults, { hasCardTarget: true })).toBe("card-mark-done")

    const enterKey = makeEvent({ code: "Enter", key: "Enter", ctrlKey: false })
    expect(
      matchGlobalShortcut(enterKey, defaults, { hasCardTarget: true, interactiveElementFocused: false }),
    ).toBe("card-open")
    expect(
      matchGlobalShortcut(enterKey, defaults, { hasCardTarget: true, interactiveElementFocused: true }),
    ).toBeNull()
  })

  it("suppresses shortcuts during recording, inside modals, or when drawer suppresses card actions", () => {
    const f2 = makeEvent({ code: "F2", key: "F2", ctrlKey: false })
    expect(matchGlobalShortcut(f2, defaults, { modalOpen: true })).toBeNull()
    expect(matchGlobalShortcut(f2, defaults, { overlayOpen: true })).toBeNull()
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK" }), defaults, { overlayOpen: true })).toBe(
      "command-palette",
    )

    setShortcutRecording(true)
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK" }), defaults)).toBeNull()
  })

  it("only allows Ctrl/Alt allowInEditable chords inside inputs/textareas", () => {
    const input = { tagName: "TEXTAREA" }
    expect(matchGlobalShortcut(makeEvent({ code: "KeyK", target: input }), defaults)).toBe(
      "command-palette",
    )
    expect(matchGlobalShortcut(makeEvent({ code: "KeyN", target: input }), defaults)).toBe("new-task")
    expect(
      matchGlobalShortcut(makeEvent({ code: "KeyN", key: "n", ctrlKey: false, target: input }), defaults),
    ).toBeNull()
    expect(
      matchGlobalShortcut(makeEvent({ code: "KeyD", key: "d", ctrlKey: false, target: input }), defaults, {
        hasCardTarget: true,
      }),
    ).toBeNull()
  })

  it("opens the palette from F1 and lets a custom key win over another action's default", () => {
    const f1 = makeEvent({ code: "F1", key: "F1", ctrlKey: false })
    expect(matchGlobalShortcut(f1, defaults)).toBe("command-palette-quick")
    expect(matchGlobalShortcut(f1, defaults, { overlayOpen: true })).toBe("command-palette-quick")

    const custom = resolveKeybinds({ keybinds: { "nav-settings": "f1" } })
    expect(matchGlobalShortcut(f1, custom)).toBe("nav-settings")
  })

  it("detects conflicts across custom keybinds", () => {
    const conflicted = resolveKeybinds({
      keybinds: { "nav-board": "f2", "card-mark-done": "m" },
    })
    const map = findShortcutConflicts(conflicted)
    expect(map["nav-board"]).toEqual(["nav-command-center"])
    expect(map["nav-command-center"]).toEqual(["nav-board"])
    expect(map["card-mark-done"]).toEqual(["card-move-to"])
    expect(map["card-move-to"]).toEqual(["card-mark-done"])
  })
})

describe("isDescriptionJump", () => {
  it("matches Ctrl+Tab only", () => {
    const base = { code: "Tab", ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }
    expect(isDescriptionJump(base)).toBe(true)
    expect(isDescriptionJump({ ...base, ctrlKey: false })).toBe(false)
    expect(isDescriptionJump({ ...base, shiftKey: true })).toBe(false)
    expect(isDescriptionJump({ ...base, altKey: true })).toBe(false)
    expect(isDescriptionJump({ ...base, code: "Enter" })).toBe(false)
  })
})

describe("matchNewTaskModalShortcut", () => {
  const base = { code: "F1", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false }

  it("maps F1 to F12 to templates and Ctrl+F1 to Ctrl+F12 to types", () => {
    expect(matchNewTaskModalShortcut(base)).toEqual({ kind: "template", index: 0 })
    expect(matchNewTaskModalShortcut({ ...base, code: "F12" })).toEqual({
      kind: "template",
      index: 11,
    })
    expect(matchNewTaskModalShortcut({ ...base, code: "F3", ctrlKey: true })).toEqual({
      kind: "type",
      index: 2,
    })
  })

  it("maps Ctrl+Enter to submit and ignores other chords", () => {
    expect(matchNewTaskModalShortcut({ ...base, code: "Enter", ctrlKey: true })).toEqual({
      kind: "submit",
    })
    expect(matchNewTaskModalShortcut({ ...base, code: "Enter" })).toBeNull()
    expect(matchNewTaskModalShortcut({ ...base, code: "F13" })).toBeNull()
    expect(matchNewTaskModalShortcut({ ...base, shiftKey: true })).toBeNull()
    expect(matchNewTaskModalShortcut({ ...base, altKey: true })).toBeNull()
  })

  it("labels only the first twelve items", () => {
    expect(functionKeyLabel(0, false)).toBe("F1")
    expect(functionKeyLabel(4, true)).toBe("Ctrl+F5")
    expect(functionKeyLabel(12, false)).toBeNull()
  })

  it("excludes modifier chords from plain-Enter submit so Ctrl+Enter fires only the modal shortcut", () => {
    const plain = {
      key: "Enter",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
    }
    expect(isPlainEnterSubmit(plain)).toBe(true)
    expect(isPlainEnterSubmit({ ...plain, ctrlKey: true })).toBe(false)
    expect(isPlainEnterSubmit({ ...plain, metaKey: true })).toBe(false)
    expect(isPlainEnterSubmit({ ...plain, altKey: true })).toBe(false)
    expect(isPlainEnterSubmit({ ...plain, shiftKey: true })).toBe(false)
    expect(isPlainEnterSubmit({ ...plain, isComposing: true })).toBe(false)

    // Ctrl+Enter maps exclusively to the global modal shortcut, never plain-Enter submit.
    expect(
      matchNewTaskModalShortcut({
        code: "Enter",
        ctrlKey: true,
        altKey: false,
        metaKey: false,
        shiftKey: false,
      }),
    ).toEqual({ kind: "submit" })

    const modalSource = newTaskModalSources["./components/NewTaskModal.tsx"]
    expect(modalSource).toBeDefined()
    expect(modalSource).toContain("isPlainEnterSubmit")
    expect(modalSource).toContain("submittingRef.current")
  })
})

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "url", "email", "tel", "password"])

export interface ContextMenuTarget {
  tagName: string
  type?: string
  readOnly?: boolean
  isContentEditable?: boolean
}

/**
 * Keeps the native WebView menu where it earns its place: editable text (spell-check, cut, paste)
 * and existing text selections (copy). Every other right-click is reserved for Koma's own menus.
 */
export function allowsNativeContextMenu(
  target: ContextMenuTarget | null,
  hasTextSelection: boolean,
): boolean {
  if (hasTextSelection) {
    return true
  }
  if (!target) {
    return false
  }
  if (target.isContentEditable) {
    return true
  }
  const tag = target.tagName.toUpperCase()
  if (tag === "TEXTAREA") {
    return !target.readOnly
  }
  if (tag === "INPUT") {
    return !target.readOnly && TEXT_INPUT_TYPES.has((target.type ?? "").toLowerCase())
  }
  return false
}

function toContextMenuTarget(eventTarget: EventTarget | null): ContextMenuTarget | null {
  if (!(eventTarget instanceof HTMLElement)) {
    return null
  }
  if (eventTarget instanceof HTMLInputElement || eventTarget instanceof HTMLTextAreaElement) {
    return {
      tagName: eventTarget.tagName,
      type: eventTarget instanceof HTMLInputElement ? eventTarget.type : undefined,
      readOnly: eventTarget.readOnly,
      isContentEditable: eventTarget.isContentEditable,
    }
  }
  return { tagName: eventTarget.tagName, isContentEditable: eventTarget.isContentEditable }
}

/** Suppresses the default WebView right-click menu outside text fields and selections. */
export function suppressNativeContextMenu(): void {
  document.addEventListener("contextmenu", (event) => {
    const hasTextSelection = (window.getSelection()?.toString() ?? "").trim().length > 0
    if (!allowsNativeContextMenu(toContextMenuTarget(event.target), hasTextSelection)) {
      event.preventDefault()
    }
  })
}

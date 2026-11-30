import { describe, expect, it } from "vitest"
import { allowsNativeContextMenu } from "./contextMenu"

describe("allowsNativeContextMenu", () => {
  it("suppresses the native menu on regular elements", () => {
    expect(allowsNativeContextMenu({ tagName: "DIV" }, false)).toBe(false)
    expect(allowsNativeContextMenu({ tagName: "BUTTON" }, false)).toBe(false)
    expect(allowsNativeContextMenu(null, false)).toBe(false)
  })

  it("keeps the native menu in editable text", () => {
    expect(allowsNativeContextMenu({ tagName: "TEXTAREA" }, false)).toBe(true)
    expect(allowsNativeContextMenu({ tagName: "INPUT", type: "text" }, false)).toBe(true)
    expect(allowsNativeContextMenu({ tagName: "INPUT", type: "search" }, false)).toBe(true)
    expect(allowsNativeContextMenu({ tagName: "DIV", isContentEditable: true }, false)).toBe(true)
  })

  it("suppresses the native menu on non-text and read-only inputs", () => {
    expect(allowsNativeContextMenu({ tagName: "INPUT", type: "checkbox" }, false)).toBe(false)
    expect(allowsNativeContextMenu({ tagName: "INPUT", type: "range" }, false)).toBe(false)
    expect(allowsNativeContextMenu({ tagName: "TEXTAREA", readOnly: true }, false)).toBe(false)
  })

  it("keeps the native menu when text is selected so it can be copied", () => {
    expect(allowsNativeContextMenu({ tagName: "P" }, true)).toBe(true)
  })
})

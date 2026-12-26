import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DOUBLE_CLICK_WAIT_MS, createProjectRowClicks } from "./projectRowClick"

describe("createProjectRowClicks", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const setUp = (isActive: boolean, hasSubprojects = true) => {
    const open = vi.fn()
    const toggle = vi.fn()
    const clicks = createProjectRowClicks()
    const click = (clickCount: number) =>
      clicks.click({ clickCount, isActive, hasSubprojects, open, toggle })
    return { open, toggle, clicks, click }
  }

  it("opens an inactive project once a second click is ruled out", () => {
    const { open, toggle, click } = setUp(false)
    click(1)
    expect(open).not.toHaveBeenCalled()
    vi.advanceTimersByTime(DOUBLE_CLICK_WAIT_MS)
    expect(open).toHaveBeenCalledTimes(1)
    expect(toggle).not.toHaveBeenCalled()
  })

  it("toggles an inactive project on a double-click without opening it", () => {
    const { open, toggle, click } = setUp(false)
    click(1)
    click(2)
    vi.runAllTimers()
    expect(toggle).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it("toggles the active project once for a click and once for a double-click", () => {
    const { open, toggle, click } = setUp(true)
    click(1)
    expect(toggle).toHaveBeenCalledTimes(1)
    click(2)
    click(3)
    expect(toggle).toHaveBeenCalledTimes(1)
    click(1)
    expect(toggle).toHaveBeenCalledTimes(2)
    expect(open).not.toHaveBeenCalled()
  })

  it("still toggles when the second click comes after the project opened", () => {
    const { open, toggle, click } = setUp(false)
    click(1)
    vi.advanceTimersByTime(DOUBLE_CLICK_WAIT_MS)
    click(2)
    expect(open).toHaveBeenCalledTimes(1)
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  it("opens a project without subprojects at once", () => {
    const { open, toggle, click } = setUp(false, false)
    click(1)
    expect(open).toHaveBeenCalledTimes(1)
    expect(toggle).not.toHaveBeenCalled()
  })

  it("never makes the keyboard wait", () => {
    const inactive = setUp(false)
    inactive.click(0)
    expect(inactive.open).toHaveBeenCalledTimes(1)
    const active = setUp(true)
    active.click(0)
    expect(active.toggle).toHaveBeenCalledTimes(1)
  })

  it("opens the waiting project early on flush and forgets it on cancel", () => {
    const { open, clicks, click } = setUp(false)
    click(1)
    clicks.flush()
    vi.runAllTimers()
    expect(open).toHaveBeenCalledTimes(1)
    click(1)
    clicks.cancel()
    vi.runAllTimers()
    expect(open).toHaveBeenCalledTimes(1)
  })
})

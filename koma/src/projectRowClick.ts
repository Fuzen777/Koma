/** How long a click on a closed project waits for a second one before opening it. */
export const DOUBLE_CLICK_WAIT_MS = 250

export interface ProjectRowClick {
  /** `event.detail`: 0 for the keyboard, then 1, 2… for successive clicks. */
  clickCount: number
  isActive: boolean
  hasSubprojects: boolean
  open: () => void
  toggle: () => void
}

export interface ProjectRowClicks {
  click: (input: ProjectRowClick) => void
  /** Opens the waiting project now, e.g. because the pointer went down somewhere else. */
  flush: () => void
  /** Forgets the waiting project without opening it. */
  cancel: () => void
}

/**
 * Click rules of a sidebar project: a click opens it, a double-click expands or collapses its
 * subprojects without opening it, and any click on the active project expands or collapses them.
 * Clicks of one series toggle once at most, so a double-click never undoes itself.
 */
export function createProjectRowClicks(): ProjectRowClicks {
  let waiting: { timer: ReturnType<typeof setTimeout>; open: () => void } | null = null
  let hasToggledInSeries = false

  const cancel = () => {
    if (waiting) {
      clearTimeout(waiting.timer)
      waiting = null
    }
  }

  const flush = () => {
    const open = waiting?.open
    cancel()
    open?.()
  }

  const click = ({ clickCount, isActive, hasSubprojects, open, toggle }: ProjectRowClick) => {
    if (!hasSubprojects) {
      open()
      return
    }
    if (clickCount === 0) {
      ;(isActive ? toggle : open)()
      return
    }
    if (clickCount === 1) {
      hasToggledInSeries = false
      if (!isActive) {
        flush()
        waiting = { timer: setTimeout(flush, DOUBLE_CLICK_WAIT_MS), open }
        return
      }
    }
    cancel()
    if (!hasToggledInSeries) {
      hasToggledInSeries = true
      toggle()
    }
  }

  return { click, flush, cancel }
}

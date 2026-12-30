import { useEffect } from "react"
import { usePresence } from "motion/react"

/** Longest close animation of Fuzen-Kit's Modal and ContextMenu, with a small margin. */
const FLOATING_EXIT_MS = 160

/**
 * Whether a Fuzen-Kit surface rendered inside `AnimatePresence` should still be open. Once its
 * parent removes it, the element is kept just long enough for Fuzen-Kit's own exit animation.
 */
export function useFloatingPresence(exitMs = FLOATING_EXIT_MS): boolean {
  const [isPresent, safeToRemove] = usePresence()
  useEffect(() => {
    if (isPresent) {
      return
    }
    const timer = window.setTimeout(safeToRemove, exitMs)
    return () => window.clearTimeout(timer)
  }, [exitMs, isPresent, safeToRemove])
  return isPresent
}

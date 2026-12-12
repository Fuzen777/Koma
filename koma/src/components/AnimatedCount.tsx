import { AnimatePresence, motion } from "motion/react"
import { MOTION_DURATION, MOTION_EASE } from "../motion"

/** Smoothly ticks tabular count badges when their numeric value changes. */
export function AnimatedCount({ value }: { value: number }) {
  return (
    <span className="relative inline-flex overflow-hidden align-baseline tabular-nums">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ opacity: 0, y: -5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 5 }}
          transition={{ duration: MOTION_DURATION.micro, ease: MOTION_EASE.out }}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

import { AnimatedNumber } from "@fuzen/ui/react"

/** A tabular count whose changed digits roll. */
export function AnimatedCount({ value }: { value: number }) {
  return <AnimatedNumber value={value} />
}

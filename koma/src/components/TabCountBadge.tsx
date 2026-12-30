import { AnimatedCount } from "./AnimatedCount"

/** Neutral compact count pill for informative project tabs (Concerns, Parked, Archive). */
export function TabCountBadge({ count, title }: { count: number; title: string }) {
  if (count <= 0) {
    return null
  }
  return (
    <span
      data-tooltip={`${count} ${title}`}
      data-tone="neutral" className="fui-badge tabular-nums bg-card/70 px-1"
    >
      <AnimatedCount value={count} />
    </span>
  )
}

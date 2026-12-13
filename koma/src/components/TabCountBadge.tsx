import { AnimatedCount } from "./AnimatedCount"

/** Neutral compact count pill for informative project tabs (Concerns, Parked, Archive). */
export function TabCountBadge({ count, title }: { count: number; title: string }) {
  if (count <= 0) {
    return null
  }
  return (
    <span
      title={`${count} ${title}`}
      className="tabular-nums inline-flex items-center rounded border border-line bg-card/70 px-1 py-0.5 text-[10px] leading-none font-medium text-fg-secondary"
    >
      <AnimatedCount value={count} />
    </span>
  )
}

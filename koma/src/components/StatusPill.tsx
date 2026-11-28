import type { StatusGroup } from "../bindings/StatusGroup"

interface StatusPillProps {
  label: string
  group: StatusGroup
}

function statusClasses(group: StatusGroup): { container: string; dot: string } {
  switch (group) {
    case "review":
      return {
        container: "border-accent-border bg-accent-soft text-accent",
        dot: "bg-accent",
      }
    case "active":
      return {
        container: "border-line-strong bg-input text-fg",
        dot: "bg-accent",
      }
    case "triage":
      return {
        container: "border-warning-border bg-warning-soft text-warning",
        dot: "bg-warning",
      }
    case "done":
      return {
        container: "border-success-border bg-success-soft text-success",
        dot: "bg-success",
      }
    case "pending":
      return {
        container: "border-line bg-input text-fg-secondary",
        dot: "bg-fg-secondary",
      }
    case "parked":
      return {
        container: "border-line bg-input text-fg-muted",
        dot: "bg-fg-muted",
      }
  }
}

export function StatusPill({ label, group }: StatusPillProps) {
  const styles = statusClasses(group)
  return (
    <span
      className={`inline-flex h-5 items-center gap-1.5 rounded border px-1.5 text-[11px] font-medium ${styles.container}`}
    >
      <span className={`size-1.5 rounded-full ${styles.dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"

interface EmptyStateProps {
  title: string
  description?: ReactNode
  icon?: LucideIcon
  /** The action that fills the list, when there is one. */
  action?: ReactNode
  className?: string
}

/** The shared Dashed Subtle Well for a list with nothing in it. */
export function EmptyState({ title, description, icon: Icon, action, className }: EmptyStateProps) {
  return (
    <div className={className ? `fui-empty ${className}` : "fui-empty"}>
      {Icon ? <Icon className="fui-empty-icon" aria-hidden="true" /> : null}
      <p className="fui-empty-title">{title}</p>
      {description ? <p className="fui-empty-desc">{description}</p> : null}
      {action}
    </div>
  )
}

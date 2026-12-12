import { useState, type FocusEvent, type MouseEvent, type ReactNode } from "react"
import {
  ACTION_ICONS,
  claimPendingLearnedAction,
  isActionLabelExpanded,
  type ActionIconId,
} from "../actionIcons"
import { usePatchSettings, useSettings } from "../queries"

export interface ExpandingIconButtonProps {
  actionId: ActionIconId
  label: string
  title?: string
  badge?: ReactNode
  size?: "xs" | "sm" | "md"
  tone?: "default" | "card" | "accent" | "active" | "primary" | "ghost"
  pressed?: boolean
  disabled?: boolean
  forceExpanded?: boolean
  ariaExpanded?: boolean
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  onBlur?: (event: FocusEvent<HTMLButtonElement>) => void
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<ExpandingIconButtonProps["size"]>, string> = {
  xs: "h-6 rounded px-1.5 text-[11px]",
  sm: "h-7 rounded px-2 text-xs",
  md: "h-8 rounded-lg px-2.5 text-xs",
}

const ICON_SIZE_CLASSES: Record<NonNullable<ExpandingIconButtonProps["size"]>, string> = {
  xs: "size-3",
  sm: "size-3.5",
  md: "size-3.5",
}

const TONE_CLASSES: Record<NonNullable<ExpandingIconButtonProps["tone"]>, string> = {
  default:
    "border border-line bg-input text-fg-secondary enabled:hover:border-line-strong enabled:hover:text-fg",
  card: "border border-line bg-card text-fg-secondary enabled:hover:border-line-strong enabled:hover:text-fg",
  accent: "border border-accent-border bg-accent-soft text-accent",
  active: "border border-line-strong bg-active text-fg",
  primary:
    "bg-accent-fill text-on-accent enabled:hover:bg-accent-fill-hover",
  ghost:
    "border border-transparent text-fg-muted enabled:hover:bg-input enabled:hover:text-fg",
}

/**
 * Icon button that stays expanded with its text label until hovered once, then collapses to
 * icon-only and expands smoothly on hover or keyboard focus (KOMA-045).
 */
export function ExpandingIconButton({
  actionId,
  label,
  title,
  badge,
  size = "md",
  tone = "default",
  pressed,
  disabled = false,
  forceExpanded = false,
  ariaExpanded,
  onClick,
  onBlur,
  className = "",
}: ExpandingIconButtonProps) {
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  const Icon = ACTION_ICONS[actionId]
  const learnedActions = settings?.learned_icon_actions
  const expanded = isActionLabelExpanded({
    actionId,
    learnedActions,
    alwaysShowLabels: settings?.always_show_button_labels,
    hoveredOrFocused: hovered || focused,
    forceExpanded,
  })

  const markLearned = () => {
    if (disabled || !settings) {
      return
    }
    const merged = claimPendingLearnedAction(settings.learned_icon_actions, actionId)
    if (merged) {
      patchSettings.mutate({ learned_icon_actions: merged })
    }
  }

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={ariaExpanded}
      title={title ?? label}
      disabled={disabled}
      onMouseEnter={() => {
        setHovered(true)
        markLearned()
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        setFocused(true)
        markLearned()
      }}
      onBlur={(event) => {
        setFocused(false)
        onBlur?.(event)
      }}
      onClick={onClick}
      className={`koma-pressable inline-flex shrink-0 items-center font-medium disabled:opacity-45 ${SIZE_CLASSES[size]} ${TONE_CLASSES[tone]} ${className}`}
    >
      <Icon className={`shrink-0 ${ICON_SIZE_CLASSES[size]}`} aria-hidden="true" />
      <span
        className={`overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${
          expanded ? "ml-1.5 max-w-44 opacity-100" : "ml-0 max-w-0 opacity-0"
        }`}
      >
        {label}
      </span>
      {badge !== undefined && badge !== null ? (
        <span className="tabular-nums ml-1 text-fg-muted">{badge}</span>
      ) : null}
    </button>
  )
}

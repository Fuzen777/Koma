import { useState, type FocusEvent, type MouseEvent, type ReactNode } from "react"
import { Button } from "@fuzen/ui/react"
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
  size?: "sm" | "md"
  tone?: "default" | "accent" | "active" | "primary" | "success" | "ghost"
  pressed?: boolean
  disabled?: boolean
  forceExpanded?: boolean
  ariaExpanded?: boolean
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  onBlur?: (event: FocusEvent<HTMLButtonElement>) => void
  className?: string
}

const TONE_VARIANTS: Record<
  NonNullable<ExpandingIconButtonProps["tone"]>,
  { variant: "primary" | "secondary" | "ghost" | "success"; active?: boolean }
> = {
  default: { variant: "secondary" },
  accent: { variant: "secondary", active: true },
  active: { variant: "secondary", active: true },
  primary: { variant: "primary" },
  success: { variant: "success" },
  ghost: { variant: "ghost" },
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
    <Button
      variant={TONE_VARIANTS[tone].variant}
      active={pressed ?? TONE_VARIANTS[tone].active}
      size={size}
      aria-label={label}
      aria-expanded={ariaExpanded}
      tooltip={title ?? label}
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
      className={`shrink-0 ${className}`}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span
        className={`overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none ${
          expanded ? "max-w-44 leading-snug opacity-100" : "-ml-1.5 max-w-0 opacity-0"
        }`}
      >
        {label}
      </span>
      {badge !== undefined && badge !== null ? (
        <span className="tabular-nums text-fg-muted">{badge}</span>
      ) : null}
    </Button>
  )
}

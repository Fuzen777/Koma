import { type FocusEvent, type MouseEvent, type ReactNode } from "react"
import { LearnedButton } from "@fuzen/ui/react"
import { ACTION_ICONS, actionUses, type ActionIconId } from "../actionIcons"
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

/** Fuzen-Kit's learned button for Koma's actions: the label goes after three clicks, counted per action. */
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
  const Icon = ACTION_ICONS[actionId]
  const uses = actionUses(actionId, settings?.icon_action_uses, settings?.learned_icon_actions)

  return (
    <LearnedButton
      icon={<Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      label={label}
      uses={uses}
      onUse={() => {
        if (settings) {
          patchSettings.mutate({ icon_action_uses: { ...settings.icon_action_uses, [actionId]: uses + 1 } })
        }
      }}
      alwaysShowLabel={forceExpanded || settings?.always_show_button_labels}
      badge={
        badge !== undefined && badge !== null ? (
          <span className="tabular-nums text-fg-muted">{badge}</span>
        ) : undefined
      }
      variant={TONE_VARIANTS[tone].variant}
      active={pressed ?? TONE_VARIANTS[tone].active}
      size={size}
      aria-expanded={ariaExpanded}
      tooltip={title}
      disabled={disabled}
      onBlur={onBlur}
      onClick={onClick}
      className={`shrink-0 ${className}`}
    />
  )
}

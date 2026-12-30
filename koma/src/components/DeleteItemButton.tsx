import { useState } from "react"
import { EyeOff, Trash2 } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { strings } from "../strings"

/**
 * Delete (or Hide) control for a status, type, label or subproject. Unused items go at once
 * (Undo comes in the toast); items still used by tasks first turn into an inline Confirm naming
 * how many tasks use them, which reverts when focus leaves it.
 */
export function DeleteItemButton({
  itemLabel,
  usageCount,
  disabled = false,
  variant = "delete",
  onDelete,
}: {
  itemLabel: string
  usageCount: number
  disabled?: boolean
  /** `hide` removes an inherited item from this project only. */
  variant?: "delete" | "hide"
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const Icon = variant === "hide" ? EyeOff : Trash2
  const actionLabel = variant === "hide" ? strings.settings.hideItem : strings.settings.deleteItem
  const confirmLabel =
    variant === "hide" ? strings.settings.confirmHide : strings.settings.confirmDelete

  if (confirming) {
    return (
      <Button
        autoFocus
        onClick={() => {
          setConfirming(false)
          onDelete()
        }}
        onBlur={() => setConfirming(false)}
        variant="danger"
        size="sm"
      >
        <Icon className="size-3" aria-hidden="true" />
        <span>
          {confirmLabel} · {usageCount}{" "}
          {usageCount === 1 ? strings.settings.taskSingular : strings.settings.taskPlural}
        </span>
      </Button>
    )
  }

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={disabled}
      aria-label={`${actionLabel} ${itemLabel}`}
      tooltip={actionLabel}
      onClick={() => (usageCount > 0 ? setConfirming(true) : onDelete())}
    >
      <Icon className="size-3" aria-hidden="true" />
    </Button>
  )
}

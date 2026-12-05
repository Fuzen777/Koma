import { useState } from "react"
import { EyeOff, Trash2 } from "lucide-react"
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
      <button
        type="button"
        autoFocus
        onClick={() => {
          setConfirming(false)
          onDelete()
        }}
        onBlur={() => setConfirming(false)}
        className="inline-flex h-6 items-center gap-1 rounded border border-danger-border bg-danger-soft px-2 text-[11px] font-medium text-danger transition-colors hover:bg-danger-soft-hover"
      >
        <Icon className="size-3" aria-hidden="true" />
        <span>
          {confirmLabel} · {usageCount}{" "}
          {usageCount === 1 ? strings.settings.taskSingular : strings.settings.taskPlural}
        </span>
      </button>
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${actionLabel} ${itemLabel}`}
      title={actionLabel}
      onClick={() => (usageCount > 0 ? setConfirming(true) : onDelete())}
      className={`flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input disabled:opacity-40 ${
        variant === "hide" ? "hover:text-fg" : "hover:text-danger"
      }`}
    >
      <Icon className="size-3" aria-hidden="true" />
    </button>
  )
}

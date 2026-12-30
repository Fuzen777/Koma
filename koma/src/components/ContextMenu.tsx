import type { ReactNode } from "react"
import {
  ContextMenu as SharedContextMenu,
  type ReactContextMenuEntry,
  type ReactContextMenuItem,
} from "@fuzen/ui/react"
import { useFloatingPresence } from "../floatingPresence"

export interface ContextMenuItem {
  id: string
  label: string
  icon?: ReactNode
  /** Marks the item matching the current value (the task's status or type). */
  isCurrent?: boolean
  danger?: boolean
  disabled?: boolean
  onSelect?: () => void
  submenu?: ContextMenuItem[]
}

export interface ContextMenuGroup {
  id: string
  items: ContextMenuItem[]
}

function toEntry(item: ContextMenuItem): ReactContextMenuItem {
  return {
    id: item.id,
    label: item.label,
    icon: item.icon,
    checked: item.isCurrent,
    danger: item.danger,
    disabled: item.disabled,
    onSelect: item.onSelect,
    submenu: item.submenu?.length ? item.submenu.map(toEntry) : undefined,
  }
}

function toEntries(groups: ContextMenuGroup[]): ReactContextMenuEntry[] {
  return groups
    .filter((group) => group.items.length > 0)
    .flatMap((group, index): ReactContextMenuEntry[] => [
      ...(index > 0 ? [{ type: "separator" as const, id: `${group.id}-separator` }] : []),
      ...group.items.map(toEntry),
    ])
}

interface ContextMenuProps {
  x: number
  y: number
  groups: ContextMenuGroup[]
  onClose: () => void
}

/** Fuzen-Kit's pointer-anchored menu, with Koma's items in groups split by hairlines. */
export function ContextMenu({ x, y, groups, onClose }: ContextMenuProps) {
  const open = useFloatingPresence()
  return <SharedContextMenu open={open} x={x} y={y} items={toEntries(groups)} onClose={onClose} />
}

import { createElement, type ReactNode } from "react"
import { getChangelogLucideIcon } from "./projectIcons"

/** Runtime resolver passed to `@fuzen/ui` `WhatsNewModal` previews so any Lucide icon renders live. */
export function resolveChangelogPreviewIcon(name: string): ReactNode | null {
  const Icon = getChangelogLucideIcon(name)
  if (!Icon) {
    return null
  }
  return createElement(Icon, { className: "size-3.5", "aria-hidden": true })
}

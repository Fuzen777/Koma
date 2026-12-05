import { FolderGit2 } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { getProjectColor } from "../projectColor"
import { LUCIDE_ICONS } from "../projectIcons"

/** The project's chosen Lucide icon (FolderGit2 by default), tinted with its color when it has one. */
export function ProjectIcon({
  config,
  className = "size-4",
  muted = false,
}: {
  config: Pick<ProjectConfig, "icon" | "color"> | undefined
  className?: string
  /** Leaves an uncolored icon in Text Muted (sidebar rows that are not selected). */
  muted?: boolean
}) {
  const Icon = (config?.icon && LUCIDE_ICONS[config.icon]) || FolderGit2
  const color = getProjectColor(config)
  return (
    <Icon
      className={`shrink-0 ${className} ${color ? "" : muted ? "text-fg-muted" : "text-fg"}`}
      style={color ? { color } : undefined}
      aria-hidden="true"
    />
  )
}

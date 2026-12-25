import { Boxes, FolderGit2 } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { getProjectColor } from "../projectColor"
import { LUCIDE_ICONS, isFileIcon } from "../projectIcons"
import { useProjectFileIcon } from "../queries"

/**
 * The project's chosen icon (Lucide name or `file:<relpath>`, FolderGit2 by default).
 * Lucide icons tint with the project color; file icons keep their native colors.
 */
export function ProjectIcon({
  config,
  projectUid,
  className = "size-4",
  muted = false,
}: {
  config: Pick<ProjectConfig, "icon" | "color"> | undefined
  projectUid?: string
  className?: string
  /** Leaves an uncolored Lucide icon in Text Muted (sidebar rows that are not selected). */
  muted?: boolean
}) {
  const icon = config?.icon
  const fileIcon = isFileIcon(icon)
  const { data: resolved } = useProjectFileIcon(projectUid, fileIcon ? icon : null)

  if (fileIcon && resolved?.exists && resolved.data_url) {
    return (
      <img
        src={resolved.data_url}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`shrink-0 object-contain ${className}`}
      />
    )
  }

  const Icon = (!fileIcon && icon && LUCIDE_ICONS[icon]) || FolderGit2
  const color = getProjectColor(config)
  return (
    <Icon
      className={`shrink-0 ${className} ${color ? "" : muted ? "text-fg-muted" : "text-fg"}`}
      style={color ? { color } : undefined}
      aria-hidden="true"
    />
  )
}

/**
 * A subproject's chosen icon (Lucide name or `file:<relpath>`, Boxes by default).
 * File icons keep their native colors and fall back cleanly to Boxes when missing.
 */
export function SubprojectIcon({
  projectUid,
  subproject,
  className = "size-3.5",
  muted = false,
}: {
  projectUid?: string
  subproject: Pick<SubprojectDef, "icon"> | undefined
  className?: string
  muted?: boolean
}) {
  const icon = subproject?.icon
  const fileIcon = isFileIcon(icon)
  const { data: resolved } = useProjectFileIcon(projectUid, fileIcon ? icon : null)

  if (fileIcon && resolved?.exists && resolved.data_url) {
    return (
      <img
        src={resolved.data_url}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`shrink-0 object-contain ${className}`}
      />
    )
  }

  const Icon = (!fileIcon && icon && LUCIDE_ICONS[icon]) || Boxes
  return (
    <Icon
      className={`shrink-0 ${className} ${muted ? "text-fg-muted" : "text-fg"}`}
      aria-hidden="true"
    />
  )
}

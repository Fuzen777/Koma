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
  slotClassName,
  lucideSlotClassName,
  roundedFileIcon = false,
  muted = false,
}: {
  config: Pick<ProjectConfig, "icon" | "color"> | undefined
  projectUid?: string
  className?: string
  /** Centers Lucide icons inside a fixed slot while letting custom file icons fill it. */
  slotClassName?: string
  /** Optional styling applied to the slot wrapper only when rendering a Lucide/fallback icon. */
  lucideSlotClassName?: string
  /** Applies soft 4 px rounded corners to custom file icons. */
  roundedFileIcon?: boolean
  /** Leaves an uncolored Lucide icon in Text Muted (sidebar rows that are not selected). */
  muted?: boolean
}) {
  const icon = config?.icon
  const fileIcon = isFileIcon(icon)
  const { data: resolved } = useProjectFileIcon(projectUid, fileIcon ? icon : null)
  const radiusClass = roundedFileIcon ? "rounded-[4px]" : ""

  if (fileIcon && resolved?.exists && resolved.data_url) {
    const img = (
      <img
        src={resolved.data_url}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`shrink-0 object-contain ${radiusClass} ${slotClassName ? "size-full" : className}`}
      />
    )
    if (slotClassName) {
      return (
        <span className={`inline-flex shrink-0 items-center justify-center ${slotClassName}`}>
          {img}
        </span>
      )
    }
    return img
  }

  const Icon = (!fileIcon && icon && LUCIDE_ICONS[icon]) || FolderGit2
  const color = getProjectColor(config)
  const glyph = (
    <Icon
      className={`shrink-0 ${className} ${color ? "" : muted ? "text-fg-muted" : "text-fg"}`}
      style={color ? { color } : undefined}
      aria-hidden="true"
    />
  )
  if (slotClassName) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center ${slotClassName} ${lucideSlotClassName ?? ""}`}
      >
        {glyph}
      </span>
    )
  }
  return glyph
}

/**
 * A subproject's chosen icon (Lucide name or `file:<relpath>`, Boxes by default).
 * File icons keep their native colors and fall back cleanly to Boxes when missing.
 */
export function SubprojectIcon({
  projectUid,
  subproject,
  className = "size-3.5",
  slotClassName,
  roundedFileIcon = false,
  muted = false,
}: {
  projectUid?: string
  subproject: Pick<SubprojectDef, "icon"> | undefined
  className?: string
  /** Centers Lucide icons inside a fixed slot while letting custom file icons fill it. */
  slotClassName?: string
  /** Applies soft 4 px rounded corners to custom file icons. */
  roundedFileIcon?: boolean
  muted?: boolean
}) {
  const icon = subproject?.icon
  const fileIcon = isFileIcon(icon)
  const { data: resolved } = useProjectFileIcon(projectUid, fileIcon ? icon : null)
  const radiusClass = roundedFileIcon ? "rounded-[4px]" : ""

  if (fileIcon && resolved?.exists && resolved.data_url) {
    const img = (
      <img
        src={resolved.data_url}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`shrink-0 object-contain ${radiusClass} ${slotClassName ? "size-full" : className}`}
      />
    )
    if (slotClassName) {
      return (
        <span className={`inline-flex shrink-0 items-center justify-center ${slotClassName}`}>
          {img}
        </span>
      )
    }
    return img
  }

  const Icon = (!fileIcon && icon && LUCIDE_ICONS[icon]) || Boxes
  const glyph = (
    <Icon
      className={`shrink-0 ${className} ${muted ? "text-fg-muted" : "text-fg"}`}
      aria-hidden="true"
    />
  )
  if (slotClassName) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center ${slotClassName}`}>
        {glyph}
      </span>
    )
  }
  return glyph
}

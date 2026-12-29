import { Boxes, FolderGit2 } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { SubprojectDef } from "../bindings/SubprojectDef"
import { getProjectColor } from "../projectColor"
import { LUCIDE_ICONS, isFileIcon } from "../projectIcons"
import { useProjectFileIcon, useProjectFolderIcon, useSettings } from "../queries"
import { iconFromSubprojectName } from "../subprojectIcons"

/**
 * The project's chosen icon (Lucide name or `file:<relpath>`), else the one Windows shows for its
 * folder, else FolderGit2.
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
  const { data: folderIcon } = useProjectFolderIcon(projectUid, !icon)
  const chosenImage = fileIcon && resolved?.exists ? resolved.data_url : null
  const image = icon ? chosenImage : folderIcon
  const radiusClass = roundedFileIcon ? "rounded-[4px]" : ""

  if (image) {
    const img = (
      <img
        src={image}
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

interface SubprojectIconProps {
  projectUid?: string
  className?: string
  /** Centers Lucide icons inside a fixed slot while letting custom file icons fill it. */
  slotClassName?: string
  /** Applies soft 4 px rounded corners to custom file icons. */
  roundedFileIcon?: boolean
  muted?: boolean
}

/**
 * A subproject's chosen icon (Lucide name or `file:<relpath>`), else one matching a word of its name
 * unless Settings turns that off, else Boxes.
 */
export function SubprojectIcon({
  subproject,
  ...props
}: SubprojectIconProps & {
  subproject: Pick<SubprojectDef, "icon" | "name"> | undefined
}) {
  const { data: settings } = useSettings()
  const fromName =
    subproject && (settings?.subproject_icons_from_names ?? true)
      ? iconFromSubprojectName(subproject.name)
      : null
  return <SubprojectGlyph {...props} icon={subproject?.icon || fromName} />
}

/** File icons keep their native colors and fall back cleanly to Boxes when missing. */
function SubprojectGlyph({
  projectUid,
  icon,
  className = "size-3.5",
  slotClassName,
  roundedFileIcon = false,
  muted = false,
}: SubprojectIconProps & { icon: string | null }) {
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

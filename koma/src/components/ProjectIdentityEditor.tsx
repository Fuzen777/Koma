import { useRef, useState } from "react"
import { AlertTriangle } from "lucide-react"
import { ColorPickerPopover } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import { effectiveTheme } from "../colorScheme"
import {
  normalizeProjectColorOnCommit,
  projectColorPresets,
  projectColorToHex,
  resolveProjectColor,
} from "../projectColor"
import { isFileIcon } from "../projectIcons"
import { useProjectFileIcon } from "../queries"
import { strings } from "../strings"
import { IconPicker } from "./IconPicker"
import { ProjectIcon } from "./ProjectIcon"

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

/** Icon and color of a project: Lucide icons, custom file icons, or the shared `@fuzen/ui` color picker. */
export function ProjectIdentityEditor({
  projectUid,
  projectPath,
  config,
  onChange,
}: {
  projectUid: string
  projectPath: string
  config: ProjectConfig
  onChange: (changes: Partial<Pick<ProjectConfig, "icon" | "color">>) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [colorAnchor, setColorAnchor] = useState<HTMLButtonElement | null>(null)
  const [previewHex, setPreviewHex] = useState<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const colorTriggerRef = useRef<HTMLButtonElement | null>(null)
  const isDark = effectiveTheme() === "dark"
  const presets = projectColorPresets(isDark, strings.projectIdentity.colors)
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches

  const { data: resolvedFileIcon } = useProjectFileIcon(
    projectUid,
    isFileIcon(config.icon) ? config.icon : null,
  )
  const missingFileIcon = Boolean(isFileIcon(config.icon) && resolvedFileIcon && !resolvedFileIcon.exists)

  const resolvedColor = resolveProjectColor(config.color)
  const displayColor = previewHex ?? resolvedColor ?? undefined
  const colorName =
    config.color && config.color in strings.projectIdentity.colors
      ? strings.projectIdentity.colors[config.color as keyof typeof strings.projectIdentity.colors]
      : config.color ?? strings.projectIdentity.noColor

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="relative flex flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.projectIdentity.iconLabel}
        </span>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg"
        >
          <ProjectIcon config={config} projectUid={projectUid} />
          <span>{strings.projectIdentity.chooseIcon}</span>
        </button>
        {missingFileIcon ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-warning">
            <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
            <span>{strings.projectIdentity.missingFileIconBadge}</span>
          </span>
        ) : null}
        {pickerOpen ? (
          <IconPicker
            mode="project"
            selected={config.icon}
            anchorRef={triggerRef}
            fileIconContext={{ projectUid, projectPath, subprojectId: null, subprojectFolder: null }}
            onPick={(icon) => {
              setPickerOpen(false)
              onChange({ icon: icon ?? undefined })
            }}
            onClose={() => setPickerOpen(false)}
          />
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.projectIdentity.colorLabel}
        </span>
        <button
          ref={colorTriggerRef}
          type="button"
          aria-expanded={colorAnchor !== null}
          data-tooltip={strings.taxonomy.chooseColor}
          onClick={() => {
            setPreviewHex(null)
            setColorAnchor((prev) => (prev ? null : colorTriggerRef.current))
          }}
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg"
        >
          <span
            aria-hidden="true"
            style={displayColor ? { backgroundColor: displayColor } : undefined}
            className={`size-4 shrink-0 rounded-full border ${
              displayColor ? "border-transparent" : "border-line-strong bg-surface"
            }`}
          />
          <span className={config.color && !colorName.includes(" ") && config.color.startsWith("#") ? "font-mono" : undefined}>
            {colorName}
          </span>
        </button>
        {colorAnchor ? (
          <ColorPickerPopover
            anchor={colorAnchor}
            value={projectColorToHex(config.color, isDark)}
            presets={presets}
            allowClear
            isCleared={!config.color}
            onPreview={(hex) => setPreviewHex(hex)}
            onCommit={(hex) => {
              setPreviewHex(null)
              onChange({ color: normalizeProjectColorOnCommit(hex, isDark) })
            }}
            onClear={() => {
              setPreviewHex(null)
              onChange({ color: undefined })
            }}
            onClose={() => {
              setPreviewHex(null)
              setColorAnchor(null)
            }}
            reducedMotion={reducedMotion}
            manageTooltips={false}
            labels={strings.colorPicker}
          />
        ) : null}
      </div>
    </div>
  )
}

import { useRef, useState } from "react"
import { Check, AlertTriangle } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import {
  PROJECT_COLORS,
  isCustomProjectColor,
  resolveProjectColor,
} from "../projectColor"
import { isFileIcon } from "../projectIcons"
import { useProjectFileIcon } from "../queries"
import { strings } from "../strings"
import { CommitTextInput } from "./CommitTextInput"
import { IconPicker } from "./IconPicker"
import { ProjectIcon } from "./ProjectIcon"

/** Icon and color of a project: Lucide icons, custom file icons, the shared palette, or a custom hex. */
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
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const customColor = isCustomProjectColor(config.color) ? (config.color ?? "") : ""
  const { data: resolvedFileIcon } = useProjectFileIcon(
    projectUid,
    isFileIcon(config.icon) ? config.icon : null,
  )
  const missingFileIcon = Boolean(isFileIcon(config.icon) && resolvedFileIcon && !resolvedFileIcon.exists)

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
        <div
          role="radiogroup"
          aria-label={strings.projectIdentity.colorLabel}
          className="flex h-8 flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!config.color}
            aria-label={strings.projectIdentity.noColor}
            title={strings.projectIdentity.noColor}
            onClick={() => onChange({ color: undefined })}
            className={`flex size-6 items-center justify-center rounded-full border border-line-strong bg-input ${
              !config.color ? "ring-2 ring-accent ring-offset-1 ring-offset-bg" : ""
            }`}
          >
            {!config.color ? <Check className="size-3 text-fg-muted" aria-hidden="true" /> : null}
          </button>
          {PROJECT_COLORS.map((name) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={config.color === name}
              aria-label={strings.projectIdentity.colors[name]}
              title={strings.projectIdentity.colors[name]}
              onClick={() => onChange({ color: name })}
              style={{ backgroundColor: resolveProjectColor(name) ?? undefined }}
              className={`size-6 rounded-full ${
                config.color === name ? "ring-2 ring-accent ring-offset-1 ring-offset-bg" : ""
              }`}
            />
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.projectIdentity.customColorLabel}
        </span>
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            style={customColor ? { backgroundColor: customColor } : undefined}
            className="size-6 shrink-0 rounded-full border border-line-strong bg-input"
          />
          <CommitTextInput
            value={customColor}
            placeholder="#7c3aed"
            isValid={(next) => isCustomProjectColor(next.startsWith("#") ? next : `#${next}`)}
            onCommit={(next) => {
              if (!next) {
                if (customColor) {
                  onChange({ color: undefined })
                }
                return
              }
              const hex = next.startsWith("#") ? next : `#${next}`
              if (isCustomProjectColor(hex)) {
                onChange({ color: hex.toLowerCase() })
              }
            }}
            className="h-8 w-28 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:text-fg-muted"
          />
        </span>
        <span className="text-[11px] text-fg-muted">{strings.projectIdentity.customColorHint}</span>
      </label>
    </div>
  )
}

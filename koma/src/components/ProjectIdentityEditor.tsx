import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Search } from "lucide-react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import {
  PROJECT_COLORS,
  isCustomProjectColor,
  resolveProjectColor,
} from "../projectColor"
import { LUCIDE_ICONS, searchIconNames } from "../projectIcons"
import { strings } from "../strings"
import { CommitTextInput } from "./CommitTextInput"
import { ProjectIcon } from "./ProjectIcon"

const MAX_ICON_RESULTS = 120

function IconPicker({
  selected,
  onPick,
  onClose,
}: {
  selected: string | undefined
  onPick: (icon: string | null) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const panelRef = useRef<HTMLDivElement | null>(null)
  const results = useMemo(() => searchIconNames(query, MAX_ICON_RESULTS), [query])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [onClose])

  return (
    <div
      ref={panelRef}
      className="absolute top-full left-0 z-40 mt-1 flex w-80 flex-col gap-2 rounded-xl border border-line-strong bg-bg p-2.5 shadow-xl"
    >
      <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-input px-2.5">
        <Search className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
        <input
          type="text"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={strings.projectIdentity.searchIcons}
          aria-label={strings.projectIdentity.searchIcons}
          className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
        />
      </label>
      <div className="koma-scroll grid max-h-56 grid-cols-8 gap-1 overflow-y-auto">
        {results.map((name) => {
          const Icon = LUCIDE_ICONS[name]
          return (
            <button
              key={name}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={selected === name}
              onClick={() => onPick(name)}
              className={`flex size-8 items-center justify-center rounded-lg transition-colors ${
                selected === name
                  ? "bg-active text-fg"
                  : "text-fg-secondary hover:bg-input hover:text-fg"
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
            </button>
          )
        })}
        {results.length === 0 ? (
          <p className="col-span-8 px-1 py-2 text-xs text-fg-muted">
            {strings.projectIdentity.noIcons}
          </p>
        ) : null}
      </div>
      <div className="flex justify-end border-t border-line pt-2">
        <button
          type="button"
          onClick={() => onPick(null)}
          className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
        >
          {strings.projectIdentity.defaultIcon}
        </button>
      </div>
    </div>
  )
}

/** Icon and color of a project: Lucide icons, the shared palette, or a custom hex. */
export function ProjectIdentityEditor({
  config,
  onChange,
}: {
  config: ProjectConfig
  onChange: (changes: Partial<Pick<ProjectConfig, "icon" | "color">>) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const customColor = isCustomProjectColor(config.color) ? (config.color ?? "") : ""

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="relative flex flex-col gap-1">
        <span className="text-xs font-medium text-fg-secondary">
          {strings.projectIdentity.iconLabel}
        </span>
        <button
          type="button"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg"
        >
          <ProjectIcon config={config} />
          <span>{strings.projectIdentity.chooseIcon}</span>
        </button>
        {pickerOpen ? (
          <IconPicker
            selected={config.icon}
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

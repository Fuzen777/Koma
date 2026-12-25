import { useRef, useState } from "react"
import { ColorPickerPopover as SharedColorPickerPopover } from "@fuzen/ui/react"
import { effectiveTheme } from "../colorScheme"
import {
  normalizeProjectColorOnCommit,
  projectColorPresets,
  projectColorToHex,
} from "../projectColor"
import { strings } from "../strings"

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

interface ColorPickerPopoverProps {
  color?: string
  resolvedColor: string | null
  editable: boolean
  itemLabel: string
  lockedHint?: string
  onChange: (color: string | undefined) => void
}

/**
 * Compact color swatch indicator and popover picker for taxonomy rows (statuses, types, labels),
 * powered by `@fuzen/ui/react`'s shared `ColorPickerPopover`.
 */
export function ColorPickerPopover({
  color,
  resolvedColor,
  editable,
  itemLabel,
  lockedHint,
  onChange,
}: ColorPickerPopoverProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [previewHex, setPreviewHex] = useState<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const isDark = effectiveTheme() === "dark"
  const presets = projectColorPresets(isDark, strings.projectIdentity.colors)
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches

  const activeColor = previewHex ?? resolvedColor ?? undefined
  const dotStyle = activeColor ? { backgroundColor: activeColor } : undefined

  if (!editable) {
    return (
      <span
        data-tooltip={lockedHint}
        className="flex size-6 shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        <span
          style={dotStyle}
          className={`size-3.5 rounded-full border ${
            resolvedColor ? "border-transparent" : "border-line-strong bg-input"
          }`}
        />
      </span>
    )
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={anchor !== null}
        aria-label={`${strings.taxonomy.chooseColor}: ${itemLabel}`}
        data-tooltip={strings.taxonomy.chooseColor}
        onClick={() => {
          setPreviewHex(null)
          setAnchor((prev) => (prev ? null : triggerRef.current))
        }}
        className="flex size-6 items-center justify-center rounded border border-line bg-input transition-colors hover:border-line-strong"
      >
        <span
          style={dotStyle}
          className={`size-3.5 rounded-full border ${
            activeColor ? "border-transparent" : "border-line-strong bg-surface"
          }`}
        />
      </button>

      {anchor ? (
        <SharedColorPickerPopover
          anchor={anchor}
          value={projectColorToHex(color, isDark)}
          presets={presets}
          allowClear
          isCleared={!color}
          onPreview={(hex) => setPreviewHex(hex)}
          onCommit={(hex) => {
            setPreviewHex(null)
            onChange(normalizeProjectColorOnCommit(hex, isDark))
          }}
          onClear={() => {
            setPreviewHex(null)
            onChange(undefined)
          }}
          onClose={() => {
            setPreviewHex(null)
            setAnchor(null)
          }}
          reducedMotion={reducedMotion}
          manageTooltips={false}
          labels={strings.colorPicker}
        />
      ) : null}
    </div>
  )
}

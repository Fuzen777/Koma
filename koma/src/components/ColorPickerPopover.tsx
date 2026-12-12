import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Check } from "lucide-react"
import { POPOVER_MOTION } from "../motion"
import {
  PROJECT_COLORS,
  isCustomProjectColor,
  resolveProjectColor,
} from "../projectColor"
import { strings } from "../strings"
import { CommitTextInput } from "./CommitTextInput"

interface ColorPickerPopoverProps {
  color?: string
  resolvedColor: string | null
  editable: boolean
  itemLabel: string
  lockedHint?: string
  onChange: (color: string | undefined) => void
}

/**
 * Compact color swatch indicator and popover picker for taxonomy rows (statuses, types, labels).
 * Locked built-in / inherited items render a read-only dot with an explanatory tooltip.
 */
export function ColorPickerPopover({
  color,
  resolvedColor,
  editable,
  itemLabel,
  lockedHint,
  onChange,
}: ColorPickerPopoverProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const customColor = isCustomProjectColor(color) ? (color ?? "") : ""

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const dotStyle = resolvedColor ? { backgroundColor: resolvedColor } : undefined

  if (!editable) {
    return (
      <span
        title={lockedHint}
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
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${strings.taxonomy.chooseColor}: ${itemLabel}`}
        title={strings.taxonomy.chooseColor}
        onClick={() => setOpen((prev) => !prev)}
        className="flex size-6 items-center justify-center rounded border border-line bg-input transition-colors hover:border-line-strong"
      >
        <span
          style={dotStyle}
          className={`size-3.5 rounded-full border ${
            resolvedColor ? "border-transparent" : "border-line-strong bg-surface"
          }`}
        />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="color-popover"
            {...POPOVER_MOTION}
            role="dialog"
            aria-label={`${strings.taxonomy.colorLabel}: ${itemLabel}`}
            className="absolute top-full left-0 z-40 mt-1 flex w-60 flex-col gap-2.5 rounded-xl border border-line-strong bg-bg p-3 shadow-xl"
          >
          <span className="text-xs font-medium text-fg-secondary">
            {strings.taxonomy.colorLabel}
          </span>
          <div
            role="radiogroup"
            aria-label={strings.taxonomy.colorLabel}
            className="grid grid-cols-7 gap-1.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!color}
              aria-label={strings.projectIdentity.noColor}
              title={strings.projectIdentity.noColor}
              onClick={() => {
                onChange(undefined)
                setOpen(false)
              }}
              className={`flex size-6 items-center justify-center rounded-full border border-line-strong bg-input ${
                !color ? "ring-2 ring-accent ring-offset-1 ring-offset-bg" : ""
              }`}
            >
              {!color ? <Check className="size-3 text-fg-muted" aria-hidden="true" /> : null}
            </button>
            {PROJECT_COLORS.map((name) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={color === name}
                aria-label={strings.projectIdentity.colors[name]}
                title={strings.projectIdentity.colors[name]}
                onClick={() => {
                  onChange(name)
                  setOpen(false)
                }}
                style={{ backgroundColor: resolveProjectColor(name) ?? undefined }}
                className={`size-6 rounded-full ${
                  color === name ? "ring-2 ring-accent ring-offset-1 ring-offset-bg" : ""
                }`}
              />
            ))}
          </div>

          <label className="flex flex-col gap-1 border-t border-line pt-2">
            <span className="text-[11px] font-medium text-fg-secondary">
              {strings.projectIdentity.customColorLabel}
            </span>
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                style={customColor ? { backgroundColor: customColor } : undefined}
                className="size-5 shrink-0 rounded-full border border-line-strong bg-input"
              />
              <CommitTextInput
                value={customColor}
                placeholder="#rrggbb"
                isValid={(next) => isCustomProjectColor(next.startsWith("#") ? next : `#${next}`)}
                onCommit={(next) => {
                  if (!next) {
                    if (customColor) {
                      onChange(undefined)
                    }
                    return
                  }
                  const hex = next.startsWith("#") ? next : `#${next}`
                  if (isCustomProjectColor(hex)) {
                    onChange(hex.toLowerCase())
                    setOpen(false)
                  }
                }}
                className="h-7 min-w-0 flex-1 rounded border border-line bg-input px-2 font-mono text-xs text-fg placeholder:text-fg-muted"
              />
            </span>
          </label>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

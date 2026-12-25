import {
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { ITEM_ICON_NAMES, getChangelogIconSvg } from "@fuzen/ui/core"
import { Search } from "lucide-react"
import { clampMenuPosition } from "../menuPosition"
import { POPOVER_MOTION } from "../motion"
import {
  CURATED_CHANGELOG_ICON_SET,
  LUCIDE_ICONS,
  getChangelogLucideIcon,
  searchChangelogIconNames,
  searchIconNames,
} from "../projectIcons"
import { strings } from "../strings"

const MAX_ICON_RESULTS = 120

/** Renders a changelog icon slug via `lucide-react`, falling back to `@fuzen/ui` curated SVGs. */
export function ChangelogIconGlyph({
  name,
  className = "size-4",
}: {
  name: string
  className?: string
}) {
  const Icon = getChangelogLucideIcon(name)
  if (Icon) {
    return createElement(Icon, { className, "aria-hidden": true })
  }
  const svg = getChangelogIconSvg(name)
  if (svg) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center [&>svg]:size-full ${className}`}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    )
  }
  return null
}

interface IconPickerProps {
  mode: "project" | "changelog"
  selected: string | null | undefined
  anchorRef: RefObject<HTMLElement | null>
  onPick: (icon: string | null) => void
  onClose: () => void
  clearLabel?: string
}

/** Portaled searchable Lucide icon picker shared by project identity and changelog entries. */
export function IconPicker({
  mode,
  selected,
  anchorRef,
  onPick,
  onClose,
  clearLabel,
}: IconPickerProps) {
  const [query, setQuery] = useState("")
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  const trimmedQuery = query.trim()
  const projectResults = useMemo(
    () => (mode === "project" ? searchIconNames(query, MAX_ICON_RESULTS) : []),
    [mode, query],
  )
  const changelogResults = useMemo(
    () => (mode === "changelog" ? searchChangelogIconNames(query, MAX_ICON_RESULTS) : []),
    [mode, query],
  )

  const normalizedSelected =
    mode === "changelog" ? (selected?.trim().toLowerCase() ?? null) : (selected ?? null)

  useLayoutEffect(() => {
    const anchorEl = anchorRef.current
    if (!anchorEl || !panelRef.current) {
      return
    }
    const anchorRect = anchorEl.getBoundingClientRect()
    const panelRect = panelRef.current.getBoundingClientRect()
    setPosition(
      clampMenuPosition({
        anchorX: anchorRect.left,
        anchorY: anchorRect.bottom + 4,
        width: panelRef.current.offsetWidth || panelRect.width,
        height: panelRef.current.offsetHeight || panelRect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    )
  }, [anchorRef, mode, trimmedQuery])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !anchorRef.current?.contains(target)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        onClose()
        anchorRef.current?.focus()
      }
    }
    const onResize = () => onClose()
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("resize", onResize)
    }
  }, [anchorRef, onClose])

  if (typeof document === "undefined") {
    return null
  }

  const renderIconButton = (name: string) => {
    const isSelected = normalizedSelected === name
    return (
      <button
        key={name}
        type="button"
        title={name}
        aria-label={name}
        aria-pressed={isSelected}
        onClick={() => onPick(name)}
        className={`flex size-8 items-center justify-center rounded-lg transition-colors ${
          isSelected ? "bg-active text-fg" : "text-fg-secondary hover:bg-input hover:text-fg"
        }`}
      >
        {mode === "project" ? (
          (() => {
            const Icon = LUCIDE_ICONS[name]
            return Icon ? createElement(Icon, { className: "size-4", "aria-hidden": true }) : null
          })()
        ) : (
          <ChangelogIconGlyph name={name} className="size-4" />
        )}
      </button>
    )
  }

  const showGroupedChangelog = mode === "changelog" && trimmedQuery.length === 0
  const suggestedNames = showGroupedChangelog ? ITEM_ICON_NAMES : []
  const otherChangelogNames = showGroupedChangelog
    ? changelogResults.filter((slug) => !CURATED_CHANGELOG_ICON_SET.has(slug))
    : []
  const hasAnyResults =
    mode === "project" ? projectResults.length > 0 : changelogResults.length > 0

  return createPortal(
    <AnimatePresence>
      <motion.div
        {...POPOVER_MOTION}
        ref={panelRef}
        role="dialog"
        aria-label={strings.projectIdentity.chooseIcon}
        style={{
          left: position?.left ?? 0,
          top: position?.top ?? 0,
          visibility: position ? "visible" : "hidden",
        }}
        className="fixed z-50 flex w-80 flex-col gap-2 rounded-xl border border-line-strong bg-bg p-2.5 shadow-xl"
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

        <div className="koma-scroll flex max-h-64 flex-col gap-2 overflow-y-auto">
          {!hasAnyResults ? (
            <p className="px-1 py-2 text-xs text-fg-muted">{strings.projectIdentity.noIcons}</p>
          ) : showGroupedChangelog ? (
            <>
              <div className="flex flex-col gap-1">
                <span className="px-1 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
                  {strings.changelog.suggestedIconsHeading}
                </span>
                <div className="grid grid-cols-8 gap-1">
                  {suggestedNames.map(renderIconButton)}
                </div>
              </div>
              {otherChangelogNames.length > 0 ? (
                <div className="flex flex-col gap-1 border-t border-line pt-2">
                  <span className="px-1 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
                    {strings.changelog.allIconsHeading}
                  </span>
                  <div className="grid grid-cols-8 gap-1">
                    {otherChangelogNames.map(renderIconButton)}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid grid-cols-8 gap-1">
              {(mode === "project" ? projectResults : changelogResults).map(renderIconButton)}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-line pt-2">
          <button
            type="button"
            onClick={() => onPick(null)}
            className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {clearLabel ??
              (mode === "project"
                ? strings.projectIdentity.defaultIcon
                : strings.changelog.clearIcon)}
          </button>
        </div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  )
}

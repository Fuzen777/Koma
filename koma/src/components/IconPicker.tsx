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
import { AlertTriangle, FolderOpen, Search } from "lucide-react"
import { formatApiError, pickIconFile } from "../api"
import { clampMenuPosition } from "../menuPosition"
import { POPOVER_MOTION } from "../motion"
import {
  CURATED_CHANGELOG_ICON_SET,
  LUCIDE_ICONS,
  type FileIconFormat,
  fileIconParentDir,
  fileIconRelativePath,
  formatIconDimensions,
  getChangelogLucideIcon,
  groupDiscoveredIcons,
  isFileIcon,
  joinDefaultBrowsePath,
  presentFileIconFormats,
  searchChangelogIconNames,
  searchIconNames,
} from "../projectIcons"
import {
  useDiscoveredProjectIcons,
  useImportProjectIcon,
  useProjectFileIcon,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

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

export interface FileIconPickerContext {
  projectUid: string
  projectPath: string
  subprojectId?: string | null
  subprojectFolder?: string | null
}

interface IconPickerProps {
  mode: "project" | "changelog"
  selected: string | null | undefined
  anchorRef: RefObject<HTMLElement | null>
  onPick: (icon: string | null) => void
  onClose: () => void
  clearLabel?: string
  fileIconContext?: FileIconPickerContext
  onImportedExternalIcon?: () => void
}

/** Portaled searchable icon picker shared by project identity, subprojects, and changelog entries. */
export function IconPicker({
  mode,
  selected,
  anchorRef,
  onPick,
  onClose,
  clearLabel,
  fileIconContext,
  onImportedExternalIcon,
}: IconPickerProps) {
  const [query, setQuery] = useState("")
  const [formatFilter, setFormatFilter] = useState<FileIconFormat | "all">("all")
  const [hoveredPath, setHoveredPath] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const { pushToast } = useToast()

  const showFileIcons = mode === "project" && Boolean(fileIconContext)
  const importIcon = useImportProjectIcon()
  const { data: discoveredCandidates = [], isLoading: isLoadingCandidates } =
    useDiscoveredProjectIcons(
      fileIconContext?.projectUid,
      fileIconContext?.subprojectFolder,
      showFileIcons,
    )
  const { data: resolvedSelectedFile } = useProjectFileIcon(
    fileIconContext?.projectUid,
    showFileIcons && isFileIcon(selected) ? selected : null,
  )

  const trimmedQuery = query.trim()
  const queryLower = trimmedQuery.toLowerCase()
  const projectResults = useMemo(
    () => (mode === "project" ? searchIconNames(query, MAX_ICON_RESULTS) : []),
    [mode, query],
  )
  const changelogResults = useMemo(
    () => (mode === "changelog" ? searchChangelogIconNames(query, MAX_ICON_RESULTS) : []),
    [mode, query],
  )
  const filteredCandidates = useMemo(() => {
    if (!showFileIcons) {
      return []
    }
    if (!queryLower) {
      return discoveredCandidates
    }
    return discoveredCandidates.filter(
      (cand) =>
        cand.file_name.toLowerCase().includes(queryLower) ||
        cand.relative_path.toLowerCase().includes(queryLower),
    )
  }, [showFileIcons, discoveredCandidates, queryLower])
  const presentFormats = useMemo(
    () => (showFileIcons ? presentFileIconFormats(discoveredCandidates) : []),
    [showFileIcons, discoveredCandidates],
  )
  const effectiveFormatFilter: FileIconFormat | "all" =
    formatFilter !== "all" && presentFormats.includes(formatFilter) ? formatFilter : "all"
  const groupedCandidates = useMemo(
    () => (showFileIcons ? groupDiscoveredIcons(filteredCandidates, effectiveFormatFilter) : []),
    [showFileIcons, filteredCandidates, effectiveFormatFilter],
  )

  const normalizedSelected =
    mode === "changelog" ? (selected?.trim().toLowerCase() ?? null) : (selected ?? null)
  const selectedFilePath = showFileIcons ? fileIconRelativePath(selected) : null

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
  }, [anchorRef, mode, trimmedQuery, filteredCandidates.length, isLoadingCandidates, selected])

  // The panel is hidden until it is placed, and a hidden field can't take focus.
  const isPlaced = position !== null
  useEffect(() => {
    if (isPlaced) {
      searchRef.current?.focus()
    }
  }, [isPlaced])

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

  const handleBrowseFile = async () => {
    if (!fileIconContext) {
      return
    }
    const defaultPath = joinDefaultBrowsePath(
      fileIconContext.projectPath,
      fileIconContext.subprojectFolder,
    )
    try {
      const picked = await pickIconFile(
        strings.projectIdentity.browseFileTitle,
        strings.projectIdentity.iconFileFilterName,
        defaultPath || undefined,
      )
      if (!picked) {
        return
      }
      const result = await importIcon.mutateAsync({
        projectUid: fileIconContext.projectUid,
        subprojectId: fileIconContext.subprojectId ?? null,
        sourcePath: picked,
      })
      if (result.imported) {
        onImportedExternalIcon?.()
      }
      onPick(result.icon)
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.projectIdentity.importIconFailedTitle,
        message: formatApiError(error),
      })
    }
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
  const hasAnyLucideResults =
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
            ref={searchRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={strings.projectIdentity.searchIcons}
            aria-label={strings.projectIdentity.searchIcons}
            className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
          />
        </label>

        {selectedFilePath ? (
          <div
            className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[11px] ${
              resolvedSelectedFile && !resolvedSelectedFile.exists
                ? "border-warning-border bg-warning-soft text-warning"
                : "border-line bg-input/60 text-fg-secondary"
            }`}
          >
            {resolvedSelectedFile && !resolvedSelectedFile.exists ? (
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            ) : resolvedSelectedFile?.data_url ? (
              <img
                src={resolvedSelectedFile.data_url}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="mt-0.5 size-4 shrink-0 object-contain"
              />
            ) : null}
            <span className="min-w-0 flex-1 break-all">
              {resolvedSelectedFile && !resolvedSelectedFile.exists
                ? `${strings.projectIdentity.missingFileIcon} (${selectedFilePath})`
                : `${strings.projectIdentity.currentFileIconLabel}: ${selectedFilePath}`}
            </span>
          </div>
        ) : null}

        <div className="koma-scroll flex max-h-80 flex-col gap-2 overflow-y-auto">
          {showFileIcons ? (
            <div className="flex flex-col gap-1.5 border-b border-line pb-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
                  {strings.projectIdentity.foundInFolderHeading}
                </span>
                <button
                  type="button"
                  disabled={importIcon.isPending}
                  data-tooltip={strings.projectIdentity.browseFileTooltip}
                  onClick={() => void handleBrowseFile()}
                  className="inline-flex h-6 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
                >
                  <FolderOpen className="size-3" aria-hidden="true" />
                  <span>{strings.projectIdentity.browseFile}</span>
                </button>
              </div>
              {presentFormats.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1 px-1">
                  <button
                    type="button"
                    aria-pressed={effectiveFormatFilter === "all"}
                    onClick={() => setFormatFilter("all")}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium transition-colors ${
                      effectiveFormatFilter === "all"
                        ? "border-accent-border bg-accent-soft text-accent"
                        : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                    }`}
                  >
                    {strings.projectIdentity.allFormatsFilter}
                  </button>
                  {presentFormats.map((fmt) => {
                    const active = effectiveFormatFilter === fmt
                    return (
                      <button
                        key={fmt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFormatFilter(fmt)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium uppercase transition-colors ${
                          active
                            ? "border-accent-border bg-accent-soft text-accent"
                            : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                        }`}
                      >
                        {fmt}
                      </button>
                    )
                  })}
                </div>
              ) : null}
              {isLoadingCandidates ? (
                <p className="px-1 text-[11px] text-fg-muted">
                  {strings.projectIdentity.scanningFolder}
                </p>
              ) : discoveredCandidates.length === 0 ? (
                <p className="px-1 text-[11px] text-fg-muted">
                  {strings.projectIdentity.noFolderIcons}
                </p>
              ) : groupedCandidates.length === 0 ? (
                <p className="px-1 text-[11px] text-fg-muted">
                  {strings.projectIdentity.noMatchingFolderIcons}
                </p>
              ) : (
                <div className="koma-scroll flex max-h-44 flex-col gap-2 overflow-y-auto pr-0.5">
                  {groupedCandidates.map(({ format, items }) => (
                    <div key={format} className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5 px-1">
                        <span
                          className={`rounded border px-1 font-mono text-[10px] leading-[15px] font-semibold uppercase ${
                            format === "svg"
                              ? "border-accent-border bg-accent-soft text-accent"
                              : "border-line bg-input text-fg-secondary"
                          }`}
                        >
                          {format}
                        </span>
                        <span className="tabular-nums text-[10px] text-fg-muted">
                          {items.length}
                        </span>
                      </div>
                      {items.map((cand) => {
                        const isSelected = normalizedSelected === cand.icon
                        const parentDir = fileIconParentDir(cand.relative_path)
                        const dimensions = formatIconDimensions(
                          cand,
                          strings.projectIdentity.vectorDimensionLabel,
                        )
                        return (
                          <button
                            key={cand.icon}
                            type="button"
                            aria-label={`${cand.file_name} (${format.toUpperCase()})`}
                            aria-pressed={isSelected}
                            onMouseEnter={() => setHoveredPath(cand.relative_path)}
                            onMouseLeave={() => setHoveredPath(null)}
                            onFocus={() => setHoveredPath(cand.relative_path)}
                            onBlur={() => setHoveredPath(null)}
                            onClick={() => onPick(cand.icon)}
                            className={`flex h-8 w-full min-w-0 shrink-0 items-center justify-between gap-2 rounded-lg border px-1.5 text-left transition-colors ${
                              isSelected
                                ? "border-accent bg-active"
                                : "border-transparent hover:bg-input"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <img
                                src={cand.data_url}
                                alt=""
                                aria-hidden="true"
                                draggable={false}
                                className="size-5 shrink-0 object-contain"
                              />
                              <span className="flex min-w-0 flex-col leading-tight">
                                <span className="truncate text-xs font-medium text-fg">
                                  {cand.file_name}
                                </span>
                                {parentDir ? (
                                  <span className="truncate font-mono text-[10px] text-fg-muted">
                                    {parentDir}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            {dimensions ? (
                              <span className="tabular-nums shrink-0 font-mono text-[10px] text-fg-muted">
                                {dimensions}
                              </span>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )}
              {discoveredCandidates.length > 0 ? (
                <div className="flex min-h-[18px] items-center border-t border-line px-1 pt-1 text-[10px]">
                  {hoveredPath ? (
                    <span className="truncate font-mono text-fg-secondary">{hoveredPath}</span>
                  ) : (
                    <span className="truncate text-fg-muted">
                      {strings.projectIdentity.hoverIconPathPrompt}
                    </span>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {!hasAnyLucideResults ? (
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
            <div className="flex flex-col gap-1">
              {showFileIcons ? (
                <span className="px-1 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
                  {strings.projectIdentity.lucideIconsHeading}
                </span>
              ) : null}
              <div className="grid grid-cols-8 gap-1">
                {(mode === "project" ? projectResults : changelogResults).map(renderIconButton)}
              </div>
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

import { ITEM_ICON_NAMES } from "@fuzen/ui/core"
import { icons, type LucideIcon } from "lucide-react"
import type { DiscoveredIconCandidate } from "./bindings/DiscoveredIconCandidate"

/** Every Lucide icon by its PascalCase name, for the project icon picker and stored icons. */
export const LUCIDE_ICONS: Readonly<Record<string, LucideIcon>> = icons

/** Prefix marking a project or subproject icon as a project-relative file path. */
export const FILE_ICON_PREFIX = "file:"

/** Supported custom project/subproject file icon formats in display order. */
export type FileIconFormat = "svg" | "ico" | "exe" | "png"

export const FILE_ICON_FORMAT_ORDER: ReadonlyArray<FileIconFormat> = ["svg", "ico", "exe", "png"]

/** Extracts the normalized supported icon format from a filename or path. */
export function fileIconFormat(pathOrName: string): FileIconFormat | null {
  const clean = pathOrName.trim().toLowerCase()
  const dot = clean.lastIndexOf(".")
  if (dot < 0) {
    return null
  }
  const ext = clean.slice(dot + 1)
  return ext === "svg" || ext === "ico" || ext === "exe" || ext === "png" ? ext : null
}

/** Returns the parent directory portion of a slash-normalized relative path, or `""` at root. */
export function fileIconParentDir(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "")
  const slash = normalized.lastIndexOf("/")
  return slash > 0 ? normalized.slice(0, slash) : ""
}

/** Formats a discovered icon's size readout (`Vector` for SVG, `W×H` for raster). */
export function formatIconDimensions(
  candidate: Pick<DiscoveredIconCandidate, "file_name" | "relative_path" | "width" | "height">,
  vectorLabel: string,
): string | null {
  if (fileIconFormat(candidate.file_name || candidate.relative_path) === "svg") {
    return vectorLabel
  }
  const { width, height } = candidate
  if (typeof width === "number" && width > 0 && typeof height === "number" && height > 0) {
    return `${width}×${height}`
  }
  return null
}

/** Lists unique icon formats present in `candidates`, sorted SVG-first. */
export function presentFileIconFormats(
  candidates: ReadonlyArray<DiscoveredIconCandidate>,
): FileIconFormat[] {
  const seen = new Set<FileIconFormat>()
  for (const cand of candidates) {
    const fmt = fileIconFormat(cand.file_name || cand.relative_path)
    if (fmt) {
      seen.add(fmt)
    }
  }
  return FILE_ICON_FORMAT_ORDER.filter((fmt) => seen.has(fmt))
}

/** Groups discovered icons by format (SVG first) and sorts raster icons largest-first. */
export function groupDiscoveredIcons(
  candidates: ReadonlyArray<DiscoveredIconCandidate>,
  activeFormat: FileIconFormat | "all",
): Array<{ format: FileIconFormat; items: DiscoveredIconCandidate[] }> {
  const buckets = new Map<FileIconFormat, DiscoveredIconCandidate[]>()
  for (const cand of candidates) {
    const fmt = fileIconFormat(cand.file_name || cand.relative_path)
    if (!fmt || (activeFormat !== "all" && fmt !== activeFormat)) {
      continue
    }
    const list = buckets.get(fmt)
    if (list) {
      list.push(cand)
    } else {
      buckets.set(fmt, [cand])
    }
  }
  const area = (cand: DiscoveredIconCandidate) => (cand.width ?? 0) * (cand.height ?? 0)
  const maxDim = (cand: DiscoveredIconCandidate) => Math.max(cand.width ?? 0, cand.height ?? 0)
  return FILE_ICON_FORMAT_ORDER.flatMap((format) => {
    const items = buckets.get(format)
    if (!items || items.length === 0) {
      return []
    }
    const sorted = items
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          area(b.item) - area(a.item) || maxDim(b.item) - maxDim(a.item) || a.index - b.index,
      )
      .map((entry) => entry.item)
    return [{ format, items: sorted }]
  })
}

/** Returns true when `icon` points to a project-relative file icon (`file:<relpath>`). */
export function isFileIcon(icon: string | null | undefined): icon is string {
  return typeof icon === "string" && icon.startsWith(FILE_ICON_PREFIX)
}

/** Strips the `file:` prefix from a file icon reference, returning `null` for Lucide icons. */
export function fileIconRelativePath(icon: string | null | undefined): string | null {
  if (!isFileIcon(icon)) {
    return null
  }
  const rel = icon.slice(FILE_ICON_PREFIX.length)
  return rel.length > 0 ? rel : null
}

/** Joins a project root path and optional relative subproject folder while keeping separator style. */
export function joinDefaultBrowsePath(
  projectPath: string,
  subprojectFolder?: string | null,
): string {
  const base = projectPath.trim().replace(/[\\/]+$/, "")
  const rel = subprojectFolder?.trim().replace(/^[\\/]+|[\\/]+$/g, "") ?? ""
  if (!base || !rel) {
    return base
  }
  const sep = base.includes("\\") ? "\\" : "/"
  return `${base}${sep}${rel.replace(/[\\/]+/g, sep)}`
}

const ICON_NAMES = Object.keys(icons)

/** Converts a PascalCase Lucide icon name (e.g. `AppWindow`, `Link2Off`) to kebab-case (`app-window`, `link-2-off`). */
export function pascalToKebabIconName(pascal: string): string {
  return pascal
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-zA-Z])([0-9])/g, "$1-$2")
    .toLowerCase()
}

/** Map of lowercase kebab-case slugs to Lucide React components. */
export const LUCIDE_ICONS_BY_KEBAB: ReadonlyMap<string, LucideIcon> = new Map(
  Object.entries(LUCIDE_ICONS).map(([pascal, icon]) => [pascalToKebabIconName(pascal), icon]),
)

/** Set of the 59 curated `@fuzen/ui` changelog icon slugs pinned at the top of the changelog picker. */
export const CURATED_CHANGELOG_ICON_SET: ReadonlySet<string> = new Set(ITEM_ICON_NAMES)

const REMAINING_CHANGELOG_ICON_NAMES = [...LUCIDE_ICONS_BY_KEBAB.keys()]
  .filter((slug) => !CURATED_CHANGELOG_ICON_SET.has(slug))
  .sort()

/** Deduplicated changelog icon catalog: curated `@fuzen/ui` suggestions first, then all remaining Lucide icons. */
export const CHANGELOG_ICON_NAMES: ReadonlyArray<string> = [
  ...ITEM_ICON_NAMES,
  ...REMAINING_CHANGELOG_ICON_NAMES,
]

/** Looks up a Lucide React icon component by its lowercase kebab-case slug. */
export function getChangelogLucideIcon(slug: string | null | undefined): LucideIcon | null {
  if (!slug) {
    return null
  }
  const normalized = slug.trim().toLowerCase()
  return LUCIDE_ICONS_BY_KEBAB.get(normalized) ?? null
}

/**
 * Icon names matching `query` (case-insensitive, ignoring spaces and dashes), names that start
 * with it first, at most `limit` of them.
 */
export function searchIconNames(query: string, limit: number): string[] {
  const needle = query.toLowerCase().replace(/[\s-]+/g, "")
  if (!needle) {
    return ICON_NAMES.slice(0, limit)
  }
  const starts: string[] = []
  const contains: string[] = []
  for (const name of ICON_NAMES) {
    const hay = name.toLowerCase()
    if (hay.startsWith(needle)) {
      starts.push(name)
    } else if (hay.includes(needle)) {
      contains.push(name)
    }
  }
  return [...starts, ...contains].slice(0, limit)
}

/**
 * Searches kebab-case changelog icon names, keeping curated `@fuzen/ui` suggestions first when
 * the query is empty and matching prefix hits before substring hits otherwise.
 */
export function searchChangelogIconNames(query: string, limit: number): string[] {
  const needle = query.toLowerCase().replace(/[\s-]+/g, "")
  if (!needle) {
    return CHANGELOG_ICON_NAMES.slice(0, limit)
  }
  const starts: string[] = []
  const contains: string[] = []
  for (const slug of CHANGELOG_ICON_NAMES) {
    const hay = slug.replace(/-/g, "")
    if (hay.startsWith(needle)) {
      starts.push(slug)
    } else if (hay.includes(needle)) {
      contains.push(slug)
    }
  }
  return [...starts, ...contains].slice(0, limit)
}

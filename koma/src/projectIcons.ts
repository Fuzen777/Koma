import { ITEM_ICON_NAMES } from "@fuzen/ui/core"
import { icons, type LucideIcon } from "lucide-react"

/** Every Lucide icon by its PascalCase name, for the project icon picker and stored icons. */
export const LUCIDE_ICONS: Readonly<Record<string, LucideIcon>> = icons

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

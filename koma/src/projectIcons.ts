import { icons, type LucideIcon } from "lucide-react"

/** Every Lucide icon by its PascalCase name, for the project icon picker and stored icons. */
export const LUCIDE_ICONS: Readonly<Record<string, LucideIcon>> = icons

const ICON_NAMES = Object.keys(icons)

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

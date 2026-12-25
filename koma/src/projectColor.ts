import type { CSSProperties } from "react"
import type { ColorPreset } from "@fuzen/ui/core"
import type { ProjectConfig } from "./bindings/ProjectConfig"

/** Named hues of the shared palette, in picker order. Each maps to a `--color-hue-*` token. */
export const PROJECT_COLORS = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "teal",
  "cyan",
  "blue",
  "indigo",
  "violet",
  "pink",
] as const

export type ProjectColorName = (typeof PROJECT_COLORS)[number]

/** Exact light-theme hex values matching `--color-hue-*` in `index.css`. */
export const PROJECT_COLOR_HEX_LIGHT: Record<ProjectColorName, string> = {
  red: "#c2262b",
  orange: "#c2540a",
  amber: "#a86200",
  yellow: "#8a6d00",
  lime: "#4d7c0f",
  green: "#15803d",
  teal: "#0f766e",
  cyan: "#0e7490",
  blue: "#1d5fd6",
  indigo: "#4338ca",
  violet: "#6d28d9",
  pink: "#be185d",
}

/** Exact dark-theme hex values matching `--color-hue-*` in `index.css`. */
export const PROJECT_COLOR_HEX_DARK: Record<ProjectColorName, string> = {
  red: "#ff6b6e",
  orange: "#fb923c",
  amber: "#fbbf24",
  yellow: "#facc15",
  lime: "#a3e635",
  green: "#4ade80",
  teal: "#2dd4bf",
  cyan: "#22d3ee",
  blue: "#60a5fa",
  indigo: "#818cf8",
  violet: "#a78bfa",
  pink: "#f472b6",
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export function isCustomProjectColor(color: string | null | undefined): boolean {
  return Boolean(color && HEX_COLOR.test(color))
}

export function isNamedProjectColor(color: string | null | undefined): color is ProjectColorName {
  return Boolean(color && (PROJECT_COLORS as ReadonlyArray<string>).includes(color))
}

/** Returns `@fuzen/ui` preset swatches mapped to the active light or dark palette hex values. */
export function projectColorPresets(
  dark: boolean,
  labels: Record<ProjectColorName, string>,
): ColorPreset[] {
  const palette = dark ? PROJECT_COLOR_HEX_DARK : PROJECT_COLOR_HEX_LIGHT
  return PROJECT_COLORS.map((name) => ({
    hex: palette[name],
    label: labels[name],
  }))
}

/** Converts a stored palette key or `#rrggbb` hex into a concrete hex string for the shared picker. */
export function projectColorToHex(color: string | null | undefined, dark: boolean): string {
  const palette = dark ? PROJECT_COLOR_HEX_DARK : PROJECT_COLOR_HEX_LIGHT
  if (isNamedProjectColor(color)) {
    return palette[color]
  }
  if (color && HEX_COLOR.test(color)) {
    return color.toLowerCase()
  }
  return palette.blue
}

/** Maps a committed picker hex back to a named palette key when it matches either light or dark presets. */
export function normalizeProjectColorOnCommit(hex: string, dark: boolean): string {
  const normalized = hex.trim().toLowerCase()
  const active = dark ? PROJECT_COLOR_HEX_DARK : PROJECT_COLOR_HEX_LIGHT
  const fallback = dark ? PROJECT_COLOR_HEX_LIGHT : PROJECT_COLOR_HEX_DARK
  for (const name of PROJECT_COLORS) {
    if (active[name].toLowerCase() === normalized || fallback[name].toLowerCase() === normalized) {
      return name
    }
  }
  return normalized
}

/**
 * CSS color for a project's stored color: a palette token, the user's own hex as given, or null
 * for no color (neutral chrome).
 */
export function resolveProjectColor(color: string | null | undefined): string | null {
  if (!color) {
    return null
  }
  if (isNamedProjectColor(color)) {
    return `var(--color-hue-${color})`
  }
  return HEX_COLOR.test(color) ? color : null
}

export function getProjectColor(config: Pick<ProjectConfig, "color"> | undefined): string | null {
  return resolveProjectColor(config?.color)
}

/** Exposes a resolved project color as `--project-color` for elevated project-surface CSS classes. */
export function projectColorStyle(cssColor: string | null): CSSProperties | undefined {
  return cssColor ? ({ "--project-color": cssColor } as CSSProperties) : undefined
}

/** Splits a task ID into its project prefix (with the dash) and number, for prefix tinting. */
export function splitTaskId(id: string): { prefix: string; rest: string } {
  const dash = id.lastIndexOf("-")
  return dash > 0 ? { prefix: id.slice(0, dash + 1), rest: id.slice(dash + 1) } : { prefix: "", rest: id }
}

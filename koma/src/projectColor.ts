import type { CSSProperties } from "react"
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

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export function isCustomProjectColor(color: string | null | undefined): boolean {
  return Boolean(color && HEX_COLOR.test(color))
}

/**
 * CSS color for a project's stored color: a palette token, the user's own hex as given, or null
 * for no color (neutral chrome).
 */
export function resolveProjectColor(color: string | null | undefined): string | null {
  if (!color) {
    return null
  }
  if ((PROJECT_COLORS as ReadonlyArray<string>).includes(color)) {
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

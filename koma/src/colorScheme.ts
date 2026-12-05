import type { ThemeMode } from "./bindings/ThemeMode"

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

export type EffectiveTheme = "dark" | "light"

let themeMode: ThemeMode = "auto"
let systemQuery: MediaQueryList | null = null

function systemTheme(): EffectiveTheme {
  return systemQuery?.matches ? "dark" : "light"
}

/** The theme on screen: the override, or the Windows app theme under Auto. */
export function effectiveTheme(mode: ThemeMode = themeMode): EffectiveTheme {
  return mode === "auto" ? systemTheme() : mode
}

function applyColorScheme() {
  document.documentElement.style.colorScheme = effectiveTheme()
}

/**
 * Pins the root `color-scheme` to the chosen theme, following the Windows app theme under Auto.
 * WebView2 otherwise keeps drawing native dropdown popups in the scheme they first opened with,
 * which left dark popups with light-theme text after switching themes.
 */
export function followSystemColorScheme(): void {
  systemQuery = window.matchMedia(DARK_SCHEME_QUERY)
  applyColorScheme()
  systemQuery.addEventListener("change", () => {
    if (themeMode === "auto") {
      applyColorScheme()
    }
  })
}

/** Applies a theme override at once (startup, or a change made elsewhere). */
export function setThemeMode(mode: ThemeMode): void {
  themeMode = mode
  applyColorScheme()
}

/** Applies a theme the user just picked, crossfading the window unless motion is reduced. */
export function switchThemeMode(mode: ThemeMode): void {
  const reducedMotion = window.matchMedia(REDUCED_MOTION_QUERY).matches
  if (reducedMotion || effectiveTheme(mode) === effectiveTheme() || !document.startViewTransition) {
    setThemeMode(mode)
    return
  }
  document.startViewTransition(() => setThemeMode(mode))
}

/** Left click alternates Dark and Light, starting from what is on screen. */
export function nextAlternateTheme(mode: ThemeMode): ThemeMode {
  return effectiveTheme(mode) === "dark" ? "light" : "dark"
}

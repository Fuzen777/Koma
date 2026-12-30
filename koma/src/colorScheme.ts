import { useSyncExternalStore } from "react"
import type { ThemeMode } from "./bindings/ThemeMode"

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)"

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

const listeners = new Set<() => void>()

function applyColorScheme() {
  document.documentElement.style.colorScheme = effectiveTheme()
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The theme on screen, following overrides and Windows. */
export function useEffectiveTheme(): EffectiveTheme {
  return useSyncExternalStore(subscribe, effectiveTheme)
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

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)"

/**
 * Pins the root `color-scheme` to the current Windows app theme and updates it on change.
 * WebView2 otherwise keeps drawing native dropdown popups in the scheme they first opened with,
 * which left dark popups with light-theme text after switching themes.
 */
export function followSystemColorScheme(): void {
  const query = window.matchMedia(DARK_SCHEME_QUERY)
  const apply = () => {
    document.documentElement.style.colorScheme = query.matches ? "dark" : "light"
  }
  apply()
  query.addEventListener("change", apply)
}

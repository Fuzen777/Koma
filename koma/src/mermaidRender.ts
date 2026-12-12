import DOMPurify from "dompurify"

let mermaidPromise: Promise<typeof import("mermaid")> | null = null
let configuredTheme: "dark" | "default" | null = null
let diagramSequence = 0

async function getMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
  }
  return mermaidPromise
}

export type MermaidRenderResult =
  | { ok: true; svg: string }
  | { ok: false; error: string }

export function isDocumentDarkTheme(): boolean {
  if (typeof document === "undefined") {
    return false
  }
  const datasetTheme = document.documentElement.dataset.theme
  if (datasetTheme === "dark") {
    return true
  }
  if (datasetTheme === "light") {
    return false
  }
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  )
}

/**
 * Dynamically imports Mermaid on first diagram render and returns sanitized SVG (KOMA-040).
 * Never loads the Mermaid chunk when a page contains no diagrams.
 */
export async function renderMermaidSvg(
  source: string,
  dark: boolean,
): Promise<MermaidRenderResult> {
  const trimmed = source.trim()
  if (!trimmed) {
    return { ok: false, error: "Empty diagram" }
  }
  try {
    const mod = await getMermaid()
    const mermaid = mod.default
    const theme = dark ? "dark" : "default"
    if (configuredTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme,
      })
      configuredTheme = theme
    }
    diagramSequence += 1
    const id = `koma-mermaid-${diagramSequence}`
    const { svg } = await mermaid.render(id, trimmed)
    const safeSvg =
      typeof window !== "undefined" && typeof DOMPurify.sanitize === "function"
        ? DOMPurify.sanitize(svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
          })
        : svg
    return { ok: true, svg: safeSvg }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

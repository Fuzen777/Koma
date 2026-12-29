import {
  compareVersions,
  releasesBetween,
  type ChangelogRelease,
} from "@fuzen/ui/core"

export const KOMA_REPO_URL = "https://github.com/Fuzen777/Koma"

/** Monochrome shogi-crest icon on the shared dark rounded tile (matching `public/favicon.svg`). */
export const KOMA_APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" aria-hidden="true">
  <rect x="64" y="64" width="896" height="896" rx="200" fill="#111111"/>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="none" stroke="#404040" stroke-width="12"/>
  <polygon points="512,218 706,322 762,776 262,776 318,322" fill="none" stroke="#51a2ff" stroke-width="68" stroke-linejoin="round"/>
  <polyline points="398,578 512,472 626,578" fill="none" stroke="#51a2ff" stroke-width="68" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

export { default as KOMA_DEV_ICON_SVG } from "../src-tauri/icons/dev/icon-dev.svg?raw"

export type WhatsNewStartupDecision =
  | { action: "none" }
  | { action: "seed-only" }
  | { action: "open-modal"; previousVersion: string; releases: ChangelogRelease[] }
  | { action: "show-toast"; previousVersion: string; releases: ChangelogRelease[] }

export interface WhatsNewStartupInput {
  currentVersion: string
  seenVersion: string
  lastRunVersion: string
  autoOpen: boolean
  releases: readonly ChangelogRelease[]
}

/**
 * Decides what to do at startup for What's New:
 * - Fresh install (no `seenVersion` and no `lastRunVersion`): silently seed without opening.
 * - Pre-tracking upgrade (`seenVersion` empty, `lastRunVersion` older): use `lastRunVersion`.
 * - No unseen changelog entries (same version, downgrade, or unlisted dev build): seed if needed.
 * - Unseen entries found: open modal if `autoOpen` is true, else show quiet fallback toast.
 */
export function evaluateWhatsNewStartup({
  currentVersion,
  seenVersion,
  lastRunVersion,
  autoOpen,
  releases,
}: WhatsNewStartupInput): WhatsNewStartupDecision {
  const current = currentVersion.trim()
  if (!current) {
    return { action: "none" }
  }

  const seen = seenVersion.trim()
  const lastRun = lastRunVersion.trim()
  if (!seen && !lastRun) {
    return { action: "seed-only" }
  }

  const effectivePrevious = seen || lastRun
  if (compareVersions(effectivePrevious, current) >= 0) {
    return seen === current ? { action: "none" } : { action: "seed-only" }
  }

  const unseen = releasesBetween(releases, effectivePrevious, current)
  if (unseen.length === 0) {
    return seen === current ? { action: "none" } : { action: "seed-only" }
  }

  return autoOpen
    ? { action: "open-modal", previousVersion: effectivePrevious, releases: unseen }
    : { action: "show-toast", previousVersion: effectivePrevious, releases: unseen }
}

/** Returns `true` when there are unseen changelog entries newer than the last seen/run version. */
export function hasUnseenWhatsNew({
  currentVersion,
  seenVersion,
  lastRunVersion,
  releases,
}: Omit<WhatsNewStartupInput, "autoOpen">): boolean {
  const effectivePrevious = seenVersion.trim() || lastRunVersion.trim()
  if (!effectivePrevious || !currentVersion.trim()) {
    return false
  }
  return releasesBetween(releases, effectivePrevious, currentVersion).length > 0
}

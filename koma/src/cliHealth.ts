import type { CliHealth } from "./bindings/CliHealth"

/** Koma's latest release, where a portable copy gets its files from. */
export const LATEST_RELEASE_URL = "https://github.com/Fuzen777/Koma/releases/latest"

/** True when the command line beside the app is known to have another version. */
export function hasCliMismatch(health: CliHealth | undefined): boolean {
  return Boolean(health?.cli_version && health.cli_version !== health.app_version)
}

const SESSIONS_NOTICE_KEY = "koma.outdated-sessions-notice"

/** Whether to mention outdated sessions: once per version of Koma. Marks it as done. */
export function takeOutdatedSessionsNotice(
  health: CliHealth,
  storage: Pick<Storage, "getItem" | "setItem">,
): boolean {
  if (health.outdated_sessions === 0) {
    return false
  }
  if (storage.getItem(SESSIONS_NOTICE_KEY) === health.app_version) {
    return false
  }
  storage.setItem(SESSIONS_NOTICE_KEY, health.app_version)
  return true
}

import { useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { githubSync } from "./api"
import type { ProjectSummary } from "./bindings/ProjectSummary"

/** Minutes between automatic pulls for projects in Auto mode. */
export const GITHUB_AUTO_SYNC_MINUTES = 5

/**
 * Pulls GitHub issues for projects in Auto mode on launch and every few minutes, never while
 * offline. Failures stay quiet here; Sync Now in settings shows them.
 */
export function useGithubAutoSync(projects: ReadonlyArray<ProjectSummary>): void {
  const queryClient = useQueryClient()
  const autoUids = projects
    .filter((p) => p.config.github?.auto)
    .map((p) => p.uid)
    .join(",")

  useEffect(() => {
    if (!autoUids) {
      return
    }
    const run = async () => {
      if (!navigator.onLine) {
        return
      }
      for (const uid of autoUids.split(",")) {
        try {
          await githubSync(uid)
        } catch {
          // Quiet in the background; the settings section reports errors on Sync Now.
        }
      }
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
    }
    void run()
    const timer = window.setInterval(() => void run(), GITHUB_AUTO_SYNC_MINUTES * 60_000)
    return () => window.clearInterval(timer)
  }, [autoUids, queryClient])
}

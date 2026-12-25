import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SyncResolutionSummary } from "./bindings/SyncResolutionSummary"
import { formatApiError } from "./api"
import { useResolveProjectSync } from "./queries"
import { strings } from "./strings"
import { useToast } from "./toast"
import {
  divergenceNotificationTarget,
  projectNotificationTarget,
} from "./notificationTargets"

/**
 * One-click Sync Latest: each divergent task keeps whichever side changed most recently.
 * Deletions and tasks missing on disk stay for review; the toast says how many are left.
 */
export function useSyncLatest(project: ProjectSummary) {
  const resolveProjectSync = useResolveProjectSync()
  const { pushToast } = useToast()

  const syncLatest = async (): Promise<SyncResolutionSummary | null> => {
    try {
      const summary = await resolveProjectSync.mutateAsync({
        projectUid: project.uid,
        direction: "latest",
      })
      const left = summary.remaining_divergences
      pushToast({
        tone: left > 0 ? "warning" : "success",
        title: strings.divergence.resolvedProjectToastTitle,
        message: `${project.name}: ${summary.pushed_count} ${strings.divergence.pushedCount}, ${summary.pulled_count} ${strings.divergence.pulledCount}.${
          left > 0 ? ` ${left} ${strings.divergence.leftForReview}` : ""
        }`,
        target:
          left > 0
            ? divergenceNotificationTarget(project.uid, project.name)
            : projectNotificationTarget(project.uid, project.name),
      })
      return summary
    } catch (error) {
      pushToast({ tone: "error", title: strings.divergence.syncFailedTitle, message: formatApiError(error) })
      return null
    }
  }

  return { syncLatest, isSyncing: resolveProjectSync.isPending }
}

import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, History } from "lucide-react"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ProjectSyncDirection } from "../bindings/ProjectSyncDirection"
import type { ProjectSyncStatus } from "../bindings/ProjectSyncStatus"
import { strings } from "../strings"
import { useSyncLatest } from "../useSyncLatest"

interface DivergenceBannerProps {
  project: ProjectSummary
  syncStatus?: ProjectSyncStatus
  onReview: () => void
  onRequestBulkSync: (direction: ProjectSyncDirection) => void
}

export function DivergenceBanner({
  project,
  syncStatus,
  onReview,
  onRequestBulkSync,
}: DivergenceBannerProps) {
  const { syncLatest, isSyncing } = useSyncLatest(project)
  const divergenceCount = syncStatus?.divergences.length ?? project.divergence_count
  const parseWarningCount = syncStatus?.parse_warnings.length ?? 0

  if (divergenceCount === 0 && parseWarningCount === 0) {
    return null
  }

  const branch = syncStatus?.current_branch ?? project.last_branch

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-warning-border bg-warning-soft px-3.5 py-2 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-fg">
        <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
        <span className="font-medium">
          <span className="tabular-nums">{divergenceCount}</span>{" "}
          {divergenceCount === 1
            ? strings.divergence.bannerSingleItem
            : strings.divergence.bannerPluralItems}
        </span>
        {branch ? (
          <span className="rounded border border-warning-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg-secondary">
            {branch}
          </span>
        ) : null}
        {parseWarningCount > 0 ? (
          <span className="tabular-nums rounded border border-danger-border bg-danger-soft px-1.5 py-0.5 text-[11px] text-danger">
            {parseWarningCount} {strings.divergence.parseWarningsLabel}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onReview}
          className="h-7 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
        >
          {strings.divergence.reviewButton}
        </button>
        {divergenceCount > 0 ? (
          <>
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void syncLatest()}
              title={strings.divergence.syncLatestHint}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
            >
              <History className="size-3" aria-hidden="true" />
              <span>{strings.divergence.syncLatest}</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestBulkSync("push_app_to_repo")}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <ArrowUpFromLine className="size-3" aria-hidden="true" />
              <span>{strings.divergence.pushAppToRepo}</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestBulkSync("pull_repo_to_app")}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <ArrowDownToLine className="size-3" aria-hidden="true" />
              <span>{strings.divergence.pullRepoToApp}</span>
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}

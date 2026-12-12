import { useEffect, useState } from "react"
import { motion } from "motion/react"
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  GitBranch,
  History,
  RefreshCw,
  X,
} from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ProjectSyncDirection } from "../bindings/ProjectSyncDirection"
import type { TaskSyncResolution } from "../bindings/TaskSyncResolution"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import {
  useProjectSyncStatus,
  useResolveProjectSync,
  useResolveTaskSync,
} from "../queries"
import { strings } from "../strings"
import { TaskId } from "../components/TaskReference"
import { formatSyncStateLabel, summarizeBulkSyncImpact } from "../syncUtils"
import { useToast } from "../toast"
import { useSyncLatest } from "../useSyncLatest"

interface DivergenceModalProps {
  project: ProjectSummary
  initialConfirmDirection?: ProjectSyncDirection | null
  onClose: () => void
}

export function DivergenceModal({
  project,
  initialConfirmDirection = null,
  onClose,
}: DivergenceModalProps) {
  const { data: syncStatus, isFetching, refetch } = useProjectSyncStatus(project.uid)
  const resolveTaskSync = useResolveTaskSync()
  const resolveProjectSync = useResolveProjectSync()
  const { syncLatest, isSyncing: isSyncingLatest } = useSyncLatest(project)
  const { pushToast } = useToast()

  const [confirmDirection, setConfirmDirection] = useState<ProjectSyncDirection | null>(
    initialConfirmDirection,
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const divergences = syncStatus?.divergences ?? []
  const parseWarnings = syncStatus?.parse_warnings ?? []

  const handleResolveTask = async (taskId: string, resolution: TaskSyncResolution) => {
    try {
      await resolveTaskSync.mutateAsync({
        projectUid: project.uid,
        taskId,
        resolution,
      })
      pushToast({
        tone: "success",
        title: strings.divergence.resolvedTaskToastTitle,
        message: `${taskId} (${
          resolution === "keep_app"
            ? strings.divergence.keepApp
            : strings.divergence.keepRepo
        })`,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.divergence.syncFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleConfirmBulkSync = async (direction: ProjectSyncDirection) => {
    try {
      const summary = await resolveProjectSync.mutateAsync({
        projectUid: project.uid,
        direction,
      })
      setConfirmDirection(null)
      pushToast({
        tone: "success",
        title: strings.divergence.resolvedProjectToastTitle,
        message: `${project.name}: ${summary.pushed_count} pushed, ${summary.pulled_count} pulled, ${summary.deleted_files_count} files removed.`,
      })
      if (summary.remaining_divergences === 0) {
        onClose()
      }
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.divergence.syncFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const confirmImpact = confirmDirection
    ? summarizeBulkSyncImpact(divergences, confirmDirection)
    : null

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label={strings.divergence.modalTitle}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-fg">
              {strings.divergence.modalTitle} — {project.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-fg-secondary">
              <span className="inline-flex items-center gap-1">
                <GitBranch className="size-3.5 text-fg-muted" aria-hidden="true" />
                <span>{strings.divergence.currentBranch}:</span>
                <span className="font-mono text-fg">
                  {syncStatus?.current_branch ?? strings.divergence.noGitBranch}
                </span>
              </span>
              <span>
                {strings.divergence.lastSyncedBranch}:{" "}
                <span className="font-mono text-fg">
                  {syncStatus?.last_synced_branch ?? strings.divergence.noGitBranch}
                </span>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-label={strings.actions.rescan}
              title={strings.actions.rescan}
              className="flex size-7 items-center justify-center rounded-md border border-line bg-input text-fg-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              <RefreshCw
                className={`size-3.5 ${isFetching ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              aria-label={strings.actions.dismiss}
              title={strings.actions.dismiss}
              onClick={onClose}
              className="flex size-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          {confirmDirection && confirmImpact ? (
            <div className="flex flex-col gap-3 rounded-xl border border-danger-border bg-danger-soft p-4 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-fg">
                    {confirmDirection === "push_app_to_repo"
                      ? strings.divergence.confirmPushTitle
                      : strings.divergence.confirmPullTitle}
                  </p>
                  <p className="mt-1 text-fg-secondary">
                    {confirmDirection === "push_app_to_repo"
                      ? `This will write ${confirmImpact.writeOrImportCount} task file(s) and remove ${confirmImpact.deleteOrRemoveCount} file(s) inside .tasks/ on disk (${confirmImpact.untouchedCount} untracked repo file(s) untouched).`
                      : `This will import or overwrite ${confirmImpact.writeOrImportCount} task(s) in SQLite from .tasks/ (${confirmImpact.untouchedCount} missing-on-disk task(s) preserved in SQLite).`}
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDirection(null)}
                  className="h-7 rounded px-2.5 text-xs font-medium text-fg-secondary hover:bg-input hover:text-fg"
                >
                  {strings.actions.cancel}
                </button>
                <button
                  type="button"
                  disabled={resolveProjectSync.isPending}
                  onClick={() => void handleConfirmBulkSync(confirmDirection)}
                  className="h-7 rounded bg-danger-fill px-3 text-xs font-medium text-on-danger transition-colors hover:bg-danger-fill-hover disabled:opacity-50"
                >
                  {confirmDirection === "push_app_to_repo"
                    ? strings.divergence.pushAppToRepo
                    : strings.divergence.pullRepoToApp}
                </button>
              </div>
            </div>
          ) : null}

          {parseWarnings.length > 0 ? (
            <section className="rounded-xl border border-danger-border bg-danger-soft p-3.5 text-xs">
              <h3 className="font-semibold text-danger">
                {strings.divergence.parseWarningsHeading}
              </h3>
              <ul className="mt-1.5 flex flex-col gap-1 font-mono text-[11px] text-fg-secondary">
                {parseWarnings.map((warn) => (
                  <li key={warn}>{warn}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {divergences.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-line bg-card p-8 text-center">
              <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
              <p className="text-sm font-semibold text-fg">{strings.divergence.allSyncedTitle}</p>
              <p className="text-xs text-fg-secondary">{strings.divergence.allSyncedBody}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {divergences.map((div) => (
                <div
                  key={div.task_id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <TaskId
                        id={div.task_id}
                        projectUid={project.uid}
                        className="font-mono text-xs font-semibold text-fg"
                      />
                      <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
                        {formatSyncStateLabel(div.sync_state)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 font-mono text-[11px] text-fg-muted">
                      <span>DB: {div.db_hash ? div.db_hash.slice(0, 10) : "—"}</span>
                      <span>Disk: {div.disk_hash ? div.disk_hash.slice(0, 10) : "—"}</span>
                      <span>
                        Base: {div.last_synced_hash ? div.last_synced_hash.slice(0, 10) : "—"}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={resolveTaskSync.isPending}
                      onClick={() => void handleResolveTask(div.task_id, "keep_app")}
                      className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:bg-input-hover hover:text-fg disabled:opacity-50"
                    >
                      {strings.divergence.keepApp}
                    </button>
                    <button
                      type="button"
                      disabled={resolveTaskSync.isPending}
                      onClick={() => void handleResolveTask(div.task_id, "keep_repo")}
                      className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
                    >
                      {strings.divergence.keepRepo}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {divergences.length > 0 ? (
              <>
                <button
                  type="button"
                  disabled={isSyncingLatest}
                  onClick={() =>
                    void syncLatest().then((summary) => {
                      if (summary?.remaining_divergences === 0) {
                        onClose()
                      }
                    })
                  }
                  title={strings.divergence.syncLatestHint}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
                >
                  <History className="size-3.5" aria-hidden="true" />
                  <span>{strings.divergence.syncLatest}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDirection("push_app_to_repo")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                >
                  <ArrowUpFromLine className="size-3.5" aria-hidden="true" />
                  <span>{strings.divergence.pushAppToRepo}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDirection("pull_repo_to_app")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                >
                  <ArrowDownToLine className="size-3.5" aria-hidden="true" />
                  <span>{strings.divergence.pullRepoToApp}</span>
                </button>
              </>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
          >
            {strings.actions.dismiss}
          </button>
        </footer>
      </motion.div>
    </motion.div>
  )
}

import { useEffect, useMemo, useState } from "react"
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Cloud,
  FolderOpen,
  History,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { formatApiError, pickDirectory } from "../api"
import type { BackupSnapshotEntry } from "../bindings/BackupSnapshotEntry"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import {
  useBackupStatus,
  useInspectLegacyTasksFolders,
  useInspectRestorePoints,
  useRemoveLegacyTasksFolders,
  useResolveBackupConflict,
  useRestoreBackup,
  useRunBackupNow,
  useUpdateBackupSettings,
} from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function RestoreBackupModal({
  configuredFolder,
  onClose,
}: {
  configuredFolder: string
  onClose: () => void
}) {
  const { pushToast } = useToast()
  const [customFolder, setCustomFolder] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string>("latest")
  const [confirming, setConfirming] = useState(false)

  const inspection = useInspectRestorePoints(customFolder, true)
  const restoreMutation = useRestoreBackup()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !restoreMutation.isPending) {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose, restoreMutation.isPending])

  const entries = useMemo<BackupSnapshotEntry[]>(() => {
    const out: BackupSnapshotEntry[] = []
    if (inspection.data?.latest_meta) {
      out.push(inspection.data.latest_meta)
    }
    if (inspection.data?.snapshots) {
      out.push(...inspection.data.snapshots)
    }
    return out
  }, [inspection.data])

  const effectiveSelectedId = useMemo(() => {
    if (entries.some((entry) => entry.id === selectedId)) {
      return selectedId
    }
    return entries[0]?.id ?? ""
  }, [entries, selectedId])

  const handleBrowseOther = async () => {
    const picked = await pickDirectory(strings.backup.restoreChooseDialogTitle)
    if (picked) {
      setCustomFolder(picked)
      setConfirming(false)
    }
  }

  const handleConfirmRestore = async () => {
    if (!effectiveSelectedId) {
      return
    }
    try {
      const report = await restoreMutation.mutateAsync({
        source_folder: customFolder ?? undefined,
        snapshot_id: effectiveSelectedId,
      })
      pushToast({
        tone: "success",
        title: strings.backup.restoreSuccessTitle,
        message: strings.backup.restoreSuccessBody(report.source_machine),
      })
      onClose()
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.backup.restoreFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const activeFolderLabel =
    customFolder ?? (configuredFolder || strings.backup.emptyFolderPlaceholder)

  return (
    <motion.div
      {...BACKDROP_MOTION}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !restoreMutation.isPending) {
          onClose()
        }
      }}
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-backup-modal-title"
        className="flex max-h-[80vh] w-full max-w-xl flex-col gap-4 rounded-xl border border-line bg-card p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="restore-backup-modal-title" className="text-sm font-semibold text-fg">
              {strings.backup.restoreModalTitle}
            </h2>
            <p className="text-xs text-fg-muted">{strings.backup.restoreModalSubtitle}</p>
          </div>
          <button
            type="button"
            disabled={restoreMutation.isPending}
            onClick={onClose}
            aria-label={strings.backup.restoreCancel}
            className="flex size-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.backup.restoreSourceFolderLabel}
            </span>
            <div className="flex items-center gap-1.5">
              {customFolder && configuredFolder ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomFolder(null)
                    setConfirming(false)
                  }}
                  className="h-7 rounded-md border border-line bg-input px-2.5 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  {strings.backup.restoreUseConfigured}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleBrowseOther()}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-input px-2.5 text-[11px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
              >
                <FolderOpen className="size-3.5" aria-hidden="true" />
                <span>{strings.backup.restoreBrowseOther}</span>
              </button>
            </div>
          </div>
          <code className="truncate rounded-lg border border-line bg-input px-3 py-1.5 font-mono text-xs text-fg">
            {activeFolderLabel}
          </code>
        </div>

        <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-xl border border-line bg-surface p-2">
          {entries.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-fg-muted">
              {strings.backup.restoreNoSnapshots}
            </p>
          ) : (
            entries.map((entry) => {
              const selected = entry.id === effectiveSelectedId
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(entry.id)
                    setConfirming(false)
                  }}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? "border-accent-border bg-accent-soft text-fg"
                      : "border-transparent bg-card text-fg hover:border-line"
                  }`}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium">
                        {strings.backup.restoreKindLabels[entry.kind]}
                      </span>
                      <span className="text-[11px] text-fg-secondary">
                        {strings.backup.restoreFromMachine(entry.source_machine)}
                      </span>
                    </div>
                    <span className="truncate text-[11px] text-fg-muted">
                      {formatShortDate(entry.created_at)}
                      {entry.reason ? ` · ${entry.reason}` : ""}
                    </span>
                  </div>
                  <span className="tabular-nums shrink-0 text-[11px] text-fg-muted">
                    {formatBytes(entry.size_bytes)}
                  </span>
                </button>
              )
            })
          )}
        </div>

        {confirming ? (
          <div className="flex flex-col gap-2.5 rounded-xl border border-warning-border bg-warning-soft p-3">
            <p className="text-xs text-fg">{strings.backup.restoreConfirmPrompt}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={restoreMutation.isPending}
                onClick={() => setConfirming(false)}
                className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
              >
                {strings.backup.restoreCancel}
              </button>
              <button
                type="button"
                disabled={restoreMutation.isPending || !effectiveSelectedId}
                onClick={() => void handleConfirmRestore()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-white transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
              >
                <ArchiveRestore className="size-3.5" aria-hidden="true" />
                <span>
                  {restoreMutation.isPending
                    ? strings.backup.restoreRunning
                    : strings.backup.restoreConfirmAction}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              {strings.backup.restoreCancel}
            </button>
            <button
              type="button"
              disabled={!effectiveSelectedId}
              onClick={() => setConfirming(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-white transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
            >
              <ArchiveRestore className="size-3.5" aria-hidden="true" />
              <span>{strings.backup.restoreButton}</span>
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}

export function BackupSettingsCard() {
  const { pushToast } = useToast()
  const { data: status } = useBackupStatus()
  const { data: legacyTasks } = useInspectLegacyTasksFolders()
  const removeLegacyTasks = useRemoveLegacyTasksFolders()
  const updateSettings = useUpdateBackupSettings()
  const runNow = useRunBackupNow()
  const resolveConflict = useResolveBackupConflict()
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [confirmLegacyDelete, setConfirmLegacyDelete] = useState(false)
  const [intervalDraft, setIntervalDraft] = useState<string>("10")
  const [syncedInterval, setSyncedInterval] = useState<number>(10)

  if (status && status.interval_minutes !== syncedInterval) {
    setSyncedInterval(status.interval_minutes)
    setIntervalDraft(String(status.interval_minutes))
  }

  if (!status) {
    return null
  }

  const handleSave = async (patch: Parameters<typeof updateSettings.mutateAsync>[0]) => {
    try {
      await updateSettings.mutateAsync(patch)
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.backup.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleChooseFolder = async () => {
    const picked = await pickDirectory(strings.backup.chooseFolderDialogTitle)
    if (picked) {
      await handleSave({ backup_dir: picked })
    }
  }

  const commitInterval = () => {
    const parsed = Number(intervalDraft)
    const clamped = Number.isFinite(parsed)
      ? Math.min(1440, Math.max(1, Math.round(parsed)))
      : status.interval_minutes
    setIntervalDraft(String(clamped))
    if (clamped !== status.interval_minutes) {
      void handleSave({ backup_interval_minutes: clamped })
    }
  }

  const handleRunNow = async () => {
    try {
      const report = await runNow.mutateAsync()
      pushToast({
        tone: "success",
        title: strings.backup.backupSuccessTitle,
        message: strings.backup.backupSuccessBody(report.status.backup_dir),
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.backup.backupFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleResolveConflict = async (choice: "load_backup" | "keep_local") => {
    try {
      await resolveConflict.mutateAsync(choice)
      pushToast({
        tone: "success",
        title:
          choice === "load_backup"
            ? strings.backup.conflictResolvedLoadTitle
            : strings.backup.conflictResolvedKeepTitle,
        message: strings.backup.conflictResolvedBody,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.backup.conflictFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleRemoveLegacyTasks = async () => {
    try {
      const result = await removeLegacyTasks.mutateAsync()
      setConfirmLegacyDelete(false)
      pushToast({
        tone: "success",
        title: strings.legacyCleanup.removedTitle,
        message: strings.legacyCleanup.removedBody(result.removed_count),
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.legacyCleanup.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const conflict = status.pending_conflict

  return (
    <>
      <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold text-fg">{strings.backup.heading}</h2>
          <p className="text-xs text-fg-muted">{strings.backup.subtitle}</p>
        </div>

        {conflict ? (
          <div className="flex flex-col gap-2.5 rounded-xl border border-warning-border bg-warning-soft p-3.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-fg">
              <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
              <span>{strings.backup.conflictHeading}</span>
            </div>
            <p className="text-fg-secondary">
              {strings.backup.conflictBody(
                conflict.backup_source_machine,
                conflict.local_machine,
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={resolveConflict.isPending}
                onClick={() => void handleResolveConflict("load_backup")}
                className="h-7 rounded-md bg-accent-fill px-2.5 text-xs font-medium text-white transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
              >
                {strings.backup.conflictLoadRemote(conflict.backup_source_machine)}
              </button>
              <button
                type="button"
                disabled={resolveConflict.isPending}
                onClick={() => void handleResolveConflict("keep_local")}
                className="h-7 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
              >
                {strings.backup.conflictKeepLocal}
              </button>
            </div>
          </div>
        ) : null}

        {status.auto_loaded_on_open && status.auto_loaded_from_machine ? (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-secondary">
            <Cloud className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>{strings.backup.autoLoadedNotice(status.auto_loaded_from_machine)}</span>
          </div>
        ) : null}

        {/* Backup Folder */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.backup.folderLabel}
            </span>
            {!status.backup_dir ? (
              <span className="text-[11px] text-fg-muted">{strings.backup.disabledBadge}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-input px-3 py-1.5 font-mono text-xs text-fg">
              {status.backup_dir || strings.backup.emptyFolderPlaceholder}
            </code>
            <button
              type="button"
              disabled={updateSettings.isPending}
              onClick={() => void handleChooseFolder()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              <span>{strings.backup.chooseFolder}</span>
            </button>
            {status.backup_dir ? (
              <button
                type="button"
                disabled={updateSettings.isPending}
                onClick={() => void handleSave({ backup_dir: "" })}
                title={strings.backup.clearFolder}
                aria-label={strings.backup.clearFolder}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-input text-fg-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {status.cloud_sync_provider ? (
            <p className="text-[11px] text-fg-muted">
              {strings.backup.cloudDetectedHint(status.cloud_sync_provider)}
            </p>
          ) : status.cloud_sync_warning ? (
            <p className="text-[11px] text-warning">{strings.backup.cloudMissingWarning}</p>
          ) : null}
        </div>

        {/* Interval + Toggles */}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.backup.intervalLabel}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={1440}
                value={intervalDraft}
                onChange={(event) => setIntervalDraft(event.target.value)}
                onBlur={commitInterval}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    commitInterval()
                  }
                }}
                className="tabular-nums h-8 w-24 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
              <span className="text-xs text-fg-muted">{strings.backup.minutesUnit}</span>
            </div>
            <span className="text-[11px] text-fg-muted">{strings.backup.intervalHint}</span>
          </label>

          <div className="flex flex-col justify-center gap-2.5">
            <div className="flex flex-col gap-0.5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={status.backup_on_close}
                  onChange={(event) =>
                    void handleSave({ backup_on_close: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.backup.backupOnCloseLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.backup.backupOnCloseHint}</p>
            </div>

            <div className="flex flex-col gap-0.5">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={status.load_backup_on_open}
                  onChange={(event) =>
                    void handleSave({ load_backup_on_open: event.target.checked })
                  }
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.backup.loadOnOpenLabel}</span>
              </label>
              <p className="text-[11px] text-fg-muted">{strings.backup.loadOnOpenHint}</p>
            </div>
          </div>
        </div>

        {/* Status + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-fg">
                {strings.backup.lastBackupLabel}
              </span>
              {status.backup_dir ? (
                status.is_dirty ? (
                  <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                    {strings.backup.changesPendingBadge}
                  </span>
                ) : status.last_result === "success" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    <span>{strings.backup.upToDateBadge}</span>
                  </span>
                ) : null
              ) : null}
              {status.snapshot_count > 0 ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted">
                  <History className="size-3" aria-hidden="true" />
                  <span>{strings.backup.snapshotsKept(status.snapshot_count)}</span>
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-fg-muted">
              {status.last_at ? (
                <>
                  {formatShortDate(status.last_at)}
                  {status.last_result === "failed" && status.last_error ? (
                    <span className="text-danger">
                      {` — ${strings.backup.failedPrefix}: ${status.last_error}`}
                    </span>
                  ) : null}
                </>
              ) : (
                strings.backup.noBackupYet
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!status.backup_dir || Boolean(conflict) || runNow.isPending}
              onClick={() => void handleRunNow()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`size-3.5 ${runNow.isPending ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>
                {runNow.isPending ? strings.backup.backUpNowRunning : strings.backup.backUpNow}
              </span>
            </button>
            <button
              type="button"
              disabled={runNow.isPending}
              onClick={() => setRestoreOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              <ArchiveRestore className="size-3.5" aria-hidden="true" />
              <span>{strings.backup.restoreButton}</span>
            </button>
          </div>
        </div>
      </section>

      {legacyTasks && legacyTasks.project_count > 0 ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-line bg-card p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold text-fg">{strings.legacyCleanup.heading}</h2>
            <p className="text-xs text-fg-muted">
              {strings.legacyCleanup.description(legacyTasks.project_count)}
            </p>
          </div>

          <ul className="koma-scroll flex max-h-36 flex-col gap-1 overflow-y-auto rounded-lg border border-line bg-surface p-2">
            {legacyTasks.projects.map((entry) => (
              <li
                key={entry.project_uid}
                className="flex items-center justify-between gap-3 px-1.5 py-0.5 text-xs"
              >
                <span className="shrink-0 font-medium text-fg">{entry.project_name}</span>
                <code className="truncate font-mono text-[11px] text-fg-muted">
                  {entry.tasks_path}
                </code>
              </li>
            ))}
          </ul>

          {confirmLegacyDelete ? (
            <div className="flex flex-col gap-2.5 rounded-xl border border-warning-border bg-warning-soft p-3">
              <p className="text-xs text-fg">
                {strings.legacyCleanup.confirmPrompt(legacyTasks.project_count)}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={removeLegacyTasks.isPending}
                  onClick={() => setConfirmLegacyDelete(false)}
                  className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
                >
                  {strings.actions.cancel}
                </button>
                <button
                  type="button"
                  disabled={removeLegacyTasks.isPending}
                  onClick={() => void handleRemoveLegacyTasks()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-danger-border bg-danger-fill px-3 text-xs font-medium text-on-danger transition-colors hover:opacity-90 disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>
                    {removeLegacyTasks.isPending
                      ? strings.legacyCleanup.removing
                      : strings.legacyCleanup.confirmAction}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmLegacyDelete(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-danger-border hover:text-danger"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>{strings.legacyCleanup.removeButton}</span>
              </button>
            </div>
          )}
        </section>
      ) : null}

      <AnimatePresence>
        {restoreOpen ? (
          <RestoreBackupModal
            configuredFolder={status.backup_dir}
            onClose={() => setRestoreOpen(false)}
          />
        ) : null}
      </AnimatePresence>
    </>
  )
}

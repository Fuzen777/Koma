import { useEffect, useMemo, useState } from "react"
import {
  ArchiveRestore,
  CheckCircle2,
  Cloud,
  FolderOpen,
  History,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react"
import { AnimatePresence } from "motion/react"
import { Button, ToggleSwitch, NumberStepper, StatusMessage } from "@fuzen/ui/react"
import { formatApiError, pickDirectory } from "../api"
import type { BackupSnapshotEntry } from "../bindings/BackupSnapshotEntry"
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
import { Dialog } from "./Dialog"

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

  const selectedWithoutFiles =
    entries.find((entry) => entry.id === effectiveSelectedId)?.includes_files === false

  const activeFolderLabel =
    customFolder ?? (configuredFolder || strings.backup.emptyFolderPlaceholder)

  return (
    <Dialog
      title={strings.backup.restoreModalTitle}
      subtitle={strings.backup.restoreModalSubtitle}
      size="md"
      onClose={() => {
        if (!restoreMutation.isPending) {
          onClose()
        }
      }}
      closeOnEscape={false}
      footer={
        <>
          <Button
            variant="boxless"
            disabled={restoreMutation.isPending}
            onClick={() => (confirming ? setConfirming(false) : onClose())}
          >
            {strings.backup.restoreCancel}
          </Button>
          <Button
            variant={confirming ? "danger" : "primary"}
            disabled={!effectiveSelectedId}
            loading={restoreMutation.isPending}
            onClick={() => (confirming ? void handleConfirmRestore() : setConfirming(true))}
          >
            <ArchiveRestore className="size-3.5" aria-hidden="true" />
            <span>
              {confirming ? strings.backup.restoreConfirmAction : strings.backup.restoreButton}
            </span>
          </Button>
        </>
      }
    >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.backup.restoreSourceFolderLabel}
            </span>
            <div className="flex items-center gap-1.5">
              {customFolder && configuredFolder ? (
                <Button
                  onClick={() => {
                    setCustomFolder(null)
                    setConfirming(false)
                  }}
                  size="sm"
                >
                  {strings.backup.restoreUseConfigured}
                </Button>
              ) : null}
              <Button
                onClick={() => void handleBrowseOther()}
                size="sm"
              >
                <FolderOpen className="size-3.5" aria-hidden="true" />
                <span>{strings.backup.restoreBrowseOther}</span>
              </Button>
            </div>
          </div>
          <code className="truncate rounded-lg border border-line bg-input px-3 py-1.5 font-mono text-xs text-fg">
            {activeFolderLabel}
          </code>
        </div>

        <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-2">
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
                      <span className="text-xs text-fg-secondary">
                        {strings.backup.restoreFromMachine(entry.source_machine)}
                      </span>
                    </div>
                    <span className="truncate text-xs text-fg-muted">
                      {formatShortDate(entry.created_at)}
                      {entry.reason ? ` · ${entry.reason}` : ""}
                    </span>
                  </div>
                  <span className="tabular-nums shrink-0 text-xs text-fg-muted">
                    {formatBytes(entry.size_bytes)}
                  </span>
                </button>
              )
            })
          )}
        </div>

        {confirming ? (
          <StatusMessage
            tone="warning"
            message={
              selectedWithoutFiles
                ? `${strings.backup.restoreConfirmPrompt} ${strings.backup.restoreWithoutFiles}`
                : strings.backup.restoreConfirmPrompt
            }
          />
        ) : null}
    </Dialog>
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
  const [confirmRemoveFiles, setConfirmRemoveFiles] = useState(false)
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

  const handleToggleFiles = (include: boolean) => {
    if (!include && status.backed_up_file_count > 0) {
      setConfirmRemoveFiles(true)
      return
    }
    setConfirmRemoveFiles(false)
    void handleSave({ include_files: include })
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
          <StatusMessage
            tone="warning"
            title={strings.backup.conflictHeading}
            message={strings.backup.conflictBody(
              conflict.backup_source_machine,
              conflict.local_machine,
            )}
            primaryAction={{
              label: strings.backup.conflictLoadRemote(conflict.backup_source_machine),
              disabled: resolveConflict.isPending,
              onClick: () => void handleResolveConflict("load_backup"),
            }}
            secondaryAction={{
              label: strings.backup.conflictKeepLocal,
              disabled: resolveConflict.isPending,
              onClick: () => void handleResolveConflict("keep_local"),
            }}
          />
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
              <span className="text-xs text-fg-muted">{strings.backup.disabledBadge}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-input px-3 py-1.5 font-mono text-xs text-fg">
              {status.backup_dir || strings.backup.emptyFolderPlaceholder}
            </code>
            <Button
              disabled={updateSettings.isPending}
              onClick={() => void handleChooseFolder()}
              className="shrink-0"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              <span>{strings.backup.chooseFolder}</span>
            </Button>
            {status.backup_dir ? (
              <Button
                disabled={updateSettings.isPending}
                onClick={() => void handleSave({ backup_dir: "" })}
                tooltip={strings.backup.clearFolder}
                aria-label={strings.backup.clearFolder}
                className="shrink-0"
                size="icon-md"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          {status.cloud_sync_provider ? (
            <p className="text-xs text-fg-muted">
              {strings.backup.cloudDetectedHint(status.cloud_sync_provider)}
            </p>
          ) : status.cloud_sync_warning ? (
            <p className="text-xs text-warning">{strings.backup.cloudMissingWarning}</p>
          ) : null}
        </div>

        {/* Interval + Toggles */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col items-start gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.backup.intervalLabel}
            </span>
            <div className="flex items-center gap-2">
              <NumberStepper
                min={1}
                max={1440}
                value={status.interval_minutes}
                onChange={(next) => void handleSave({ backup_interval_minutes: next })}
              />
              <span className="text-xs text-fg-muted">{strings.backup.minutesUnit}</span>
            </div>
            <span className="text-xs text-fg-muted">{strings.backup.intervalHint}</span>
          </div>

          <div className="flex flex-col justify-center gap-2.5">
            <ToggleSwitch
              checked={status.backup_on_close}
              label={strings.backup.backupOnCloseLabel}
              description={strings.backup.backupOnCloseHint}
              onChange={(checked) => void handleSave({ backup_on_close: checked })}
            />

            <ToggleSwitch
              checked={status.load_backup_on_open}
              label={strings.backup.loadOnOpenLabel}
              description={strings.backup.loadOnOpenHint}
              onChange={(checked) => void handleSave({ load_backup_on_open: checked })}
            />

            <ToggleSwitch
              checked={status.include_files}
              label={strings.backup.includeFilesLabel}
              description={strings.backup.includeFilesHint}
              onChange={handleToggleFiles}
            />
          </div>
        </div>

        {confirmRemoveFiles && status.include_files && status.backed_up_file_count > 0 ? (
          <StatusMessage
            tone="warning"
            title={strings.backup.removeFilesTitle}
            message={strings.backup.removeFilesBody(
              status.backed_up_file_count,
              formatBytes(status.backed_up_file_bytes),
            )}
            primaryAction={{
              label: strings.backup.removeFilesConfirm,
              loading: updateSettings.isPending,
              onClick: () =>
                void handleSave({ include_files: false }).then(() => setConfirmRemoveFiles(false)),
            }}
            secondaryAction={{
              label: strings.actions.cancel,
              disabled: updateSettings.isPending,
              onClick: () => setConfirmRemoveFiles(false),
            }}
          />
        ) : null}

        {/* Status + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-fg">
                {strings.backup.lastBackupLabel}
              </span>
              {status.backup_dir ? (
                status.is_dirty ? (
                  <span data-tone="warning" className="fui-badge">
                    {strings.backup.changesPendingBadge}
                  </span>
                ) : status.last_result === "success" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    <span>{strings.backup.upToDateBadge}</span>
                  </span>
                ) : null
              ) : null}
              {status.snapshot_count > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
                  <History className="size-3" aria-hidden="true" />
                  <span>{strings.backup.snapshotsKept(status.snapshot_count)}</span>
                </span>
              ) : null}
            </div>
            <p className="text-xs text-fg-muted">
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
            <Button
              disabled={!status.backup_dir || Boolean(conflict) || runNow.isPending}
              onClick={() => void handleRunNow()}
            >
              <RefreshCw
                className={`size-3.5 ${runNow.isPending ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>
                {runNow.isPending ? strings.backup.backUpNowRunning : strings.backup.backUpNow}
              </span>
            </Button>
            <Button
              disabled={runNow.isPending}
              onClick={() => setRestoreOpen(true)}
            >
              <ArchiveRestore className="size-3.5" aria-hidden="true" />
              <span>{strings.backup.restoreButton}</span>
            </Button>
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
                <code className="truncate font-mono text-xs text-fg-muted">
                  {entry.tasks_path}
                </code>
              </li>
            ))}
          </ul>

          {confirmLegacyDelete ? (
            <StatusMessage
              tone="warning"
              message={strings.legacyCleanup.confirmPrompt(legacyTasks.project_count)}
              primaryAction={{
                label: strings.legacyCleanup.confirmAction,
                loading: removeLegacyTasks.isPending,
                onClick: () => void handleRemoveLegacyTasks(),
              }}
              secondaryAction={{
                label: strings.actions.cancel,
                disabled: removeLegacyTasks.isPending,
                onClick: () => setConfirmLegacyDelete(false),
              }}
            />
          ) : (
            <div className="flex justify-end">
              <Button
                onClick={() => setConfirmLegacyDelete(true)}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>{strings.legacyCleanup.removeButton}</span>
              </Button>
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

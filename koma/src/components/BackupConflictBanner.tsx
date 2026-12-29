import { AlertTriangle } from "lucide-react"
import { formatApiError } from "../api"
import { useBackupStatus, useResolveBackupConflict } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

export function BackupConflictBanner({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { pushToast } = useToast()
  const { data: status } = useBackupStatus()
  const resolveConflict = useResolveBackupConflict()
  const conflict = status?.pending_conflict

  if (!conflict) {
    return null
  }

  const handleResolve = async (choice: "load_backup" | "keep_local") => {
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

  return (
    <div className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-warning-border bg-warning-soft px-3.5 py-2 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-fg">
        <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
        <span className="font-medium">{strings.backup.conflictHeading}:</span>
        <span className="text-fg-secondary">
          {strings.backup.conflictBody(
            conflict.backup_source_machine,
            conflict.local_machine,
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={resolveConflict.isPending}
          onClick={() => void handleResolve("load_backup")}
          className="h-7 rounded-md bg-accent-fill px-2.5 text-xs font-medium text-white transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
        >
          {strings.backup.conflictLoadRemote(conflict.backup_source_machine)}
        </button>
        <button
          type="button"
          disabled={resolveConflict.isPending}
          onClick={() => void handleResolve("keep_local")}
          className="h-7 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover disabled:opacity-50"
        >
          {strings.backup.conflictKeepLocal}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="h-7 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {strings.backup.conflictOpenSettings}
        </button>
      </div>
    </div>
  )
}

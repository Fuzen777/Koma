import { Button, StatusMessage } from "@fuzen/ui/react"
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
    <div className="mx-3 mt-2">
      <StatusMessage
        tone="warning"
        title={strings.backup.conflictHeading}
        message={strings.backup.conflictBody(conflict.backup_source_machine, conflict.local_machine)}
        detailMono={false}
        detail={
          <Button variant="ghost" size="icon-bare" onClick={onOpenSettings}>
            <span className="underline underline-offset-2">{strings.backup.conflictOpenSettings}</span>
          </Button>
        }
        primaryAction={{
          label: strings.backup.conflictLoadRemote(conflict.backup_source_machine),
          disabled: resolveConflict.isPending,
          onClick: () => void handleResolve("load_backup"),
        }}
        secondaryAction={{
          label: strings.backup.conflictKeepLocal,
          disabled: resolveConflict.isPending,
          onClick: () => void handleResolve("keep_local"),
        }}
      />
    </div>
  )
}

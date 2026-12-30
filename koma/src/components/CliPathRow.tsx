import { CheckCircle2, AlertTriangle, Info } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import { hasCliMismatch } from "../cliHealth"
import { useAddCliToPath, useCliHealth, useCliPathStatus } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { useCliRepair } from "../useCliRepair"

/** Shows what `koma` runs in a terminal and offers to put Koma's command-line tool on PATH. */
export function CliPathRow() {
  const { data: status } = useCliPathStatus()
  const { data: health } = useCliHealth()
  const { label: repairLabel, repair } = useCliRepair()
  const hasMismatch = hasCliMismatch(health)
  const addCliToPath = useAddCliToPath()
  const { pushToast } = useToast()

  if (!status) {
    return null
  }

  const handleAdd = () =>
    addCliToPath
      .mutateAsync()
      .then(() =>
        pushToast({
          tone: "success",
          title: strings.onboarding.cliPath.addedToastTitle,
          message: strings.onboarding.cliPath.addedToastBody,
        }),
      )
      .catch((error: unknown) =>
        pushToast({
          tone: "error",
          title: strings.onboarding.cliPath.addFailedTitle,
          message: formatApiError(error),
        }),
      )

  const isOk = status.state === "cli"
  const isWarning = status.state === "app" || status.state === "other" || status.state === "missing"
  const canFix = status.cli_folder !== null && !isOk
  const message = strings.onboarding.cliPath.states[status.state]
  const Icon = isOk ? CheckCircle2 : isWarning ? AlertTriangle : Info

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-start gap-2">
          <Icon
            className={`mt-0.5 size-3.5 shrink-0 ${
              isOk ? "text-success" : isWarning ? "text-warning" : "text-fg-muted"
            }`}
            aria-hidden="true"
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-fg">{strings.onboarding.cliPath.heading}</span>
            <span className="text-xs text-fg-secondary">
              {status.state === "cli_not_found" ? (
                message
              ) : (
                <>
                  <code className="font-mono">koma</code> {message}
                </>
              )}
            </span>
            {status.resolved && !isOk ? (
              <span className="font-mono text-xs break-all text-fg-muted">{status.resolved}</span>
            ) : null}
          </span>
        </span>
        {canFix ? (
          <Button
            disabled={addCliToPath.isPending}
            onClick={() => void handleAdd()}
          >
            {strings.onboarding.cliPath.addToPath}
          </Button>
        ) : null}
      </div>
      {canFix ? (
        <p className="text-xs text-fg-muted">
          {strings.onboarding.cliPath.hint}{" "}
          <span className="font-mono break-all">{status.cli_folder}</span>
        </p>
      ) : null}
      {health && (hasMismatch || health.outdated_sessions > 0) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs text-fg-secondary">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span className="flex flex-col gap-0.5">
              {hasMismatch ? (
                <span>
                  {strings.cliHealth.mismatchBody(health.cli_version ?? "", health.app_version)}
                </span>
              ) : null}
              {health.outdated_sessions > 0 ? (
                <span>{strings.cliHealth.sessionsBody(health.outdated_sessions)}</span>
              ) : null}
            </span>
          </span>
          {hasMismatch ? (
            <Button
              onClick={repair}
              tooltip={strings.cliHealth.repairHint}
              className="koma-warning-action"
            >
              {repairLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

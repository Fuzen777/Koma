import { CheckCircle2, AlertTriangle, Info } from "lucide-react"
import { formatApiError } from "../api"
import { useAddCliToPath, useCliPathStatus } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

/** Shows what `koma` runs in a terminal and offers to put Koma's command-line tool on PATH. */
export function CliPathRow() {
  const { data: status } = useCliPathStatus()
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
              <span className="font-mono text-[11px] break-all text-fg-muted">{status.resolved}</span>
            ) : null}
          </span>
        </span>
        {canFix ? (
          <button
            type="button"
            disabled={addCliToPath.isPending}
            onClick={() => void handleAdd()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            {strings.onboarding.cliPath.addToPath}
          </button>
        ) : null}
      </div>
      {canFix ? (
        <p className="text-[11px] text-fg-muted">
          {strings.onboarding.cliPath.hint}{" "}
          <span className="font-mono break-all">{status.cli_folder}</span>
        </p>
      ) : null}
    </div>
  )
}

import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  GitBranch,
  LoaderCircle,
  RefreshCw,
} from "lucide-react"
import type { ReactNode } from "react"
import type { GitAction } from "../bindings/GitAction"
import type { GitRepository } from "../bindings/GitRepository"
import { canPull, canPush, hasDiverged } from "../gitSync"
import { strings } from "../strings"

const buttonClass =
  "flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:pointer-events-none disabled:opacity-30"

function GitButton({
  label,
  disabled,
  busy,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  busy: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      disabled={disabled || busy}
      onClick={onClick}
      className={buttonClass}
    >
      {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : children}
    </button>
  )
}

/** One line on a project tile: its branch, what isn't synced yet, and Fetch, Pull and Push. */
export function GitStatusRow({
  repository,
  running,
  problem,
  canAct,
  onRun,
}: {
  repository: GitRepository
  running: GitAction | undefined
  problem: string | undefined
  canAct: boolean
  onRun: (action: GitAction) => void
}) {
  const { status } = repository
  const isBusy = running !== undefined
  const text = strings.gitSync
  const isSynced =
    status.upstream !== null &&
    status.ahead === 0 &&
    status.behind === 0 &&
    status.uncommitted === 0

  return (
    <div className="flex flex-col gap-1 border-t border-line pt-2">
      <div className="flex min-h-6 items-center gap-2 text-xs text-fg-secondary">
        <span
          data-tooltip={repository.root}
          className="inline-flex min-w-0 items-center gap-1.5 text-fg-muted"
        >
          <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono text-[11px]">{status.branch ?? text.detached}</span>
        </span>
        <span className="tabular-nums flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          {!status.has_remote ? <span className="text-fg-muted">{text.localOnly}</span> : null}
          {status.has_remote && status.upstream === null ? (
            <span className="text-fg-muted">{text.noUpstream}</span>
          ) : null}
          {status.uncommitted > 0 ? <span>{text.uncommitted(status.uncommitted)}</span> : null}
          {status.ahead > 0 ? <span className="text-accent">{text.toPush(status.ahead)}</span> : null}
          {status.behind > 0 ? (
            <span className="text-warning">{text.toPull(status.behind)}</span>
          ) : null}
          {isSynced ? <span className="text-success">{text.synced}</span> : null}
        </span>
        {status.has_remote && canAct ? (
          <span className="flex shrink-0 items-center">
            <GitButton
              label={text.fetch}
              disabled={isBusy}
              busy={running === "fetch" || running === "sync"}
              onClick={() => onRun("fetch")}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </GitButton>
            <GitButton
              label={text.pull}
              disabled={isBusy || !canPull(status)}
              busy={running === "pull"}
              onClick={() => onRun("pull")}
            >
              <ArrowDownToLine className="size-3.5" aria-hidden="true" />
            </GitButton>
            <GitButton
              label={text.push}
              disabled={isBusy || !canPush(status)}
              busy={running === "push"}
              onClick={() => onRun("push")}
            >
              <ArrowUpFromLine className="size-3.5" aria-hidden="true" />
            </GitButton>
          </span>
        ) : null}
      </div>
      {problem || hasDiverged(status) ? (
        <p role="status" className="flex items-start gap-1.5 text-[11px] text-warning">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words select-text">{problem ?? text.diverged}</span>
        </p>
      ) : null}
    </div>
  )
}

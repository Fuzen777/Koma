import { useState } from "react"
import { AlertTriangle, CheckCircle2, LoaderCircle } from "lucide-react"
import { formatApiError, openSkillBackup } from "../api"
import type { SkillTargetStatus } from "../bindings/SkillTargetStatus"
import {
  useBundledSkillStatus,
  useInstallBundledSkill,
  usePatchSettings,
  useRestoreSkillBackup,
  useSettings,
  useUpdateOutdatedSkills,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { LineDiffView } from "./LineDiffView"

const secondaryButtonClass =
  "inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

function SkillTargetRow({
  status,
  bundledContent,
}: {
  status: SkillTargetStatus
  bundledContent: string
}) {
  const installSkill = useInstallBundledSkill()
  const restoreBackup = useRestoreSkillBackup()
  const { pushToast } = useToast()
  const [showPreview, setShowPreview] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const [confirmingRestore, setConfirmingRestore] = useState(false)

  const reportError = (title: string, error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const handleInstall = async () => {
    try {
      const updated = await installSkill.mutateAsync(status.target)
      setShowPreview(false)
      pushToast({
        tone: "success",
        title: strings.skills.installedToastTitle,
        message: updated.path,
      })
    } catch (error) {
      reportError(strings.skills.installFailedTitle, error)
    }
  }

  const handleRestore = async () => {
    setConfirmingRestore(false)
    try {
      const restored = await restoreBackup.mutateAsync(status.target)
      pushToast({
        tone: "success",
        title: strings.skills.restoredToastTitle,
        message: restored.path,
      })
    } catch (error) {
      reportError(strings.skills.restoreFailedTitle, error)
    }
  }

  const upToDate = status.state === "up_to_date"
  const outdated = status.state === "outdated"
  const hasBackup = Boolean(status.backup_path)
  const actionLabel = outdated ? strings.skills.update : strings.skills.install
  const previewLabel = outdated ? strings.onboarding.showDiff : strings.skills.showSkill

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-fg">{status.label}</span>
          {status.detected ? (
            <span className="rounded bg-input px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
              {strings.skills.detected}
            </span>
          ) : null}
          <span
            className={`text-[11px] ${
              upToDate ? "text-success" : outdated ? "text-warning" : "text-fg-muted"
            }`}
          >
            {strings.skills.states[status.state]}
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPreview((open) => !open)}
            className={secondaryButtonClass}
          >
            {showPreview ? strings.onboarding.hideSection : previewLabel}
          </button>
          {hasBackup ? (
            <button
              type="button"
              onClick={() => {
                setShowDetails((open) => !open)
                setConfirmingRestore(false)
              }}
              className={secondaryButtonClass}
            >
              {strings.agentsMd.details}
            </button>
          ) : null}
          {!upToDate ? (
            <button
              type="button"
              disabled={installSkill.isPending}
              onClick={() => void handleInstall()}
              className="relative inline-flex h-7 items-center rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
            >
              <span className={installSkill.isPending ? "invisible" : undefined}>{actionLabel}</span>
              {installSkill.isPending ? (
                <LoaderCircle className="absolute inset-0 m-auto size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}
        </span>
      </div>

      <p className="truncate font-mono text-[11px] text-fg-muted">{status.path}</p>

      {status.error ? <p className="text-[11px] text-danger">{status.error}</p> : null}

      {showPreview ? (
        outdated && status.current_content !== undefined ? (
          <LineDiffView before={status.current_content} after={bundledContent} />
        ) : (
          <pre className="koma-scroll max-h-56 overflow-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] text-fg-secondary whitespace-pre-wrap">
            {bundledContent}
          </pre>
        )
      ) : null}

      {showDetails && hasBackup ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-[11px]">
          <span className="min-w-0 truncate text-fg-secondary">
            {strings.skills.backupHint}{" "}
            <span className="font-mono text-fg-muted">{status.backup_path}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void openSkillBackup(status.target).catch((error) =>
                  reportError(strings.agentsMd.openFailedTitle, error),
                )
              }}
              className={secondaryButtonClass}
            >
              {strings.agentsMd.openBackup}
            </button>
            {confirmingRestore ? (
              <button
                type="button"
                disabled={restoreBackup.isPending}
                onClick={() => void handleRestore()}
                className="inline-flex h-7 items-center rounded-lg border border-warning-border bg-warning-soft px-2.5 text-xs font-medium text-warning"
              >
                {strings.skills.confirmRestore}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingRestore(true)}
                className={secondaryButtonClass}
              >
                {strings.agentsMd.restoreBackup}
              </button>
            )}
          </span>
        </div>
      ) : null}
    </li>
  )
}

/**
 * Manages Koma's bundled `koma-grill` skill across shared (`~/.agents`), Claude Code (`~/.claude`),
 * and Cursor (`~/.cursor`) user skill folders with diffs, backups, and optional launch refresh.
 */
export function BundledSkillCard({ compact = false }: { compact?: boolean }) {
  const { data: overview } = useBundledSkillStatus()
  const updateAll = useUpdateOutdatedSkills()
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const { pushToast } = useToast()

  const targets = overview?.targets ?? []
  const outdatedCount = targets.filter((t) => t.state === "outdated").length
  const installedCount = targets.filter((t) => t.state !== "not_installed").length

  const handleUpdateAll = async () => {
    try {
      const result = await updateAll.mutateAsync()
      const failed = result.targets.filter((t) => t.error)
      if (failed.length > 0) {
        pushToast({
          tone: "error",
          title: strings.skills.installFailedTitle,
          message: failed.map((t) => `${t.label}: ${t.error}`).join("\n"),
        })
      } else {
        pushToast({
          tone: "success",
          title: strings.skills.updatedAllTitle,
          message: strings.skills.updatedAllBody,
        })
      }
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.skills.installFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-fg-secondary">{strings.skills.heading}</p>
          <p className="mt-0.5 text-[11px] text-fg-muted">{strings.skills.hint}</p>
        </div>
        {outdatedCount > 0 ? (
          <button
            type="button"
            disabled={updateAll.isPending}
            onClick={() => void handleUpdateAll()}
            className="relative inline-flex h-8 items-center rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
          >
            <span className={updateAll.isPending ? "invisible" : undefined}>
              {strings.agentsMd.updateAll}
            </span>
            {updateAll.isPending ? (
              <LoaderCircle className="absolute inset-0 m-auto size-4 animate-spin" aria-hidden="true" />
            ) : null}
          </button>
        ) : null}
      </div>

      {overview ? (
        outdatedCount > 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              <span className="tabular-nums">{outdatedCount}</span>{" "}
              {outdatedCount === 1 ? strings.skills.outdatedOne : strings.skills.outdatedMany}
            </span>
          </p>
        ) : installedCount > 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-success">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{strings.skills.allUpToDate}</span>
          </p>
        ) : null
      ) : null}

      {!compact && settings ? (
        <label className="flex cursor-pointer items-start gap-2 text-xs text-fg">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={settings.auto_refresh_skills}
            onChange={(event) =>
              patchSettings.mutate({ auto_refresh_skills: event.target.checked })
            }
          />
          <span className="flex flex-col">
            <span className="font-medium">{strings.skills.autoRefresh}</span>
            <span className="text-[11px] text-fg-secondary">{strings.skills.autoRefreshHint}</span>
          </span>
        </label>
      ) : null}

      {overview ? (
        <ul className="flex flex-col gap-1.5">
          {overview.targets.map((status) => (
            <SkillTargetRow
              key={status.target}
              status={status}
              bundledContent={overview.bundled_content}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

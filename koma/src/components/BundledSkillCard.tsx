import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, LoaderCircle } from "lucide-react"
import { formatApiError, openSkillBackup } from "../api"
import type { BundledSkillId } from "../bindings/BundledSkillId"
import type { BundledSkillInfo } from "../bindings/BundledSkillInfo"
import type { SkillInstallEntry } from "../bindings/SkillInstallEntry"
import type { SkillTargetId } from "../bindings/SkillTargetId"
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
import { AgentNotesEditor } from "./AgentNotesEditor"
import { LineDiffView } from "./LineDiffView"
import { SegmentedControl } from "./SegmentedControl"

const secondaryButtonClass =
  "inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

function SkillEntryRow({
  target,
  entry,
  info,
}: {
  target: SkillTargetId
  entry: SkillInstallEntry
  info: BundledSkillInfo
}) {
  const installSkill = useInstallBundledSkill()
  const restoreBackup = useRestoreSkillBackup()
  const { pushToast } = useToast()
  const [showPreview, setShowPreview] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const [confirmingRestore, setConfirmingRestore] = useState(false)

  const reportError = (title: string, error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const isPending =
    installSkill.isPending &&
    installSkill.variables?.target === target &&
    installSkill.variables?.skillId === entry.skill_id

  const handleInstall = async () => {
    try {
      await installSkill.mutateAsync({ target, skillId: entry.skill_id })
      setShowPreview(false)
      pushToast({
        tone: "success",
        title: strings.skills.installedToastTitle,
        message: entry.path,
      })
    } catch (error) {
      reportError(strings.skills.installFailedTitle, error)
    }
  }

  const handleRestore = async () => {
    setConfirmingRestore(false)
    try {
      await restoreBackup.mutateAsync({ target, skillId: entry.skill_id })
      pushToast({
        tone: "success",
        title: strings.skills.restoredToastTitle,
        message: entry.path,
      })
    } catch (error) {
      reportError(strings.skills.restoreFailedTitle, error)
    }
  }

  const upToDate = entry.state === "up_to_date"
  const outdated = entry.state === "outdated"
  const hasBackup = Boolean(entry.backup_path)
  const actionLabel = outdated ? strings.skills.update : strings.skills.install
  const previewLabel = outdated ? strings.onboarding.showDiff : strings.skills.showSkill

  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium text-fg">{info.label}</span>
          <span
            className={`text-[11px] ${
              upToDate ? "text-success" : outdated ? "text-warning" : "text-fg-muted"
            }`}
          >
            {strings.skills.states[entry.state]}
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
              <span className={isPending ? "invisible" : undefined}>{actionLabel}</span>
              {isPending ? (
                <LoaderCircle className="absolute inset-0 m-auto size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}
        </span>
      </div>

      <p className="text-[11px] text-fg-secondary">{info.summary}</p>
      <p className="truncate font-mono text-[11px] text-fg-muted">{entry.path}</p>
      {entry.error ? <p className="text-[11px] text-danger">{entry.error}</p> : null}

      {showPreview ? (
        outdated && entry.current_content !== undefined ? (
          <LineDiffView before={entry.current_content} after={info.bundled_content} />
        ) : (
          <pre className="koma-scroll max-h-56 overflow-auto rounded-lg border border-line bg-surface p-2.5 font-mono text-[11px] text-fg-secondary whitespace-pre-wrap">
            {info.bundled_content}
          </pre>
        )
      ) : null}

      {showDetails && hasBackup ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-[11px]">
          <span className="min-w-0 truncate text-fg-secondary">
            {strings.skills.backupHint}{" "}
            <span className="font-mono text-fg-muted">{entry.backup_path}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void openSkillBackup(target, entry.skill_id).catch((error) =>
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

function suiteStatusText(status: SkillTargetStatus): { text: string; toneClass: string } {
  if (status.total_count > 0 && status.up_to_date_count === status.total_count) {
    return {
      text: strings.skills.suiteUpToDate(status.total_count),
      toneClass: "text-success",
    }
  }
  if (status.outdated_count > 0) {
    return {
      text: strings.skills.suiteOutdated(status.outdated_count),
      toneClass: "text-warning",
    }
  }
  if (status.installed_count > 0) {
    return {
      text: strings.skills.suitePartial(status.installed_count, status.total_count),
      toneClass: "text-fg-secondary",
    }
  }
  return {
    text: strings.skills.states.not_installed,
    toneClass: "text-fg-muted",
  }
}

function SkillTargetRow({
  status,
  skillsById,
}: {
  status: SkillTargetStatus
  skillsById: ReadonlyMap<string, BundledSkillInfo>
}) {
  const installSkill = useInstallBundledSkill()
  const { pushToast } = useToast()
  const [expanded, setExpanded] = useState(false)

  const suitePending =
    installSkill.isPending &&
    installSkill.variables?.target === status.target &&
    !installSkill.variables?.skillId

  const allUpToDate = status.total_count > 0 && status.up_to_date_count === status.total_count
  const actionLabel =
    status.installed_count < status.total_count
      ? strings.skills.installAll
      : strings.skills.updateAll
  const badge = suiteStatusText(status)

  const handleInstallSuite = async () => {
    try {
      const updated = await installSkill.mutateAsync({ target: status.target, skillId: null })
      pushToast({
        tone: "success",
        title: strings.skills.installedSuiteToastTitle,
        message: updated.skills_dir,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.skills.installFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          )}
          <span className="text-xs font-medium text-fg">{status.label}</span>
          {status.detected ? (
            <span className="rounded bg-input px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
              {strings.skills.detected}
            </span>
          ) : null}
          <span className={`tabular-nums text-[11px] ${badge.toneClass}`}>{badge.text}</span>
        </button>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            className={secondaryButtonClass}
          >
            {expanded ? strings.skills.hideSkills : strings.skills.showSkills}
          </button>
          {!allUpToDate ? (
            <button
              type="button"
              disabled={installSkill.isPending}
              onClick={() => void handleInstallSuite()}
              className="relative inline-flex h-7 items-center rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
            >
              <span className={suitePending ? "invisible" : undefined}>{actionLabel}</span>
              {suitePending ? (
                <LoaderCircle className="absolute inset-0 m-auto size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}
        </span>
      </div>

      <p className="truncate pl-5 font-mono text-[11px] text-fg-muted">{status.skills_dir}</p>

      {expanded ? (
        <ul className="flex flex-col gap-1.5 border-t border-line pt-2">
          {status.skills.map((entry) => {
            const info = skillsById.get(entry.skill_id)
            if (!info) {
              return null
            }
            return (
              <SkillEntryRow
                key={entry.skill_id}
                target={status.target}
                entry={entry}
                info={info}
              />
            )
          })}
        </ul>
      ) : null}
    </li>
  )
}

/**
 * Manages Koma's bundled agent skill suite (`koma-grill`, `koma-work`, `koma-cycle`) across shared
 * (`~/.agents`), Claude Code (`~/.claude`), and Cursor (`~/.cursor`) user skill folders.
 */
export function BundledSkillCard({ compact = false }: { compact?: boolean }) {
  const { data: overview } = useBundledSkillStatus()
  const updateAll = useUpdateOutdatedSkills()
  const { data: settings } = useSettings()
  const patchSettings = usePatchSettings()
  const queryClient = useQueryClient()
  const [addendumSkill, setAddendumSkill] = useState<BundledSkillId>("koma-grill")
  const { pushToast } = useToast()

  const targets = overview?.targets ?? []
  const skillsById = new Map((overview?.skills ?? []).map((info) => [info.id, info]))
  const outdatedCount = targets.reduce((sum, t) => sum + t.outdated_count, 0)
  const installedCount = targets.reduce((sum, t) => sum + t.installed_count, 0)

  // Installed copies then follow the same way as for a new version of Koma.
  const handleSaveAddendum = async (skillId: BundledSkillId, text: string) => {
    try {
      const saved = await patchSettings.mutateAsync({
        skill_addenda: { ...settings?.skill_addenda, [skillId]: text },
      })
      if (saved.auto_refresh_skills && installedCount > 0) {
        await handleUpdateAll()
      } else {
        await queryClient.invalidateQueries({ queryKey: ["bundledSkill"] })
      }
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.preferencesSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleUpdateAll = async () => {
    try {
      const result = await updateAll.mutateAsync(null)
      const failed = result.targets.flatMap((t) =>
        t.skills
          .filter((entry) => entry.error)
          .map((entry) => `${t.label} (${entry.skill_id}): ${entry.error}`),
      )
      if (failed.length > 0) {
        pushToast({
          tone: "error",
          title: strings.skills.installFailedTitle,
          message: failed.join("\n"),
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
              {strings.skills.updateAll}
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

      {!compact && settings && overview ? (
        <div className="flex flex-col gap-2 border-y border-line py-3">
          <SegmentedControl
            label={strings.skills.addendumSkillLabel}
            hideLabel
            options={overview.skills.map((info) => ({ value: info.id, label: info.label }))}
            value={addendumSkill}
            onChange={setAddendumSkill}
          />
          <AgentNotesEditor
            key={addendumSkill}
            value={settings.skill_addenda?.[addendumSkill] ?? ""}
            heading={strings.skills.addendumHeading}
            hint={strings.skills.addendumHint}
            placeholder={strings.skills.addendumPlaceholder}
            rows={3}
            onSave={(text) => void handleSaveAddendum(addendumSkill, text)}
          />
        </div>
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
              skillsById={skillsById}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

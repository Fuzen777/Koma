import { useState } from "react"
import { AutoGrowTextarea } from "./AutoGrowTextarea"
import { formatApiError, openAgentsMdBackup } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import {
  useAgentsMdPreview,
  useLinkClaudeMd,
  useRestoreAgentsMdBackup,
  useWriteAgentsMd,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { isAgentsMdOutdated } from "../agentsMdStatus"
import { withEditedAgentNotes } from "../lineDiff"
import { LineDiffView } from "./LineDiffView"
import { ProjectIcon } from "./ProjectIcon"

const secondaryButtonClass =
  "inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

/**
 * One project's AGENTS.md row: what Koma would do, the exact text, the write action, and Koma's
 * backup from before its last write. Shared by Settings and the setup wizard.
 */
export function AgentsMdRow({ project }: { project: ProjectSummary }) {
  const { data: preview } = useAgentsMdPreview(project.uid)
  const writeAgentsMd = useWriteAgentsMd()
  const restoreBackup = useRestoreAgentsMdBackup()
  const linkClaudeMd = useLinkClaudeMd()
  const { pushToast } = useToast()
  const [showSection, setShowSection] = useState(false)
  const [confirmingRestore, setConfirmingRestore] = useState(false)
  const customLines = preview?.custom_lines ?? []
  const hasCustomLines = customLines.length > 0
  // Existing notes plus the lines the refresh would otherwise drop, editable before writing.
  const [notesDraft, setNotesDraft] = useState<string | null>(null)
  const suggestedNotes = [project.config.agent_notes?.trim(), ...customLines]
    .filter(Boolean)
    .join("\n")
  const notes = notesDraft ?? suggestedNotes

  const reportError = (title: string, error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const handleWrite = async () => {
    try {
      const result = await writeAgentsMd.mutateAsync({
        projectUid: project.uid,
        agentNotes: hasCustomLines ? notes : undefined,
      })
      setNotesDraft(null)
      setShowSection(false)
      pushToast({ tone: "success", title: strings.onboarding.writtenToastTitle, message: result.path })
    } catch (error) {
      reportError(strings.onboarding.writeFailedTitle, error)
    }
  }

  const handleRestore = async () => {
    setConfirmingRestore(false)
    try {
      const result = await restoreBackup.mutateAsync(project.uid)
      pushToast({ tone: "success", title: strings.agentsMd.restoredTitle, message: result.path })
    } catch (error) {
      reportError(strings.agentsMd.restoreFailedTitle, error)
    }
  }

  const handleLinkClaudeMd = async () => {
    try {
      await linkClaudeMd.mutateAsync(project.uid)
      pushToast({ tone: "success", title: strings.agentsMd.claudeMdLinkedTitle })
    } catch (error) {
      reportError(strings.agentsMd.linkFailedTitle, error)
    }
  }

  const upToDate = preview?.action === "unchanged"
  const outdated = isAgentsMdOutdated(preview?.action)
  const hasBackup = Boolean(preview?.backup_path)

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <ProjectIcon config={project.config} projectUid={project.uid} />
          <span className="truncate text-xs font-medium text-fg">{project.name}</span>
          {preview ? (
            <span
              className={`text-[11px] ${
                upToDate ? "text-success" : outdated ? "text-warning" : "text-fg-muted"
              }`}
            >
              {strings.onboarding.agentsMdActions[preview.action]}
            </span>
          ) : null}
        </span>
        {preview && (!upToDate || hasBackup) ? (
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              aria-expanded={showSection}
              onClick={() => setShowSection((open) => !open)}
              className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
            >
              {showSection
                ? strings.onboarding.hideSection
                : upToDate
                  ? strings.agentsMd.details
                  : outdated
                    ? strings.onboarding.showDiff
                    : strings.onboarding.showSection}
            </button>
            {showSection && !upToDate ? (
              <button
                type="button"
                disabled={writeAgentsMd.isPending}
                onClick={() => void handleWrite()}
                className={secondaryButtonClass}
              >
                {hasCustomLines ? strings.onboarding.moveAndWrite : strings.onboarding.writeSection}
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      {preview?.claude_md === "not_imported" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-warning">{strings.agentsMd.claudeMdNotImported}</span>
          <button
            type="button"
            disabled={linkClaudeMd.isPending}
            onClick={() => void handleLinkClaudeMd()}
            className={secondaryButtonClass}
          >
            {strings.agentsMd.linkClaudeMd}
          </button>
        </div>
      ) : null}
      {showSection && hasCustomLines && !upToDate ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{strings.agentNotes.heading}</span>
          <span className="text-[11px] text-fg-muted">{strings.onboarding.customLinesBody}</span>
          <AutoGrowTextarea
            rows={Math.min(8, notes.split("\n").length + 1)}
            value={notes}
            onChange={(event) => setNotesDraft(event.target.value)}
            className="koma-scroll w-full resize-y rounded-lg border border-line bg-input p-2.5 font-mono text-[11px] leading-relaxed text-fg"
          />
        </label>
      ) : null}
      {showSection && preview ? (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] break-all text-fg-muted">{preview.path}</span>
          {hasBackup ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-fg-muted">{strings.agentsMd.backupHint}</span>
              <button
                type="button"
                onClick={() =>
                  void openAgentsMdBackup(project.uid).catch((error: unknown) =>
                    reportError(strings.agentsMd.openFailedTitle, error),
                  )
                }
                className={secondaryButtonClass}
              >
                {strings.agentsMd.openBackup}
              </button>
              {confirmingRestore ? (
                <button
                  type="button"
                  autoFocus
                  disabled={restoreBackup.isPending}
                  onClick={() => void handleRestore()}
                  onBlur={() => setConfirmingRestore(false)}
                  className="inline-flex h-7 items-center rounded-lg border border-danger-border bg-danger-soft px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger-soft-hover disabled:opacity-50"
                >
                  {strings.agentsMd.confirmRestore}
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
            </div>
          ) : null}
          {upToDate ? null : preview.current_section ? (
            // An existing section: show what the write changes in it, including live notes edits.
            <LineDiffView
              before={preview.current_section}
              after={
                hasCustomLines
                  ? withEditedAgentNotes(preview.section, project.config.agent_notes, notes)
                  : preview.section
              }
            />
          ) : (
            <pre className="koma-scroll overflow-x-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] leading-relaxed text-fg-secondary">
              {preview.section}
            </pre>
          )}
        </div>
      ) : null}
    </li>
  )
}

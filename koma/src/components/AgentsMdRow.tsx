import { useState } from "react"
import { Button } from "@fuzen/ui/react"
import { formatApiError, openAgentsMdBackup } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import {
  useAgentsMdPreview,
  useLinkClaudeMd,
  useRestoreAgentsMdBackup,
  useTasks,
  useWriteAgentsMd,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { isAgentsMdOutdated } from "../agentsMdStatus"
import { withEditedAgentNotes } from "../lineDiff"
import { LineDiffView } from "./LineDiffView"
import { MarkdownEditor } from "./MarkdownEditor"
import { ProjectIcon } from "./ProjectIcon"

/**
 * One project's AGENTS.md row: what Koma would do, the exact text, the write action, and Koma's
 * backup from before its last write. Shared by Settings and the setup wizard.
 */
export function AgentsMdRow({ project }: { project: ProjectSummary }) {
  const { data: preview } = useAgentsMdPreview(project.uid)
  const { data: tasks = [] } = useTasks({ include_archived: true })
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
              className={`text-xs ${
                upToDate ? "text-success" : outdated ? "text-warning" : "text-fg-muted"
              }`}
            >
              {strings.onboarding.agentsMdActions[preview.action]}
            </span>
          ) : null}
        </span>
        {preview && (!upToDate || hasBackup) ? (
          <span className="flex items-center gap-1.5">
            <Button
              aria-expanded={showSection}
              onClick={() => setShowSection((open) => !open)}
              variant="boxless"
              size="sm"
            >
              {showSection
                ? strings.onboarding.hideSection
                : upToDate
                  ? strings.agentsMd.details
                  : outdated
                    ? strings.onboarding.showDiff
                    : strings.onboarding.showSection}
            </Button>
            {showSection && !upToDate ? (
              <Button
                disabled={writeAgentsMd.isPending}
                onClick={() => void handleWrite()}
                size="sm"
              >
                {hasCustomLines ? strings.onboarding.moveAndWrite : strings.onboarding.writeSection}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
      {preview?.claude_md === "not_imported" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-warning">{strings.agentsMd.claudeMdNotImported}</span>
          <Button
            disabled={linkClaudeMd.isPending}
            onClick={() => void handleLinkClaudeMd()}
            size="sm"
          >
            {strings.agentsMd.linkClaudeMd}
          </Button>
        </div>
      ) : null}
      {showSection && hasCustomLines && !upToDate ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{strings.agentNotes.heading}</span>
          <span className="text-xs text-fg-muted">{strings.onboarding.customLinesBody}</span>
          <MarkdownEditor
            ariaLabel={strings.agentNotes.heading}
            rows={Math.min(8, notes.split("\n").length + 1)}
            value={notes}
            onChange={setNotesDraft}
            allTasks={tasks}
            currentProjectUid={project.uid}
          />
        </div>
      ) : null}
      {showSection && preview ? (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs break-all text-fg-muted">{preview.path}</span>
          {hasBackup ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-fg-muted">{strings.agentsMd.backupHint}</span>
              <Button
                onClick={() =>
                  void openAgentsMdBackup(project.uid).catch((error: unknown) =>
                    reportError(strings.agentsMd.openFailedTitle, error),
                  )
                }
                size="sm"
              >
                {strings.agentsMd.openBackup}
              </Button>
              {confirmingRestore ? (
                <Button
                  autoFocus
                  disabled={restoreBackup.isPending}
                  onClick={() => void handleRestore()}
                  onBlur={() => setConfirmingRestore(false)}
                  variant="danger"
                  size="sm"
                >
                  {strings.agentsMd.confirmRestore}
                </Button>
              ) : (
                <Button
                  onClick={() => setConfirmingRestore(true)}
                  size="sm"
                >
                  {strings.agentsMd.restoreBackup}
                </Button>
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

import { useState } from "react"
import { RefreshCw } from "lucide-react"
import { detectGithubRepo, formatApiError, ghStatus, githubSync } from "../api"
import type { GithubSettings as GithubSettingsValue } from "../bindings/GithubSettings"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { useQueryClient } from "@tanstack/react-query"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CommitTextInput } from "./CommitTextInput"
import { SegmentedControl } from "./SegmentedControl"

/** Project settings section for GitHub Issues sync: off until enabled, through the signed-in gh. */
export function GithubSettings({
  project,
  onSave,
}: {
  project: ProjectSummary
  onSave: (github: GithubSettingsValue | undefined) => void
}) {
  const github = project.config.github
  const [message, setMessage] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const queryClient = useQueryClient()
  const { pushToast } = useToast()

  const enable = async (on: boolean) => {
    if (!on) {
      onSave(undefined)
      return
    }
    const status = await ghStatus()
    if (!status.available) {
      setMessage(status.message ?? strings.github.ghMissing)
      return
    }
    setMessage(null)
    const repo = await detectGithubRepo(project.uid)
    onSave({ repo: repo ?? "", auto: false })
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      const report = await githubSync(project.uid)
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      void queryClient.invalidateQueries({ queryKey: ["taskDetail"] })
      pushToast({
        tone: "success",
        title: strings.github.syncedTitle,
        message: `${report.imported.length} ${strings.github.importedSuffix}, ${report.updated_tasks.length + report.updated_issues.length} ${strings.github.updatedSuffix}${report.conflicts.length ? `, ${report.conflicts.length} ${strings.github.conflictsSuffix}` : ""}`,
      })
    } catch (error) {
      pushToast({ tone: "error", title: strings.github.failedTitle, message: formatApiError(error) })
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
        {strings.github.heading}
      </h3>
      <p className="text-xs text-fg-muted">{strings.github.hint}</p>
      <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-fg">
        <input
          type="checkbox"
          checked={Boolean(github)}
          onChange={(event) => void enable(event.target.checked)}
        />
        <span>{strings.github.enable}</span>
      </label>
      {github ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">{strings.github.repoLabel}</span>
            <CommitTextInput
              value={github.repo}
              placeholder="owner/name"
              allowEmpty={false}
              onCommit={(repo) => onSave({ ...github, repo })}
              className="h-8 w-64 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:text-fg-muted"
            />
          </label>
          <SegmentedControl
            label={strings.github.modeLabel}
            options={[
              { value: "manual", label: strings.github.manual },
              { value: "auto", label: strings.github.auto },
            ]}
            value={github.auto ? "auto" : "manual"}
            onChange={(mode) => onSave({ ...github, auto: mode === "auto" })}
          />
          <button
            type="button"
            disabled={syncing || !github.repo}
            onClick={() => void syncNow()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{strings.github.syncNow}</span>
          </button>
        </div>
      ) : null}
      {message ? <p className="text-xs text-danger">{message}</p> : null}
    </div>
  )
}

import { useState } from "react"
import { ScanSearch } from "lucide-react"
import { detectVersionSource, formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { VersionSource } from "../bindings/VersionSource"
import { useProjectVersion } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CommitTextInput } from "./CommitTextInput"

/** Project settings section: the version file the Changelog reads, with Detect and the current version. */
export function ChangelogSettings({
  project,
  onSave,
}: {
  project: ProjectSummary
  onSave: (versionSource: VersionSource | undefined) => void
}) {
  const source = project.config.version_source
  const { data: version } = useProjectVersion(project.uid, Boolean(source))
  const [detectMessage, setDetectMessage] = useState<string | null>(null)
  const { pushToast } = useToast()

  const detect = async () => {
    try {
      const found = await detectVersionSource(project.uid)
      if (found) {
        setDetectMessage(null)
        onSave(found.source)
      } else {
        setDetectMessage(strings.changelog.detectNothing)
      }
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
        {strings.changelog.settingsHeading}
      </h3>
      <p className="text-xs text-fg-muted">{strings.changelog.settingsHint}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.changelog.versionFileLabel}
          </span>
          <CommitTextInput
            value={source?.path ?? ""}
            placeholder={strings.changelog.versionFilePlaceholder}
            onCommit={(path) =>
              onSave(path ? { path, pattern: source?.pattern } : undefined)
            }
            className="h-8 w-56 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:text-fg-muted"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.changelog.patternLabel}
          </span>
          <CommitTextInput
            value={source?.pattern ?? ""}
            placeholder={strings.changelog.patternPlaceholder}
            disabled={!source}
            onCommit={(pattern) =>
              source ? onSave({ path: source.path, pattern: pattern || undefined }) : undefined
            }
            className="h-8 w-72 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:font-sans placeholder:text-fg-muted disabled:opacity-50"
          />
        </label>
        <button
          type="button"
          onClick={() => void detect()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <ScanSearch className="size-3.5" aria-hidden="true" />
          <span>{strings.changelog.detect}</span>
        </button>
      </div>
      {source ? (
        <p className="text-xs text-fg-secondary">
          {version ? (
            <>
              {strings.changelog.currentVersion}:{" "}
              <span className="font-mono text-fg">{version}</span>
            </>
          ) : (
            <span className="text-warning">{strings.changelog.versionUnreadable}</span>
          )}
        </p>
      ) : null}
      {detectMessage ? <p className="text-xs text-fg-muted">{detectMessage}</p> : null}
    </div>
  )
}

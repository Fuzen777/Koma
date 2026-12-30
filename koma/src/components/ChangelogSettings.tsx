import { useState } from "react"
import { ScanSearch } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { detectVersionSource, formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { VersionSource } from "../bindings/VersionSource"
import { useProjectVersion } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { CommitTextInput } from "./CommitTextInput"

/** Project settings section: version file, optional user-facing changelog path, and Detect. */
export function ChangelogSettings({
  project,
  onSave,
}: {
  project: ProjectSummary
  onSave: (patch: {
    version_source?: VersionSource
    changelog_path?: string
  }) => void
}) {
  const source = project.config.version_source
  const changelogPath = project.config.changelog_path ?? ""
  const { data: version } = useProjectVersion(project.uid, Boolean(source))
  const [detectMessage, setDetectMessage] = useState<string | null>(null)
  const { pushToast } = useToast()

  const detect = async () => {
    try {
      const found = await detectVersionSource(project.uid)
      if (found) {
        setDetectMessage(null)
        onSave({ version_source: found.source })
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
      <h3 className="text-xs font-semibold text-fg-secondary">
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
              onSave({
                version_source: path ? { path, pattern: source?.pattern } : undefined,
              })
            }
            wrapperClassName="w-56" className="font-mono"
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
              source
                ? onSave({
                    version_source: { path: source.path, pattern: pattern || undefined },
                  })
                : undefined
            }
            wrapperClassName="w-72" className="font-mono"
          />
        </label>
        <Button
          onClick={() => void detect()}
        >
          <ScanSearch className="size-3.5" aria-hidden="true" />
          <span>{strings.changelog.detect}</span>
        </Button>
      </div>
      <div className="flex flex-col gap-1 pt-1">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.changelog.changelogPathLabel}
          </span>
          <CommitTextInput
            value={changelogPath}
            placeholder={strings.changelog.changelogPathPlaceholder}
            onCommit={(nextPath) =>
              onSave({ changelog_path: nextPath.trim() || undefined })
            }
            wrapperClassName="w-72" className="font-mono"
          />
        </label>
        <p className="text-xs text-fg-muted">{strings.changelog.changelogPathHint}</p>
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

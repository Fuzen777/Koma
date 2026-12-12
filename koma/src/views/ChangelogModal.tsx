import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { Copy, ScrollText, X } from "lucide-react"
import { formatApiError } from "../api"
import type { ChangelogRange } from "../bindings/ChangelogRange"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { SegmentedControl } from "../components/SegmentedControl"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useChangelogPreview, usePublishChangelog } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

type RangeKind = "last" | "version" | "date"

/** Builds the changelog for a range, shows the Markdown with Copy, and writes it to CHANGELOG.md. */
export function ChangelogModal({
  project,
  onClose,
}: {
  project: ProjectSummary
  onClose: () => void
}) {
  const [kind, setKind] = useState<RangeKind>("last")
  const [sinceVersion, setSinceVersion] = useState("")
  const [sinceDate, setSinceDate] = useState("")
  const range: ChangelogRange =
    kind === "version" && sinceVersion.trim()
      ? { since_version: sinceVersion.trim() }
      : kind === "date" && sinceDate
        ? { since_date: sinceDate }
        : {}
  const { data: preview, isError, error } = useChangelogPreview(project.uid, range)
  const publish = usePublishChangelog()
  const { pushToast } = useToast()
  const active = Boolean(project.config.version_source)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const copy = async () => {
    if (!preview?.markdown) {
      return
    }
    await navigator.clipboard.writeText(preview.markdown)
    pushToast({ tone: "success", title: strings.changelog.copied })
  }

  const write = async () => {
    try {
      const written = await publish.mutateAsync({ projectUid: project.uid, range })
      pushToast({
        tone: "success",
        title: strings.changelog.written,
        message: `${written.items.length} ${strings.changelog.writtenBody}`,
      })
      onClose()
    } catch (writeError) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(writeError),
      })
    }
  }

  const hasItems = (preview?.items.length ?? 0) > 0

  return (
    <motion.div
      {...BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label={strings.changelog.modalTitle}
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-base font-semibold text-fg">
            {strings.changelog.modalTitle} — {project.name}
            {preview?.current_version ? (
              <span className="ml-2 font-mono text-sm text-fg-secondary">
                {preview.current_version}
              </span>
            ) : null}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.actions.dismiss}
            title={strings.actions.dismiss}
            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          {!active ? (
            <div className="rounded-xl border border-line bg-card p-3">
              <p className="text-sm font-medium text-fg">{strings.changelog.inactiveTitle}</p>
              <p className="text-xs text-fg-muted">{strings.changelog.inactiveBody}</p>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label={strings.changelog.rangeLabel}
              hideLabel
              options={[
                { value: "last", label: strings.changelog.sinceLastPublish },
                { value: "version", label: strings.changelog.sinceVersion },
                { value: "date", label: strings.changelog.sinceDate },
              ]}
              value={kind}
              onChange={setKind}
            />
            {kind === "version" ? (
              <input
                type="text"
                aria-label={strings.changelog.sinceVersion}
                value={sinceVersion}
                placeholder={strings.changelog.sinceVersionPlaceholder}
                onChange={(event) => setSinceVersion(event.target.value)}
                className="h-8 w-28 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:text-fg-muted"
              />
            ) : kind === "date" ? (
              <input
                type="date"
                aria-label={strings.changelog.sinceDate}
                value={sinceDate}
                onChange={(event) => setSinceDate(event.target.value)}
                className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
            ) : preview?.since ? (
              <span className="text-xs text-fg-muted">{preview.since}</span>
            ) : null}
          </div>

          {isError ? (
            <p className="text-sm text-danger">{formatApiError(error)}</p>
          ) : !hasItems ? (
            <div className="flex flex-col items-start gap-2">
              <ScrollText className="size-8 text-fg-muted" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-fg">{strings.changelog.emptyTitle}</h3>
              <p className="text-xs text-fg-secondary">{strings.changelog.emptyBody}</p>
            </div>
          ) : (
            <pre className="koma-scroll overflow-auto rounded-xl border border-line bg-card p-3 font-mono text-xs whitespace-pre-wrap text-fg select-text">
              {preview?.markdown}
            </pre>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            disabled={!hasItems}
            onClick={() => void copy()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-sm font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            <Copy className="size-3.5" aria-hidden="true" />
            <span>{strings.changelog.copy}</span>
          </button>
          <button
            type="button"
            disabled={!hasItems || publish.isPending}
            onClick={() => void write()}
            className="h-8 rounded-lg bg-accent-fill px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {strings.changelog.write}
          </button>
        </footer>
      </motion.div>
    </motion.div>
  )
}

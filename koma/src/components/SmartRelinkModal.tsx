import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, FolderOpen, FolderSearch, Link2, X } from "lucide-react"
import { motion } from "motion/react"
import { formatApiError, pickDirectory } from "../api"
import type { SmartRelinkMatchKind } from "../bindings/SmartRelinkMatchKind"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useApplySmartRelink, usePreviewSmartRelink } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"

interface SmartRelinkModalProps {
  onClose: () => void
  initialOnlyMissing?: boolean
}

type MatchBadgeKey = SmartRelinkMatchKind | "manual"

const MATCH_BADGE_CLASS: Record<MatchBadgeKey, string> = {
  tracker_uuid: "border-success/35 bg-success/10 text-success",
  folder_name: "border-accent-border bg-accent-soft text-accent",
  project_name: "border-line-strong bg-input text-fg-secondary",
  prefix: "border-line bg-input text-fg-muted",
  manual: "border-accent-border bg-accent-soft text-accent",
}

export function SmartRelinkModal({
  onClose,
  initialOnlyMissing = true,
}: SmartRelinkModalProps) {
  const { pushToast } = useToast()
  const [scanRoot, setScanRoot] = useState<string | null>(null)
  const [onlyMissing, setOnlyMissing] = useState(initialOnlyMissing)
  const [overrides, setOverrides] = useState<
    Record<string, { path: string; manual: boolean }>
  >({})

  const preview = usePreviewSmartRelink(scanRoot, onlyMissing, true)
  const applyRelink = useApplySmartRelink()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !applyRelink.isPending) {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [applyRelink.isPending, onClose])

  const candidates = useMemo(() => preview.data ?? [], [preview.data])

  const pendingItems = useMemo(() => {
    const items: Array<{ project_uid: string; new_path: string }> = []
    for (const candidate of candidates) {
      const override = overrides[candidate.project_uid]
      const chosenPath = override ? override.path : (candidate.matched_path ?? "")
      const trimmed = chosenPath.trim()
      if (!trimmed) {
        continue
      }
      if (
        !candidate.path_exists ||
        trimmed.toLowerCase() !== candidate.previous_path.trim().toLowerCase()
      ) {
        items.push({ project_uid: candidate.project_uid, new_path: trimmed })
      }
    }
    return items
  }, [candidates, overrides])

  const handleChooseScanFolder = async () => {
    const picked = await pickDirectory(strings.smartRelink.chooseScanDialogTitle)
    if (picked) {
      setScanRoot(picked)
      setOverrides({})
    }
  }

  const handleBrowseCandidate = async (projectUid: string) => {
    const picked = await pickDirectory(strings.projectsPage.relinkDialogTitle)
    if (picked) {
      setOverrides((prev) => ({
        ...prev,
        [projectUid]: { path: picked, manual: true },
      }))
    }
  }

  const handleApply = async () => {
    if (pendingItems.length === 0) {
      return
    }
    try {
      const result = await applyRelink.mutateAsync(pendingItems)
      pushToast({
        tone: "success",
        title: strings.smartRelink.successTitle,
        message: strings.smartRelink.successBody(result.relinked_count),
      })
      onClose()
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.smartRelink.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <motion.div
      {...BACKDROP_MOTION}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !applyRelink.isPending) {
          onClose()
        }
      }}
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-labelledby="smart-relink-modal-title"
        className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-4 rounded-xl border border-line bg-card p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="smart-relink-modal-title" className="text-sm font-semibold text-fg">
              {strings.smartRelink.modalTitle}
            </h2>
            <p className="text-xs text-fg-muted">{strings.smartRelink.modalSubtitle}</p>
          </div>
          <button
            type="button"
            disabled={applyRelink.isPending}
            onClick={onClose}
            aria-label={strings.actions.cancel}
            className="flex size-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.smartRelink.scanFolderLabel}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={onlyMissing}
                  onChange={(event) => {
                    setOnlyMissing(event.target.checked)
                    setOverrides({})
                  }}
                  className="size-3.5 rounded border-line accent-accent"
                />
                <span>{strings.smartRelink.onlyMissingLabel}</span>
              </label>
              {scanRoot ? (
                <button
                  type="button"
                  onClick={() => {
                    setScanRoot(null)
                    setOverrides({})
                  }}
                  className="h-7 rounded-md border border-line bg-input px-2.5 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  {strings.smartRelink.useWatchedFolders}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleChooseScanFolder()}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-input px-2.5 text-[11px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
              >
                <FolderSearch className="size-3.5" aria-hidden="true" />
                <span>{strings.smartRelink.chooseScanFolder}</span>
              </button>
            </div>
          </div>
          <code className="truncate rounded-lg border border-line bg-input px-3 py-1.5 font-mono text-xs text-fg">
            {scanRoot ?? strings.smartRelink.usingWatchedFolders}
          </code>
        </div>

        <div className="koma-scroll flex min-h-40 flex-1 flex-col gap-2 overflow-y-auto rounded-xl border border-line bg-surface p-2.5">
          {preview.isPending ? (
            <p className="px-3 py-8 text-center text-xs text-fg-muted">
              {strings.smartRelink.scanning}
            </p>
          ) : candidates.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
              <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
              <p className="text-xs font-medium text-fg">
                {strings.smartRelink.noCandidatesTitle}
              </p>
              <p className="text-xs text-fg-muted">{strings.smartRelink.noCandidatesBody}</p>
            </div>
          ) : (
            candidates.map((candidate) => {
              const override = overrides[candidate.project_uid]
              const effectivePath = override
                ? override.path
                : (candidate.matched_path ?? "")
              const badgeKey: MatchBadgeKey | null = override
                ? override.path
                  ? override.manual
                    ? "manual"
                    : (candidate.match_kind ?? "manual")
                  : null
                : (candidate.match_kind ?? null)
              const allOptions = [
                ...(candidate.matched_path ? [candidate.matched_path] : []),
                ...candidate.alternatives,
              ]

              return (
                <div
                  key={candidate.project_uid}
                  className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-xs font-semibold text-fg">
                        {candidate.project_name}
                      </span>
                      <span className="shrink-0 rounded bg-input px-1.5 py-0.5 font-mono text-[10px] text-fg-secondary">
                        {candidate.project_prefix}
                      </span>
                      {badgeKey ? (
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${MATCH_BADGE_CLASS[badgeKey]}`}
                        >
                          {strings.smartRelink.matchKindLabels[badgeKey]}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {effectivePath ? (
                        <button
                          type="button"
                          onClick={() =>
                            setOverrides((prev) => ({
                              ...prev,
                              [candidate.project_uid]: { path: "", manual: false },
                            }))
                          }
                          className="h-7 rounded-md px-2 text-[11px] font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
                        >
                          {strings.smartRelink.clearMatch}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void handleBrowseCandidate(candidate.project_uid)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                      >
                        <FolderOpen className="size-3" aria-hidden="true" />
                        <span>{strings.smartRelink.browseFolder}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 text-[11px]">
                    <div className="flex items-baseline gap-2 text-fg-muted">
                      <span className="shrink-0 font-medium">
                        {strings.smartRelink.previousPathLabel}:
                      </span>
                      <code className="truncate font-mono">{candidate.previous_path}</code>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 font-medium text-fg-secondary">
                        {strings.smartRelink.matchedPathLabel}:
                      </span>
                      {effectivePath ? (
                        <code className="truncate font-mono text-fg">{effectivePath}</code>
                      ) : (
                        <span className="text-fg-muted">{strings.smartRelink.noMatchYet}</span>
                      )}
                    </div>
                    {allOptions.length > 1 ? (
                      <select
                        value={allOptions.includes(effectivePath) ? effectivePath : ""}
                        onChange={(event) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [candidate.project_uid]: {
                              path: event.target.value,
                              manual: false,
                            },
                          }))
                        }
                        className="mt-1 h-7 rounded-md border border-line bg-input px-2 font-mono text-[11px] text-fg"
                      >
                        {allOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                </div>
              )
            })
          )}
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={applyRelink.isPending}
            onClick={onClose}
            className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            {strings.actions.cancel}
          </button>
          <button
            type="button"
            disabled={pendingItems.length === 0 || applyRelink.isPending}
            onClick={() => void handleApply()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-40"
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            <span>
              {applyRelink.isPending
                ? strings.smartRelink.applying
                : strings.smartRelink.applyButton(pendingItems.length)}
            </span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}

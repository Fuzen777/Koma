import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, FolderOpen, FolderSearch, Link2 } from "lucide-react"
import { Button, Select } from "@fuzen/ui/react"
import { formatApiError, pickDirectory } from "../api"
import type { SmartRelinkMatchKind } from "../bindings/SmartRelinkMatchKind"
import { useApplySmartRelink, usePreviewSmartRelink } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { Dialog } from "./Dialog"
import { EmptyState } from "./EmptyState"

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
    <Dialog
      title={strings.smartRelink.modalTitle}
      subtitle={strings.smartRelink.modalSubtitle}
      size="lg"
      onClose={() => {
        if (!applyRelink.isPending) {
          onClose()
        }
      }}
      closeOnEscape={false}
      footer={
        <>
          <Button
            disabled={applyRelink.isPending}
            onClick={onClose}
            variant="boxless"
          >
            {strings.actions.cancel}
          </Button>
          <Button
            disabled={pendingItems.length === 0 || applyRelink.isPending}
            onClick={() => void handleApply()}
            variant="primary"
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            <span>
              {applyRelink.isPending
                ? strings.smartRelink.applying
                : strings.smartRelink.applyButton(pendingItems.length)}
            </span>
          </Button>
        </>
      }
    >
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
                  className="size-3.5 rounded border-line accent-accent-fill"
                />
                <span>{strings.smartRelink.onlyMissingLabel}</span>
              </label>
              {scanRoot ? (
                <Button
                  onClick={() => {
                    setScanRoot(null)
                    setOverrides({})
                  }}
                  size="sm"
                >
                  {strings.smartRelink.useWatchedFolders}
                </Button>
              ) : null}
              <Button
                onClick={() => void handleChooseScanFolder()}
                size="sm"
              >
                <FolderSearch className="size-3.5" aria-hidden="true" />
                <span>{strings.smartRelink.chooseScanFolder}</span>
              </Button>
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
            <EmptyState
              icon={CheckCircle2}
              title={strings.smartRelink.noCandidatesTitle}
              description={strings.smartRelink.noCandidatesBody}
            />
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
                      <span className="shrink-0 rounded bg-input px-1.5 py-0.5 font-mono text-[11px] text-fg-secondary">
                        {candidate.project_prefix}
                      </span>
                      {badgeKey ? (
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium ${MATCH_BADGE_CLASS[badgeKey]}`}
                        >
                          {strings.smartRelink.matchKindLabels[badgeKey]}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {effectivePath ? (
                        <Button
                          onClick={() =>
                            setOverrides((prev) => ({
                              ...prev,
                              [candidate.project_uid]: { path: "", manual: false },
                            }))
                          }
                          variant="ghost"
                          size="sm"
                        >
                          {strings.smartRelink.clearMatch}
                        </Button>
                      ) : null}
                      <Button
                        onClick={() => void handleBrowseCandidate(candidate.project_uid)}
                        size="sm"
                      >
                        <FolderOpen className="size-3" aria-hidden="true" />
                        <span>{strings.smartRelink.browseFolder}</span>
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 text-xs">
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
                      <Select
                        value={allOptions.includes(effectivePath) ? effectivePath : ""}
                        size="sm"
                        className="mt-1"
                        options={[
                          ...allOptions.map((option) => ({ value: option, label: option })),
                        ]}
                        onChange={(next) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [candidate.project_uid]: {
                              path: next,
                              manual: false,
                            },
                          }))}
                      />
                    ) : null}
                  </div>
                </div>
              )
            })
          )}
        </div>
    </Dialog>
  )
}

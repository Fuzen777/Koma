import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  GitMerge,
  RefreshCw,
  ScrollText,
  Search,
  Settings2,
  Shapes,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"
import type { ChangelogRelease } from "@fuzen/ui/core"
import { WhatsNewModal } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { ReleaseKind } from "../bindings/ReleaseKind"
import type { ReleaseRecord } from "../bindings/ReleaseRecord"
import type { TaskRecord } from "../bindings/TaskRecord"
import {
  buildPreviewReleases,
  buildRollupPrompt,
  groupChangelogTasks,
  isIncludedInChangelog,
  pickLatestSemver,
  suggestTargetVersion,
  type ChangelogRangeMode,
} from "../changelogView"
import { resolveChangelogPreviewIcon } from "../changelogIconResolver"
import { ChangelogIconGlyph, IconPicker } from "../components/IconPicker"
import { MarkdownEditor } from "../components/MarkdownEditor"
import { SegmentedControl } from "../components/SegmentedControl"
import { SubprojectBadge, SubprojectFilterSelect } from "../components/SubprojectControls"
import { TaskId, TaskReference } from "../components/TaskReference"
import { TypeBadge } from "../components/TypeBadge"
import {
  useChangelogPreview,
  useDiscardReleaseDraft,
  useProjectVersion,
  usePublishRelease,
  useReleaseWorkspace,
  useSaveReleaseDraft,
  useUpdatePublishedRelease,
  useUpdateTask,
} from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"
import { KOMA_APP_ICON_SVG } from "../whatsNew"

type ChangelogMode = "release-notes" | "dev-ledger"

interface ChangelogViewProps {
  project: ProjectSummary
  tasks: TaskRecord[]
  searchFocusTrigger?: number
  onSelectTask: (record: TaskRecord) => void
  onOpenProjectSettings: () => void
}

function InlineIconButton({
  icon,
  taskId,
  onSelect,
}: {
  icon: string | null | undefined
  taskId: string
  onSelect: (next: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const label = icon
    ? `${strings.changelog.iconLabel}: ${icon} (${taskId})`
    : `${strings.changelog.chooseIcon} (${taskId})`

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={icon ?? strings.changelog.chooseIcon}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex size-7 shrink-0 items-center justify-center rounded-md border transition-colors ${
          icon
            ? "border-line bg-input text-fg hover:border-line-strong"
            : "border-transparent bg-transparent text-fg-muted hover:border-line hover:bg-input hover:text-fg"
        }`}
      >
        {icon ? (
          <ChangelogIconGlyph name={icon} className="size-3.5" />
        ) : (
          <Shapes className="size-3.5" aria-hidden="true" />
        )}
      </button>
      {open ? (
        <IconPicker
          mode="changelog"
          selected={icon}
          anchorRef={triggerRef}
          onPick={(next) => {
            setOpen(false)
            onSelect(next)
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function InlineEntryInput({
  value,
  placeholder,
  onCommit,
}: {
  value: string
  placeholder: string
  onCommit: (next: string | null) => void
}) {
  const [draft, setDraft] = useState(value)
  const [synced, setSynced] = useState(value)
  if (synced !== value) {
    setSynced(value)
    setDraft(value)
  }

  const commit = () => {
    const trimmed = draft.trim()
    if (trimmed !== value.trim()) {
      onCommit(trimmed || null)
    }
  }

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
      aria-label={strings.changelog.entryLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur()
        } else if (event.key === "Escape") {
          event.stopPropagation()
          setDraft(value)
          event.currentTarget.blur()
        }
      }}
      className="h-7 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-xs text-fg placeholder:text-fg-muted transition-colors hover:border-line hover:bg-input focus:border-accent-border focus:bg-input focus:outline-none"
    />
  )
}

function kindLabel(kind: ReleaseKind): string {
  switch (kind) {
    case "patch":
      return strings.changelog.kindPatch
    case "minor":
      return strings.changelog.kindMinor
    case "major":
      return strings.changelog.kindMajor
  }
}

function PublishedReleaseCard({
  record,
  changelogPath,
  onPreview,
  onSave,
}: {
  record: ReleaseRecord
  changelogPath: string
  onPreview: (version: string, body: string, date: string | null) => void
  onSave: (version: string, markdown: string, updateFile: boolean) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState(record.markdown)
  const [synced, setSynced] = useState(record.markdown)
  const [saving, setSaving] = useState(false)
  if (synced !== record.markdown) {
    setSynced(record.markdown)
    setDraft(record.markdown)
  }

  const handleSave = async (updateFile: boolean) => {
    setSaving(true)
    try {
      await onSave(record.version, draft, updateFile)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          )}
          <span className="font-mono text-xs font-semibold text-fg">{record.version}</span>
          <span className="rounded border border-line bg-input px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
            {kindLabel(record.kind)}
          </span>
          {record.superseded_by ? (
            <span className="rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
              {strings.changelog.supersededBy(record.superseded_by)}
            </span>
          ) : null}
          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-fg-muted">
            {strings.changelog.tasksCountSuffix(record.source_task_ids.length)}
            {record.published_at ? ` · ${formatShortDate(record.published_at)}` : ""}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onPreview(record.version, draft, record.published_at ?? null)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          <Eye className="size-3" aria-hidden="true" />
          <span>{strings.changelog.previewWhatsNew}</span>
        </button>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-2 border-t border-line px-3 py-3">
          <MarkdownEditor
            preset="changelog"
            value={draft}
            onChange={setDraft}
            minHeight="clamp(130px, 20vh, 220px)"
            maxHeight="60vh"
            ariaLabel={strings.changelog.sectionBodyLabel}
            placeholder={strings.changelog.sectionBodyPlaceholder}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto font-mono text-[11px] text-fg-muted">{changelogPath}</span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="h-7 rounded-md border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              {strings.changelog.saveRecord}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="h-7 rounded-md bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
            >
              {strings.changelog.updateInFile}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Project-wide Changelog Tab: Release Notes curation, live `.tasks/ledger.md` mirror, persistent rollups, and `@fuzen/ui` live preview. */
export function ChangelogView({
  project,
  tasks,
  searchFocusTrigger = 0,
  onSelectTask,
  onOpenProjectSettings,
}: ChangelogViewProps) {
  const { pushToast } = useToast()
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [mode, setMode] = useState<ChangelogMode>("release-notes")
  const [rangeMode, setRangeMode] = useState<ChangelogRangeMode>("since-last-publish")
  const [sinceVersion, setSinceVersion] = useState("")
  const [sinceDate, setSinceDate] = useState("")
  const [search, setSearch] = useState("")
  const [subprojectFilter, setSubprojectFilter] = useState<string | null>(null)
  const [includeReview, setIncludeReview] = useState(false)
  const [showMissingEntry, setShowMissingEntry] = useState(false)

  const [targetVersionInput, setTargetVersionInput] = useState("")
  const [kindOverride, setKindOverride] = useState<ReleaseKind | null>(null)
  const [draftBody, setDraftBody] = useState("")
  const [draftDirty, setDraftDirty] = useState(false)
  const [syncedWsKey, setSyncedWsKey] = useState("")
  const [confirmRefresh, setConfirmRefresh] = useState(false)
  const [confirmCollapse, setConfirmCollapse] = useState(false)
  const [previewState, setPreviewState] = useState<{
    version: string
    releases: ChangelogRelease[]
  } | null>(null)

  const hasVersionSource = Boolean(project.config.version_source)
  const { data: currentVersion = null } = useProjectVersion(project.uid, hasVersionSource)
  const lastPublishAt =
    project.config.changelog_publishes?.at(-1)?.published_at ?? null

  const { data: workspace } = useReleaseWorkspace(
    project.uid,
    targetVersionInput.trim() || null,
    kindOverride,
  )
  const { data: ledgerPreview } = useChangelogPreview(project.uid, {
    view: "ledger",
    all_history: true,
    subproject: subprojectFilter ?? undefined,
  })

  const updateTask = useUpdateTask()
  const saveDraftMutation = useSaveReleaseDraft()
  const discardDraftMutation = useDiscardReleaseDraft()
  const publishReleaseMutation = usePublishRelease()
  const updatePublishedMutation = useUpdatePublishedRelease()

  useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchRef.current?.focus()
    }
  }, [searchFocusTrigger])

  // Seed editor text from persisted draft or workspace seeded Markdown without clobbering unsaved edits.
  const wsSeedSource = workspace?.draft?.markdown ?? workspace?.seeded_markdown ?? ""
  const wsVersionKey = `${workspace?.target_version ?? ""}:${workspace?.draft?.updated_at ?? ""}:${wsSeedSource}`
  if (workspace && !draftDirty && syncedWsKey !== wsVersionKey) {
    setSyncedWsKey(wsVersionKey)
    setDraftBody(wsSeedSource)
  }

  const effectiveKind: ReleaseKind = kindOverride ?? workspace?.kind ?? "patch"
  const changelogPath = workspace?.changelog_path ?? project.config.changelog_path ?? "CHANGELOG.md"
  const collapsibleSections = workspace?.collapsible_patch_sections ?? []
  const clusters = useMemo(() => workspace?.clusters ?? [], [workspace?.clusters])
  const publishedRecords = useMemo(() => workspace?.published ?? [], [workspace?.published])
  const latestPublishedVersion = useMemo(
    () =>
      pickLatestSemver([
        ...publishedRecords.map((r) => r.version),
        ...(project.config.changelog_publishes ?? []).map((p) => p.version),
      ]),
    [publishedRecords, project.config.changelog_publishes],
  )
  const suggestedVersion =
    workspace && (!kindOverride || workspace.kind === kindOverride)
      ? workspace.target_version
      : (suggestTargetVersion(currentVersion, latestPublishedVersion, effectiveKind) ??
        workspace?.target_version ??
        currentVersion ??
        "Unreleased")
  const effectiveTargetVersion = targetVersionInput.trim() || suggestedVersion

  const groups = useMemo(
    () =>
      groupChangelogTasks({
        tasks,
        config: project.config,
        currentVersion,
        lastPublishAt,
        mode,
        rangeMode,
        sinceVersion,
        sinceDate,
        search,
        subprojectFilter,
        includeReview,
        showMissingEntry,
      }),
    [
      tasks,
      project.config,
      currentVersion,
      lastPublishAt,
      mode,
      rangeMode,
      sinceVersion,
      sinceDate,
      search,
      subprojectFilter,
      includeReview,
      showMissingEntry,
    ],
  )

  const clusterByTaskId = useMemo(() => {
    const map = new Map<string, string>()
    for (const cluster of clusters) {
      for (const taskId of cluster.task_ids) {
        map.set(taskId.toLowerCase(), cluster.label)
      }
    }
    return map
  }, [clusters])

  const patchTaskEntry = (record: TaskRecord, entry: string | null) => {
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { changelog_entry: entry },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  const patchTaskIcon = (record: TaskRecord, icon: string | null) => {
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { changelog_icon: icon },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  const toggleTaskIncluded = (record: TaskRecord, included: boolean) => {
    void updateTask
      .mutateAsync({
        idOrAlias: record.task.id,
        projectUid: project.uid,
        input: { include_in_changelog: included },
      })
      .catch((error) => {
        pushToast({
          tone: "error",
          title: strings.task.updateFailed,
          message: formatApiError(error),
        })
      })
  }

  const copyText = async (text: string, title: string) => {
    try {
      await navigator.clipboard.writeText(text)
      pushToast({ tone: "success", title })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const openWhatsNewPreview = (version: string, body: string, date: string | null = null) => {
    setPreviewState({
      version,
      releases: buildPreviewReleases(version, body, date),
    })
  }

  const handleSaveDraft = async () => {
    try {
      await saveDraftMutation.mutateAsync({
        projectUid: project.uid,
        input: {
          version: effectiveTargetVersion,
          kind: effectiveKind,
          markdown: draftBody,
          source_task_ids: workspace?.unreleased_tasks.map((t) => t.id),
        },
      })
      setDraftDirty(false)
      pushToast({ tone: "success", title: strings.changelog.draftSaved })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleDiscardDraft = async () => {
    try {
      await discardDraftMutation.mutateAsync(project.uid)
      setDraftDirty(false)
      setSyncedWsKey("")
      setConfirmRefresh(false)
      pushToast({ tone: "info", title: strings.changelog.draftDiscarded })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleRefreshFromTasks = () => {
    if ((draftDirty || Boolean(workspace?.draft)) && !confirmRefresh) {
      setConfirmRefresh(true)
      return
    }
    setDraftBody(workspace?.seeded_markdown ?? "")
    setDraftDirty(true)
    setConfirmRefresh(false)
  }

  const handlePublish = async () => {
    if (collapsibleSections.length > 0 && !confirmCollapse) {
      setConfirmCollapse(true)
      return
    }
    setConfirmCollapse(false)
    try {
      const result = await publishReleaseMutation.mutateAsync({
        projectUid: project.uid,
        input: {
          version: effectiveTargetVersion,
          kind: effectiveKind,
          markdown: draftBody,
          source_task_ids: workspace?.unreleased_tasks.map((t) => t.id),
        },
      })
      setDraftDirty(false)
      setSyncedWsKey("")
      pushToast({
        tone: "success",
        title: strings.changelog.publishedTitle,
        message: result.wrote_changelog
          ? `${result.release.version} → ${result.changelog_path}`
          : strings.changelog.publishedSilentBody,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleUpdatePublished = async (
    version: string,
    markdown: string,
    updateFile: boolean,
  ) => {
    try {
      const result = await updatePublishedMutation.mutateAsync({
        projectUid: project.uid,
        input: { version, markdown, update_changelog_file: updateFile },
      })
      pushToast({
        tone: "success",
        title: strings.changelog.recordSavedTitle,
        message: result.wrote_changelog
          ? `${result.release.version} → ${result.changelog_path}`
          : result.release.version,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.changelog.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const hasSubprojects = (project.config.subprojects?.length ?? 0) > 0
  const today = new Date().toISOString().slice(0, 10)
  const fullPreviewMarkdown = draftBody.trim()
    ? `## ${effectiveTargetVersion} - ${today}\n\n${draftBody.trim()}\n`
    : ""

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label={strings.changelog.settingsHeading}
          value={mode}
          onChange={setMode}
          options={[
            { value: "release-notes", label: strings.changelog.releaseNotesView },
            { value: "dev-ledger", label: strings.changelog.devLedgerView },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="text"
              value={search}
              placeholder={strings.changelog.searchPlaceholder}
              aria-label={strings.changelog.searchPlaceholder}
              onChange={(event) => setSearch(event.target.value)}
              className="h-8 w-52 rounded-lg border border-line bg-input pr-7 pl-8 text-xs text-fg placeholder:text-fg-muted"
            />
            {search ? (
              <button
                type="button"
                aria-label={strings.actions.clearFilters}
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-fg-muted hover:text-fg"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {hasSubprojects ? (
            <SubprojectFilterSelect
              projectUid={project.uid}
              config={project.config}
              value={subprojectFilter}
              onChange={setSubprojectFilter}
            />
          ) : null}

          {mode === "dev-ledger" ? (
            <button
              type="button"
              disabled={!ledgerPreview?.markdown}
              onClick={() =>
                void copyText(ledgerPreview?.markdown ?? "", strings.changelog.ledgerCopied)
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              <span>{strings.changelog.copyLedger}</span>
            </button>
          ) : null}
        </div>
      </div>

      {!hasVersionSource ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-soft px-3.5 py-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-fg">{strings.changelog.inactiveTitle}</p>
              <p className="text-xs text-fg-secondary">{strings.changelog.inactiveBody}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenProjectSettings}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong"
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
            <span>{strings.changelog.openProjectSettings}</span>
          </button>
        </div>
      ) : null}

      {mode === "dev-ledger" ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs text-fg-secondary">
            <ScrollText className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
            <span>{strings.changelog.ledgerBanner}</span>
          </div>

          {groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-12 text-center">
              <ScrollText className="mb-2 size-7 text-fg-muted" aria-hidden="true" />
              <p className="text-sm font-semibold text-fg">{strings.changelog.emptyLedgerTitle}</p>
              <p className="mt-1 max-w-md text-xs text-fg-muted">
                {strings.changelog.emptyLedgerBody}
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.version} className="rounded-xl border border-line bg-surface">
                <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono text-sm font-semibold text-fg">{group.version}</h2>
                    {group.date ? (
                      <span className="tabular-nums text-xs text-fg-muted">{group.date}</span>
                    ) : null}
                  </div>
                  <span className="tabular-nums text-xs text-fg-muted">
                    {strings.changelog.tasksCountSuffix(group.count)}
                  </span>
                </header>
                <div className="flex flex-col gap-3 p-4">
                  {group.categories.map((cat) => (
                    <div key={cat.key} className="flex flex-col gap-1.5">
                      <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                        {cat.heading}
                      </h3>
                      <ul className="flex flex-col gap-1">
                        {cat.tasks.map((rec) => {
                          const rawEntry = (rec.task.changelog_entry ?? "").trim()
                          const isInternal = !isIncludedInChangelog(rec) || rawEntry.length === 0
                          return (
                            <li
                              key={rec.internal_uid}
                              className="flex flex-wrap items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-input/60"
                            >
                              <TaskReference
                                as="button"
                                taskId={rec.task.id}
                                projectUid={project.uid}
                                record={rec}
                                onClick={() => onSelectTask(rec)}
                                className="shrink-0 font-mono font-medium text-accent hover:text-accent-hover"
                              >
                                <TaskId id={rec.task.id} />
                              </TaskReference>
                              <TypeBadge typeId={rec.task.type} projectConfig={project.config} />
                              <SubprojectBadge
                                projectUid={project.uid}
                                config={project.config}
                                subprojectId={rec.task.subproject}
                              />
                              <span className="min-w-0 flex-1 text-fg">
                                {rawEntry || rec.task.title}
                              </span>
                              {isInternal ? (
                                <span className="rounded border border-line bg-input px-1.5 py-0.5 text-[10px] font-medium text-fg-muted">
                                  {strings.changelog.internalBadge}
                                </span>
                              ) : null}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)]">
          {/* Left column: range filters, merge cluster hints, and inline-editable task entries */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5">
              <label className="flex items-center gap-1.5 text-xs text-fg-secondary">
                <span>{strings.changelog.rangeLabel}</span>
                <select
                  value={rangeMode}
                  onChange={(event) => setRangeMode(event.target.value as ChangelogRangeMode)}
                  className="h-7 rounded-md border border-line bg-input px-2 text-xs text-fg"
                >
                  <option value="since-last-publish">{strings.changelog.sinceLastPublish}</option>
                  <option value="since-version">{strings.changelog.sinceVersion}</option>
                  <option value="since-date">{strings.changelog.sinceDate}</option>
                  <option value="all">{strings.changelog.allHistory}</option>
                </select>
              </label>

              {rangeMode === "since-version" ? (
                <input
                  type="text"
                  value={sinceVersion}
                  placeholder={strings.changelog.sinceVersionPlaceholder}
                  onChange={(event) => setSinceVersion(event.target.value)}
                  className="h-7 w-28 rounded-md border border-line bg-input px-2 font-mono text-xs text-fg placeholder:text-fg-muted"
                />
              ) : rangeMode === "since-date" ? (
                <input
                  type="date"
                  value={sinceDate}
                  onChange={(event) => setSinceDate(event.target.value)}
                  className="h-7 rounded-md border border-line bg-input px-2 text-xs text-fg"
                />
              ) : null}

              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={includeReview}
                  onChange={(event) => setIncludeReview(event.target.checked)}
                  className="accent-accent"
                />
                <span>{strings.changelog.includeReview}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={showMissingEntry}
                  onChange={(event) => setShowMissingEntry(event.target.checked)}
                  className="accent-accent"
                />
                <span>{strings.changelog.showMissingEntry}</span>
              </label>
            </div>

            {clusters.length > 0 ? (
              <section className="flex flex-col gap-2 rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <GitMerge className="size-3.5" aria-hidden="true" />
                  <span>{strings.changelog.clustersHeading}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {clusters.map((cluster) => (
                    <div
                      key={cluster.id}
                      className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[11px]"
                    >
                      <span className="font-medium text-fg">{cluster.label}</span>
                      <span className="text-fg-muted">· {cluster.reason}</span>
                      <span className="font-mono text-fg-secondary">
                        ({cluster.task_ids.join(", ")})
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {groups.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-12 text-center">
                <ScrollText className="mb-2 size-7 text-fg-muted" aria-hidden="true" />
                <p className="text-sm font-semibold text-fg">{strings.changelog.emptyTitle}</p>
                <p className="mt-1 max-w-md text-xs text-fg-muted">
                  {strings.changelog.emptyBody}
                </p>
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.version} className="rounded-xl border border-line bg-surface">
                  <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <h2 className="font-mono text-sm font-semibold text-fg">{group.version}</h2>
                      {group.date ? (
                        <span className="tabular-nums text-xs text-fg-muted">{group.date}</span>
                      ) : null}
                    </div>
                    <span className="tabular-nums text-xs text-fg-muted">
                      {strings.changelog.tasksCountSuffix(group.count)}
                    </span>
                  </header>
                  <div className="flex flex-col gap-3 p-4">
                    {group.categories.map((cat) => (
                      <div key={cat.key} className="flex flex-col gap-1.5">
                        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
                          {cat.heading}
                        </h3>
                        <ul className="flex flex-col gap-1">
                          {cat.tasks.map((rec) => {
                            const hasEntry = (rec.task.changelog_entry ?? "").trim().length > 0
                            const included = isIncludedInChangelog(rec)
                            const clusterLabel = clusterByTaskId.get(rec.task.id.toLowerCase())
                            return (
                              <li
                                key={rec.internal_uid}
                                className="flex items-center gap-2 rounded-md border border-transparent px-2 py-1 hover:border-line hover:bg-input/40"
                              >
                                {hasEntry && rec.status_group === "done" ? (
                                  <input
                                    type="checkbox"
                                    checked={included}
                                    aria-label={`${strings.changelog.includeInChangelogLabel} ${rec.task.id}`}
                                    onChange={(event) =>
                                      toggleTaskIncluded(rec, event.target.checked)
                                    }
                                    className="shrink-0 accent-accent"
                                  />
                                ) : (
                                  <span className="w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <TaskReference
                                  as="button"
                                  taskId={rec.task.id}
                                  projectUid={project.uid}
                                  record={rec}
                                  onClick={() => onSelectTask(rec)}
                                  className="shrink-0 font-mono text-xs font-medium text-accent hover:text-accent-hover"
                                >
                                  <TaskId id={rec.task.id} />
                                </TaskReference>
                                {rec.status_group === "review" ? (
                                  <span className="shrink-0 rounded border border-warning-border bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                                    {strings.changelog.reviewBadge}
                                  </span>
                                ) : null}
                                <SubprojectBadge
                                  projectUid={project.uid}
                                  config={project.config}
                                  subprojectId={rec.task.subproject}
                                />
                                {clusterLabel ? (
                                  <span className="shrink-0 rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                                    {clusterLabel}
                                  </span>
                                ) : null}
                                <InlineIconButton
                                  icon={rec.task.changelog_icon}
                                  taskId={rec.task.id}
                                  onSelect={(next) => patchTaskIcon(rec, next)}
                                />
                                <InlineEntryInput
                                  value={rec.task.changelog_entry ?? ""}
                                  placeholder={strings.changelog.missingEntryPlaceholder}
                                  onCommit={(next) => patchTaskEntry(rec, next)}
                                />
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>

          {/* Right column: persistent release rollup editor + published release history */}
          <div className="flex min-w-0 flex-col gap-4">
            <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-fg">{strings.changelog.draftHeading}</h2>
                <span className="font-mono text-[11px] text-fg-muted">{changelogPath}</span>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-fg-secondary">
                    {strings.changelog.targetVersionLabel}
                  </span>
                  <input
                    type="text"
                    value={targetVersionInput}
                    placeholder={
                      suggestedVersion !== "Unreleased" ? suggestedVersion : (currentVersion ?? "0.1.0")
                    }
                    onChange={(event) => {
                      setTargetVersionInput(event.target.value)
                      setConfirmCollapse(false)
                    }}
                    className="h-8 w-28 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg placeholder:text-fg-muted"
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-fg-secondary">
                    {strings.changelog.releaseKindLabel}
                  </span>
                  <SegmentedControl
                    label={strings.changelog.releaseKindLabel}
                    value={effectiveKind}
                    onChange={(next) => {
                      setKindOverride(next)
                      setConfirmCollapse(false)
                    }}
                    options={[
                      { value: "patch", label: strings.changelog.kindPatch },
                      { value: "minor", label: strings.changelog.kindMinor },
                      { value: "major", label: strings.changelog.kindMajor },
                    ]}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      buildRollupPrompt({
                        projectName: project.name,
                        projectPrefix: project.prefix,
                        targetVersion: effectiveTargetVersion,
                        kind: effectiveKind,
                        unreleasedTasks: workspace?.unreleased_tasks ?? [],
                        clusters,
                        collapsiblePatchSections: collapsibleSections,
                      }),
                      strings.changelog.rollupPromptCopied,
                    )
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  <span>{strings.changelog.copyRollupPrompt}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRefreshFromTasks}
                  className={
                    confirmRefresh
                      ? "inline-flex h-7 items-center gap-1 rounded-md border border-warning-border bg-warning-soft px-2 text-[11px] font-medium text-warning"
                      : "inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  }
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  <span>
                    {confirmRefresh
                      ? strings.changelog.confirmRefresh
                      : strings.changelog.refreshFromTasks}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!fullPreviewMarkdown}
                  onClick={() => void copyText(fullPreviewMarkdown, strings.changelog.copied)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
                >
                  <Copy className="size-3" aria-hidden="true" />
                  <span>{strings.changelog.copy}</span>
                </button>

                <button
                  type="button"
                  disabled={!draftBody.trim()}
                  onClick={() => openWhatsNewPreview(effectiveTargetVersion, draftBody)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
                >
                  <Eye className="size-3" aria-hidden="true" />
                  <span>{strings.changelog.previewWhatsNew}</span>
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-fg-secondary">
                  {strings.changelog.sectionBodyLabel}
                </span>
                <MarkdownEditor
                  preset="changelog"
                  value={draftBody}
                  minHeight="clamp(180px, 28vh, 300px)"
                  maxHeight="60vh"
                  ariaLabel={strings.changelog.sectionBodyLabel}
                  placeholder={strings.changelog.sectionBodyPlaceholder}
                  onChange={(nextValue) => {
                    setDraftBody(nextValue)
                    setDraftDirty(true)
                    setConfirmRefresh(false)
                    setConfirmCollapse(false)
                  }}
                />
                <span className="text-[11px] text-fg-muted">{strings.changelog.sectionBodyHint}</span>
              </div>

              {collapsibleSections.length > 0 ? (
                <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs">
                  <AlertTriangle
                    className="mt-0.5 size-3.5 shrink-0 text-warning"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-fg">
                      {strings.changelog.collapseWarningTitle}
                    </p>
                    <p className="text-fg-secondary">
                      {strings.changelog.collapseWarningBody(collapsibleSections, changelogPath)}
                    </p>
                  </div>
                </div>
              ) : effectiveKind === "patch" && !draftBody.trim() ? (
                <p className="rounded-lg border border-line bg-input/60 px-3 py-2 text-[11px] text-fg-muted">
                  {strings.changelog.internalPatchHint}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2">
                {workspace?.draft ? (
                  <button
                    type="button"
                    disabled={discardDraftMutation.isPending}
                    onClick={() => void handleDiscardDraft()}
                    className="mr-auto inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-danger-border hover:text-danger disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>{strings.changelog.discardDraft}</span>
                  </button>
                ) : null}

                {confirmCollapse ? (
                  <button
                    type="button"
                    onClick={() => setConfirmCollapse(false)}
                    className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary hover:text-fg"
                  >
                    {strings.changelog.cancel}
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={saveDraftMutation.isPending}
                  onClick={() => void handleSaveDraft()}
                  className="h-8 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
                >
                  {strings.changelog.saveDraft}
                </button>

                <button
                  type="button"
                  disabled={publishReleaseMutation.isPending}
                  onClick={() => void handlePublish()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
                >
                  <Check className="size-3.5" aria-hidden="true" />
                  <span>
                    {confirmCollapse
                      ? strings.changelog.confirmCollapsePublish
                      : strings.changelog.publishRelease}
                  </span>
                </button>
              </div>
            </section>

            <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
              <h2 className="text-sm font-semibold text-fg">{strings.changelog.publishedHeading}</h2>
              {publishedRecords.length === 0 ? (
                <p className="text-xs text-fg-muted">{strings.changelog.noPublishedYet}</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {publishedRecords.map((record) => (
                    <PublishedReleaseCard
                      key={record.version}
                      record={record}
                      changelogPath={changelogPath}
                      onPreview={openWhatsNewPreview}
                      onSave={handleUpdatePublished}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <WhatsNewModal
        open={previewState !== null}
        mode="post-update"
        appName={project.name}
        appIcon={KOMA_APP_ICON_SVG}
        currentVersion={previewState?.version ?? ""}
        previousVersion={null}
        releases={previewState?.releases ?? []}
        resolveIcon={resolveChangelogPreviewIcon}
        manageTooltips={false}
        onClose={() => setPreviewState(null)}
      />
    </div>
  )
}

import { useEffect, useState } from "react"
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardCopy,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react"
import { formatApiError, pickDirectory } from "../api"
import type { AppSettings } from "../bindings/AppSettings"
import type { BackdropMode } from "../bindings/BackdropMode"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { Template } from "../bindings/Template"
import { SortableProjectList } from "../components/SortableProjects"
import {
  useAddWatchedRoot,
  useAppMeta,
  useInitProject,
  usePinProject,
  useRemoveProject,
  useSaveSettings,
  useScanWatchedRoots,
  useSettings,
  useUpdateProjectConfig,
} from "../queries"
import {
  NEW_TASK_SHORTCUT_OPTIONS,
  normalizeNewTaskShortcut,
  type NewTaskShortcutId,
} from "../shortcuts"
import { strings } from "../strings"
import {
  MAX_CARD_TITLE_LINES,
  MIN_CARD_TITLE_LINES,
  QUICK_WIN_LABEL,
  clampCardTitleLines,
} from "../taskUtils"
import { useToast } from "../toast"
import { useSortableProject } from "../useSortableProject"

interface SettingsViewProps {
  projects: ProjectSummary[]
  activeProjectUid: string | null
  onSelectProject: (uid: string) => void
  onReorderProjects: (activeUid: string, overUid: string) => void
}

function TrackedProjectRow({
  project,
  confirming,
  onSelect,
  onUnregister,
  onCancelUnregister,
}: {
  project: ProjectSummary
  confirming: boolean
  onSelect: () => void
  onUnregister: () => void
  onCancelUnregister: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableProject(project.uid)
  return (
    <div
      {...rowProps}
      className={`relative flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface py-2 pr-3 pl-1.5 ${
        isDragging ? "shadow-lg" : ""
      }`}
    >
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${project.name}`}
        title={strings.projectOrder.dragHandle}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="text-xs font-medium text-fg hover:underline">{project.name}</span>
        <span className="rounded bg-input px-1.5 py-0.5 font-mono text-[10px] text-fg-secondary">
          {project.prefix}
        </span>
        <span className="truncate font-mono text-[11px] text-fg-muted">{project.path}</span>
      </button>
      <button
        type="button"
        onClick={onUnregister}
        onBlur={onCancelUnregister}
        className={`h-6 rounded border px-2 text-[11px] font-medium transition-colors ${
          confirming
            ? "border-danger-border bg-danger-fill text-on-danger"
            : "border-line bg-input text-fg-muted hover:border-danger-border hover:text-danger"
        }`}
      >
        {confirming ? strings.settings.confirmUnregister : strings.settings.unregisterProject}
      </button>
    </div>
  )
}

const BACKDROP_MODES: readonly BackdropMode[] = ["mica", "acrylic", "off"]

const STATUS_GROUPS: ReadonlyArray<StatusGroup> = [
  "triage",
  "pending",
  "active",
  "review",
  "done",
  "parked",
]

const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      koma: {
        command: "koma",
        args: ["mcp"],
      },
    },
  },
  null,
  2,
)

const AGENTS_SNIPPET = [
  "## Issue Tracking (Koma)",
  "",
  "- Run `koma prime` (or `koma ready --json`) to inspect unblocked work.",
  "- Use the `koma` MCP server (`koma mcp`) for structured updates and comments.",
  "- Log implementation notes with `koma_add_comment` (`author_type: \"agent\"`) instead of overwriting descriptions.",
  "- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.",
].join("\n")

function slugifyId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `item-${Date.now()}`
  )
}

function CopyableCodeBlock({ title, content }: { title: string; content: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const handleCopy = () => {
    void navigator.clipboard?.writeText(content).then(() => setCopied(true))
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-fg-secondary">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="size-3.5" aria-hidden="true" />
          )}
          <span>
            {copied ? strings.settings.copiedSnippet : strings.settings.copySnippet}
          </span>
        </button>
      </div>
      <pre className="koma-scroll overflow-x-auto font-mono text-[11px] leading-relaxed text-fg-secondary">
        {content}
      </pre>
    </div>
  )
}

function ProjectConfigEditor({
  project,
  globalTemplates,
}: {
  project: ProjectSummary
  globalTemplates: ReadonlyArray<Template>
}) {
  const [draft, setDraft] = useState<ProjectConfig>(() => structuredClone(project.config))
  const [newStatusLabel, setNewStatusLabel] = useState("")
  const [newStatusGroup, setNewStatusGroup] = useState<StatusGroup>("pending")
  const [newTypeLabel, setNewTypeLabel] = useState("")
  const [newLabelName, setNewLabelName] = useState("")

  const updateConfig = useUpdateProjectConfig()
  const { pushToast } = useToast()

  const isDirty = JSON.stringify(draft) !== JSON.stringify(project.config)

  const mergedTemplates = [...globalTemplates, ...draft.templates]

  const moveStatus = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= draft.statuses.length) {
      return
    }
    const nextStatuses = [...draft.statuses]
    const [moved] = nextStatuses.splice(index, 1)
    nextStatuses.splice(nextIdx, 0, moved)
    setDraft((prev) => ({
      ...prev,
      statuses: nextStatuses.map((s, order) => ({ ...s, order })),
    }))
  }

  const handleAddStatus = () => {
    const label = newStatusLabel.trim()
    if (!label) {
      return
    }
    const id = slugifyId(label)
    if (draft.statuses.some((s) => s.id.toLowerCase() === id)) {
      return
    }
    setDraft((prev) => ({
      ...prev,
      statuses: [
        ...prev.statuses,
        {
          id,
          label,
          group: newStatusGroup,
          visible_on_board: newStatusGroup !== "parked",
          order: prev.statuses.length,
        },
      ],
    }))
    setNewStatusLabel("")
  }

  const handleAddType = () => {
    const label = newTypeLabel.trim()
    if (!label) {
      return
    }
    const id = slugifyId(label)
    if (draft.types.some((t) => t.id.toLowerCase() === id)) {
      return
    }
    setDraft((prev) => ({
      ...prev,
      types: [...prev.types, { id, label }],
    }))
    setNewTypeLabel("")
  }

  const handleAddLabel = () => {
    const label = newLabelName.trim()
    if (!label) {
      return
    }
    const id = slugifyId(label)
    if (draft.labels.some((l) => l.id.toLowerCase() === id)) {
      return
    }
    setDraft((prev) => ({
      ...prev,
      labels: [...prev.labels, { id, label }],
    }))
    setNewLabelName("")
  }

  const handleSave = async () => {
    try {
      const normalizedConfig: ProjectConfig = {
        ...draft,
        statuses: draft.statuses.map((s, order) => ({ ...s, order })),
      }
      await updateConfig.mutateAsync({
        projectUid: project.uid,
        config: normalizedConfig,
      })
      pushToast({
        tone: "success",
        title: strings.settings.projectConfigSavedTitle,
        message: normalizedConfig.name,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.projectConfigSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-5 border-t border-line pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectNameLabel}
          </span>
          <input
            type="text"
            value={draft.name}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, name: event.target.value }))
            }
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectPrefixLabel}
          </span>
          <input
            type="text"
            value={draft.prefix}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, prefix: event.target.value.trim() }))
            }
            className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.defaultTemplateLabel}
          </span>
          <select
            value={draft.default_template ?? ""}
            onChange={(event) =>
              setDraft((prev) => ({
                ...prev,
                default_template: event.target.value || null,
              }))
            }
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          >
            <option value="">{strings.settings.noDefaultTemplate}</option>
            {mergedTemplates.map((tmpl) => (
              <option key={tmpl.id} value={tmpl.id}>
                {tmpl.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.settings.statusesHeading}
        </h3>
        <div className="flex flex-col gap-1.5">
          {draft.statuses.map((st, idx) => (
            <div
              key={st.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2"
            >
              <span className="w-28 truncate font-mono text-[11px] text-fg-muted">{st.id}</span>
              <input
                type="text"
                aria-label={strings.settings.statusLabelHeader}
                value={st.label}
                onChange={(event) => {
                  const val = event.target.value
                  setDraft((prev) => ({
                    ...prev,
                    statuses: prev.statuses.map((row, i) =>
                      i === idx ? { ...row, label: val } : row,
                    ),
                  }))
                }}
                className="h-7 min-w-28 flex-1 rounded border border-line bg-input px-2 text-xs text-fg"
              />
              <select
                aria-label={strings.settings.statusGroupHeader}
                value={st.group}
                onChange={(event) => {
                  const group = event.target.value as StatusGroup
                  setDraft((prev) => ({
                    ...prev,
                    statuses: prev.statuses.map((row, i) =>
                      i === idx ? { ...row, group } : row,
                    ),
                  }))
                }}
                className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
              >
                {STATUS_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
                <input
                  type="checkbox"
                  checked={st.visible_on_board}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setDraft((prev) => ({
                      ...prev,
                      statuses: prev.statuses.map((row, i) =>
                        i === idx ? { ...row, visible_on_board: checked } : row,
                      ),
                    }))
                  }}
                />
                <span>{strings.settings.statusBoardHeader}</span>
              </label>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  aria-label={strings.settings.moveUp}
                  title={strings.settings.moveUp}
                  onClick={() => moveStatus(idx, -1)}
                  className="flex size-6 items-center justify-center rounded border border-line bg-input text-fg-muted hover:text-fg disabled:opacity-40"
                >
                  <ArrowUp className="size-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={idx === draft.statuses.length - 1}
                  aria-label={strings.settings.moveDown}
                  title={strings.settings.moveDown}
                  onClick={() => moveStatus(idx, 1)}
                  className="flex size-6 items-center justify-center rounded border border-line bg-input text-fg-muted hover:text-fg disabled:opacity-40"
                >
                  <ArrowDown className="size-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={draft.statuses.length <= 1}
                  aria-label={strings.settings.removeFolder}
                  title={strings.settings.removeFolder}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      statuses: prev.statuses.filter((_, i) => i !== idx),
                    }))
                  }
                  className="flex size-6 items-center justify-center rounded border border-line bg-input text-fg-muted hover:border-danger-border hover:text-danger disabled:opacity-40"
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="text"
            value={newStatusLabel}
            onChange={(event) => setNewStatusLabel(event.target.value)}
            placeholder={strings.settings.newStatusPlaceholder}
            className="h-7 w-44 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
          />
          <select
            value={newStatusGroup}
            onChange={(event) => setNewStatusGroup(event.target.value as StatusGroup)}
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
          >
            {STATUS_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!newStatusLabel.trim()}
            onClick={handleAddStatus}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
          >
            <Plus className="size-3" aria-hidden="true" />
            <span>{strings.settings.addStatus}</span>
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
            {strings.settings.typesHeading}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {draft.types.map((item, idx) => (
              <span
                key={item.id}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs text-fg"
              >
                <span>{item.label}</span>
                {draft.types.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`${strings.settings.removeFolder} ${item.label}`}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        types: prev.types.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-fg-muted hover:text-danger"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newTypeLabel}
              onChange={(event) => setNewTypeLabel(event.target.value)}
              placeholder={strings.settings.newTypePlaceholder}
              className="h-7 flex-1 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
            />
            <button
              type="button"
              disabled={!newTypeLabel.trim()}
              onClick={handleAddType}
              className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.settings.addType}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
            {strings.settings.labelsHeading}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {draft.labels.map((label, idx) => (
              <span
                key={label.id}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs text-fg"
              >
                <span>{label.label}</span>
                {label.id.toLowerCase() !== QUICK_WIN_LABEL ? (
                  <button
                    type="button"
                    aria-label={`${strings.settings.removeFolder} ${label.label}`}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        labels: prev.labels.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-fg-muted hover:text-danger"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newLabelName}
              onChange={(event) => setNewLabelName(event.target.value)}
              placeholder={strings.settings.newLabelPlaceholder}
              className="h-7 flex-1 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
            />
            <button
              type="button"
              disabled={!newLabelName.trim()}
              onClick={handleAddLabel}
              className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-40"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.settings.addLabel}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={!isDirty}
          onClick={() => setDraft(structuredClone(project.config))}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>{strings.actions.discard}</span>
        </button>
        <button
          type="button"
          disabled={!isDirty || updateConfig.isPending}
          onClick={() => void handleSave()}
          className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
        >
          {strings.settings.saveProjectConfig}
        </button>
      </div>
    </div>
  )
}

interface SettingNumberFieldProps {
  label: string
  hint: string
  value: number
  min: number
  max: number
  onCommit: (value: number) => void
}

/** Number preference that saves when the field loses focus or Enter is pressed. */
function SettingNumberField({
  label,
  hint,
  value,
  min,
  max,
  onCommit,
}: SettingNumberFieldProps) {
  const [draft, setDraft] = useState(String(value))
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(String(value))
  }

  const commit = () => {
    const parsed = Number(draft)
    const next = Number.isFinite(parsed)
      ? Math.min(max, Math.max(min, Math.round(parsed)))
      : value
    setDraft(String(next))
    if (next !== value) {
      onCommit(next)
    }
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit()
          }
        }}
        className="tabular-nums h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
      />
      <span className="text-[11px] text-fg-muted">{hint}</span>
    </label>
  )
}

interface SettingTextFieldProps {
  label: string
  hint: string
  value: string
  placeholder?: string
  onCommit: (value: string) => void
}

/** Text preference that saves, trimmed, when the field loses focus or Enter is pressed. */
function SettingTextField({ label, hint, value, placeholder, onCommit }: SettingTextFieldProps) {
  const [draft, setDraft] = useState(value)
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(value)
  }

  const commit = () => {
    const next = draft.trim()
    setDraft(next)
    if (next !== value) {
      onCommit(next)
    }
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit()
          }
        }}
        className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
      />
      <span className="text-[11px] text-fg-muted">{hint}</span>
    </label>
  )
}

function PreferencesCard({ settings }: { settings: AppSettings }) {
  const newTaskShortcut = normalizeNewTaskShortcut(settings.new_task_shortcut)
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  // Preferences save as soon as they change; only failures are reported.
  const savePreference = async (patch: Partial<AppSettings>) => {
    try {
      await saveSettings.mutateAsync({ ...settings, ...patch })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.preferencesSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <section className="rounded-xl border border-line bg-card p-5">
      <h2 className="text-sm font-semibold text-fg">{strings.settings.preferencesHeading}</h2>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <SettingNumberField
          label={strings.views.doneCutoffDaysLabel}
          hint={strings.settings.doneCutoffDaysHint}
          value={settings.done_board_days}
          min={0}
          max={3650}
          onCommit={(next) => void savePreference({ done_board_days: next })}
        />
        <SettingNumberField
          label={strings.views.doneCutoffLimitLabel}
          hint={strings.settings.doneCutoffLimitHint}
          value={settings.done_board_limit}
          min={1}
          max={500}
          onCommit={(next) => void savePreference({ done_board_limit: next })}
        />
        <SettingNumberField
          label={strings.settings.cardTitleLinesLabel}
          hint={strings.settings.cardTitleLinesHint}
          value={clampCardTitleLines(settings.card_title_lines)}
          min={MIN_CARD_TITLE_LINES}
          max={MAX_CARD_TITLE_LINES}
          onCommit={(next) => void savePreference({ card_title_lines: next })}
        />
        <SettingTextField
          label={strings.settings.commentAuthorNameLabel}
          hint={strings.settings.commentAuthorNameHint}
          value={settings.comment_author_name}
          placeholder={strings.taskDrawer.authorHuman}
          onCommit={(next) => void savePreference({ comment_author_name: next })}
        />
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.settings.shortcutsHeading}
        </h3>
        <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-xs">
            <span className="text-fg-secondary">
              {strings.settings.commandPaletteShortcutLabel}
            </span>
            <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg">
              {strings.settings.commandPaletteShortcutValue}
            </kbd>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-xs">
            <span className="text-fg-secondary">
              {strings.settings.filterViewShortcutLabel}
            </span>
            <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] text-fg">
              {strings.settings.filterViewShortcutValue}
            </kbd>
          </div>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs">
              <span className="text-fg-secondary">
                {strings.settings.newTaskShortcutLabel}
              </span>
              <select
                aria-label={strings.settings.newTaskShortcutLabel}
                value={newTaskShortcut}
                onChange={(event) =>
                  void savePreference({
                    new_task_shortcut: event.target.value as NewTaskShortcutId,
                  })
                }
                className="h-6 rounded border border-line bg-input px-1.5 font-mono text-[11px] text-fg"
              >
                {NEW_TASK_SHORTCUT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </label>
        </div>
        <p className="mt-2 text-[11px] text-fg-muted">
          {strings.settings.newTaskShortcutHint}
        </p>
      </div>
    </section>
  )
}

export function SettingsView({
  projects,
  activeProjectUid,
  onSelectProject,
  onReorderProjects,
}: SettingsViewProps) {
  const { data: meta } = useAppMeta()
  const { data: settings } = useSettings()
  const addWatchedRoot = useAddWatchedRoot()
  const pinProject = usePinProject()
  const initProject = useInitProject()
  const removeProject = useRemoveProject()
  const saveSettings = useSaveSettings()
  const scanRoots = useScanWatchedRoots()
  const { pushToast } = useToast()

  const [selectedConfigUid, setSelectedConfigUid] = useState<string>(
    () => activeProjectUid ?? projects[0]?.uid ?? "",
  )
  const [initOpen, setInitOpen] = useState(false)
  const [initPath, setInitPath] = useState("")
  const [initName, setInitName] = useState("")
  const [initPrefix, setInitPrefix] = useState("")
  const [confirmUnregisterUid, setConfirmUnregisterUid] = useState<string | null>(null)

  const selectedProject =
    projects.find((p) => p.uid === selectedConfigUid) ?? projects[0]

  const handleAddWatchedFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addWatchedFolder)
      if (!selected) {
        return
      }
      await addWatchedRoot.mutateAsync(selected)
      pushToast({
        tone: "success",
        title: strings.notices.projectsRefreshedTitle,
        message: strings.notices.projectsRefreshedBody,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.views.settingsTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleRemoveWatchedRoot = async (rootToRemove: string) => {
    if (!settings) {
      return
    }
    try {
      await saveSettings.mutateAsync({
        ...settings,
        watched_roots: settings.watched_roots.filter((r) => r !== rootToRemove),
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.views.settingsTitle,
        message: formatApiError(error),
      })
    }
  }

  const handlePinFolder = async () => {
    try {
      const selected = await pickDirectory(strings.settings.addProjectFolder)
      if (!selected) {
        return
      }
      const proj = await pinProject.mutateAsync(selected)
      setSelectedConfigUid(proj.uid)
      pushToast({
        tone: "success",
        title: strings.settings.pinSuccessTitle,
        message: `${proj.name} (${proj.prefix})`,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.pinFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleChooseInitFolder = async () => {
    const selected = await pickDirectory(strings.settings.chooseFolder)
    if (!selected) {
      return
    }
    setInitPath(selected)
    if (!initName.trim()) {
      const base = selected.split(/[\\/]/).filter(Boolean).pop() ?? ""
      setInitName(base)
      if (!initPrefix.trim() && base) {
        setInitPrefix(base.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase())
      }
    }
  }

  const handleInitSubmit = async () => {
    if (!initPath.trim() || !initName.trim() || !initPrefix.trim()) {
      return
    }
    try {
      const created = await initProject.mutateAsync({
        rootPath: initPath.trim(),
        name: initName.trim(),
        prefix: initPrefix.trim(),
      })
      setInitOpen(false)
      setInitPath("")
      setInitName("")
      setInitPrefix("")
      setSelectedConfigUid(created.uid)
      pushToast({
        tone: "success",
        title: strings.settings.initSuccessTitle,
        message: `${created.name} (${created.prefix})`,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.settings.initFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleUnregister = async (proj: ProjectSummary) => {
    if (confirmUnregisterUid !== proj.uid) {
      setConfirmUnregisterUid(proj.uid)
      return
    }
    try {
      await removeProject.mutateAsync(proj.uid)
      setConfirmUnregisterUid(null)
      pushToast({
        tone: "info",
        title: strings.settings.unregisteredToastTitle,
        message: proj.name,
      })
    } catch (error) {
      setConfirmUnregisterUid(null)
      pushToast({
        tone: "error",
        title: strings.views.settingsTitle,
        message: formatApiError(error),
      })
    }
  }

  return (
    <div className="koma-scroll flex h-full flex-col gap-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg">{strings.views.settingsTitle}</h1>
          <p className="mt-1 text-sm text-fg-secondary">{strings.views.settingsSubtitle}</p>
        </div>
        {meta ? (
          <span className="rounded border border-line bg-input px-2.5 py-1 font-mono text-xs text-fg-muted">
            {meta.name} {meta.version}
          </span>
        ) : null}
      </div>

      {settings && (
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
          <h2 className="text-sm font-semibold text-fg">{strings.settings.appearance}</h2>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span id="backdrop-label">{strings.settings.backdrop}</span>
            <div
              role="radiogroup"
              aria-labelledby="backdrop-label"
              className="inline-flex rounded-lg border border-line bg-input p-0.5"
            >
              {BACKDROP_MODES.map((mode) => (
                <label key={mode} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="backdrop"
                    value={mode}
                    checked={settings.backdrop === mode}
                    className="peer sr-only"
                    onChange={() => {
                      if (saveSettings.isPending) return
                      saveSettings.mutate(
                        { ...settings, backdrop: mode },
                        { onError: (error) => pushToast({
                          tone: "error",
                          title: strings.settings.preferencesSaveFailedTitle,
                          message: formatApiError(error),
                        }) },
                      )
                    }}
                  />
                  <span className="block rounded-md px-3 py-1.5 text-xs font-medium text-fg-secondary hover:text-fg peer-checked:bg-active peer-checked:text-fg peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                    {strings.settings.backdropModes[mode]}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">
            {strings.settings.workspacesHeading}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanRoots.isPending}
              onClick={() => void scanRoots.mutateAsync()}
              className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              <RefreshCw
                className={`size-3.5 ${scanRoots.isPending ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{strings.settings.rescanAll}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleAddWatchedFolder()}
              className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
            >
              <FolderOpen className="size-3.5 text-fg-muted" aria-hidden="true" />
              <span>{strings.settings.addWatchedFolder}</span>
            </button>
          </div>
        </div>

        <ul className="flex flex-col gap-1.5">
          {(settings?.watched_roots ?? []).length === 0 ? (
            <li className="text-xs text-fg-muted">{strings.views.watchedFoldersEmpty}</li>
          ) : (
            settings?.watched_roots.map((root) => (
              <li
                key={root}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5"
              >
                <span className="truncate font-mono text-xs text-fg-secondary">{root}</span>
                <button
                  type="button"
                  aria-label={`${strings.settings.removeFolder} ${root}`}
                  onClick={() => void handleRemoveWatchedRoot(root)}
                  className="text-xs text-fg-muted transition-colors hover:text-danger"
                >
                  {strings.settings.removeFolder}
                </button>
              </li>
            ))
          )}
        </ul>

        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
              {strings.settings.trackedProjectsHeading}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePinFolder()}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                <FolderPlus className="size-3.5" aria-hidden="true" />
                <span>{strings.settings.addProjectFolder}</span>
              </button>
              <button
                type="button"
                aria-expanded={initOpen}
                onClick={() => setInitOpen((prev) => !prev)}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{strings.settings.initializeNewProject}</span>
              </button>
            </div>
          </div>

          {initOpen ? (
            <div className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-surface p-3.5">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-52 flex-1 flex-col gap-1">
                  <span className="text-[11px] font-medium text-fg-secondary">
                    {strings.settings.folderPathLabel}
                  </span>
                  <input
                    type="text"
                    value={initPath}
                    onChange={(event) => setInitPath(event.target.value)}
                    placeholder="C:\Users\Fuzen\Coding\Apps\MyApp"
                    className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleChooseInitFolder()}
                  className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary hover:border-line-strong hover:text-fg"
                >
                  {strings.settings.chooseFolder}
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-fg-secondary">
                    {strings.settings.initProjectNameLabel}
                  </span>
                  <input
                    type="text"
                    value={initName}
                    onChange={(event) => setInitName(event.target.value)}
                    className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-fg-secondary">
                    {strings.settings.initProjectPrefixLabel}
                  </span>
                  <input
                    type="text"
                    value={initPrefix}
                    onChange={(event) => setInitPrefix(event.target.value)}
                    className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setInitOpen(false)}
                  className="h-7 rounded px-2.5 text-xs font-medium text-fg-secondary hover:bg-input hover:text-fg"
                >
                  {strings.actions.cancel}
                </button>
                <button
                  type="button"
                  disabled={
                    !initPath.trim() ||
                    !initName.trim() ||
                    !initPrefix.trim() ||
                    initProject.isPending
                  }
                  onClick={() => void handleInitSubmit()}
                  className="h-7 rounded bg-accent-fill px-3 text-xs font-medium text-on-accent hover:bg-accent-fill-hover disabled:opacity-40"
                >
                  {strings.settings.initSubmit}
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-3 flex flex-col gap-1.5">
            <SortableProjectList
              projectUids={projects.map((proj) => proj.uid)}
              withKeyboard
              onReorder={onReorderProjects}
            >
              {projects.map((proj) => (
                <TrackedProjectRow
                  key={proj.uid}
                  project={proj}
                  confirming={confirmUnregisterUid === proj.uid}
                  onSelect={() => onSelectProject(proj.uid)}
                  onUnregister={() => void handleUnregister(proj)}
                  onCancelUnregister={() => setConfirmUnregisterUid(null)}
                />
              ))}
            </SortableProjectList>
          </div>
          <p className="mt-2 text-[11px] text-fg-muted">{strings.settings.unregisterNote}</p>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">
            {strings.settings.projectConfigHeading}
          </h2>
          {projects.length > 0 && selectedProject ? (
            <select
              aria-label={strings.settings.selectProjectLabel}
              value={selectedProject.uid}
              onChange={(event) => setSelectedConfigUid(event.target.value)}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              {projects.map((proj) => (
                <option key={proj.uid} value={proj.uid}>
                  {proj.name} ({proj.prefix})
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {selectedProject ? (
          <ProjectConfigEditor
            key={`${selectedProject.uid}:${JSON.stringify(selectedProject.config)}`}
            project={selectedProject}
            globalTemplates={settings?.global_templates ?? []}
          />
        ) : (
          <p className="mt-2 text-xs text-fg-muted">{strings.settings.noProjectsToEdit}</p>
        )}
      </section>

      {settings ? (
        <PreferencesCard settings={settings} />
      ) : null}

      <section className="flex flex-col gap-3 rounded-xl border border-line bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold text-fg">
            {strings.settings.agentSetupHeading}
          </h2>
          <p className="mt-0.5 text-xs text-fg-secondary">
            {strings.settings.agentSetupSubtitle}
          </p>
        </div>

        <CopyableCodeBlock
          title={strings.settings.mcpConfigHeading}
          content={MCP_CONFIG_SNIPPET}
        />
        <CopyableCodeBlock
          title={strings.settings.agentsSnippetHeading}
          content={AGENTS_SNIPPET}
        />
      </section>
    </div>
  )
}

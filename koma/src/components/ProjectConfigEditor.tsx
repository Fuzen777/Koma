import { useState } from "react"
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { Template } from "../bindings/Template"
import { useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { QUICK_WIN_LABEL } from "../taskUtils"
import { useToast } from "../toast"

const STATUS_GROUPS: ReadonlyArray<StatusGroup> = [
  "triage",
  "pending",
  "active",
  "review",
  "done",
  "parked",
]

function slugifyId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `item-${Date.now()}`
  )
}

/** Edits one project's name, prefix, default template, statuses, types and labels. */
export function ProjectConfigEditor({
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
    <div className="flex flex-col gap-5">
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

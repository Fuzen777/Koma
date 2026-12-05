import { useEffect, useRef, useState, type ReactNode } from "react"
import { GripVertical, Plus, Trash2 } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { StatusDef } from "../bindings/StatusDef"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { Template } from "../bindings/Template"
import { useTasks, useUpdateProjectConfig } from "../queries"
import { strings } from "../strings"
import { moveItemById } from "../listOrder"
import { QUICK_WIN_LABEL } from "../taskUtils"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"
import { CommitTextInput } from "./CommitTextInput"
import { ProjectIdentityEditor } from "./ProjectIdentityEditor"
import { SortableList } from "./SortableList"
import { ChangelogSettings } from "./ChangelogSettings"
import { SubprojectsEditor } from "./SubprojectsEditor"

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

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Delete control for a status, type or label. Unused items go at once (Undo comes in the toast);
 * items still used by tasks first turn into an inline Confirm naming how many tasks use them.
 */
function DeleteItemButton({
  itemLabel,
  usageCount,
  disabled = false,
  onDelete,
}: {
  itemLabel: string
  usageCount: number
  disabled?: boolean
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  if (confirming) {
    return (
      <button
        type="button"
        autoFocus
        onClick={() => {
          setConfirming(false)
          onDelete()
        }}
        onBlur={() => setConfirming(false)}
        className="inline-flex h-6 items-center gap-1 rounded border border-danger-border bg-danger-soft px-2 text-[11px] font-medium text-danger transition-colors hover:bg-danger-soft-hover"
      >
        <Trash2 className="size-3" aria-hidden="true" />
        <span>
          {strings.settings.confirmDelete} · {usageCount}{" "}
          {usageCount === 1 ? strings.settings.taskSingular : strings.settings.taskPlural}
        </span>
      </button>
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${strings.settings.deleteItem} ${itemLabel}`}
      title={strings.settings.deleteItem}
      onClick={() => (usageCount > 0 ? setConfirming(true) : onDelete())}
      className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-danger disabled:opacity-40"
    >
      <Trash2 className="size-3" aria-hidden="true" />
    </button>
  )
}

/** A reorderable row or chip: its grip moves it, by mouse or keyboard. */
function SortableItem({
  itemId,
  label,
  className,
  children,
}: {
  itemId: string
  label: string
  className: string
  children: ReactNode
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(itemId)
  return (
    <div {...rowProps} className={`${className} ${isDragging ? "shadow-lg" : ""}`}>
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${label}`}
        title={strings.projectOrder.dragHandle}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" aria-hidden="true" />
      </button>
      {children}
    </div>
  )
}

/**
 * Edits one project's name, prefix, default template, statuses, types and labels. Every change
 * saves at once; text fields save when they lose focus or on Enter.
 */
export function ProjectConfigEditor({
  project,
  globalTemplates,
}: {
  project: ProjectSummary
  globalTemplates: ReadonlyArray<Template>
}) {
  const config = project.config
  const [newStatusLabel, setNewStatusLabel] = useState("")
  const [newStatusGroup, setNewStatusGroup] = useState<StatusGroup>("pending")
  const [newTypeLabel, setNewTypeLabel] = useState("")
  const [newLabelName, setNewLabelName] = useState("")

  const updateConfig = useUpdateProjectConfig()
  const { data: tasks = [] } = useTasks({ project_uid: project.uid, include_archived: true })
  const { pushToast } = useToast()

  const mergedTemplates = [...globalTemplates, ...config.templates]

  // Edits made in quick succession build on the latest one, not on a config still being saved.
  const latestRef = useRef(config)
  useEffect(() => {
    latestRef.current = config
  }, [config])

  const saveConfig = async (next: ProjectConfig, undo?: { title: string; message: string }) => {
    const previous = latestRef.current
    latestRef.current = next
    try {
      await updateConfig.mutateAsync({
        projectUid: project.uid,
        config: { ...next, statuses: next.statuses.map((s, order) => ({ ...s, order })) },
      })
      if (undo) {
        pushToast({
          tone: "info",
          title: undo.title,
          message: undo.message,
          action: { label: strings.actions.undo, onClick: () => void saveConfig(previous) },
        })
      }
    } catch (error) {
      latestRef.current = previous
      pushToast({
        tone: "error",
        title: strings.settings.projectConfigSaveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const patch = (changes: Partial<ProjectConfig>) =>
    void saveConfig({ ...latestRef.current, ...changes })

  const usage = {
    status: (id: string) => tasks.filter((t) => sameId(t.task.status, id)).length,
    type: (id: string) => tasks.filter((t) => sameId(t.task.type, id)).length,
    label: (id: string) => tasks.filter((t) => t.task.labels.some((l) => sameId(l, id))).length,
    subproject: (id: string) =>
      tasks.filter((t) => t.task.subproject && sameId(t.task.subproject, id)).length,
  }

  const reorder = <Key extends "statuses" | "types" | "labels">(
    key: Key,
    activeId: string,
    overId: string,
  ) => {
    const next = moveItemById<{ id: string }>(config[key], activeId, overId)
    if (next) {
      patch({ [key]: next } as Partial<ProjectConfig>)
    }
  }

  const handleAddStatus = () => {
    const label = newStatusLabel.trim()
    const id = slugifyId(label)
    if (!label || config.statuses.some((s) => sameId(s.id, id))) {
      return
    }
    patch({
      statuses: [
        ...config.statuses,
        {
          id,
          label,
          group: newStatusGroup,
          visible_on_board: newStatusGroup !== "parked",
          order: config.statuses.length,
        },
      ],
    })
    setNewStatusLabel("")
  }

  const handleAddType = () => {
    const label = newTypeLabel.trim()
    const id = slugifyId(label)
    if (!label || config.types.some((t) => sameId(t.id, id))) {
      return
    }
    patch({ types: [...config.types, { id, label }] })
    setNewTypeLabel("")
  }

  const handleAddLabel = () => {
    const label = newLabelName.trim()
    const id = slugifyId(label)
    if (!label || config.labels.some((l) => sameId(l.id, id))) {
      return
    }
    patch({ labels: [...config.labels, { id, label }] })
    setNewLabelName("")
  }

  const deletedToast = (label: string) => ({ title: strings.settings.itemDeletedTitle, message: label })

  return (
    <div className="flex flex-col gap-5">
      <ProjectIdentityEditor config={config} onChange={patch} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectNameLabel}
          </span>
          <CommitTextInput
            value={config.name}
            allowEmpty={false}
            onCommit={(name) => patch({ name })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.projectPrefixLabel}
          </span>
          <CommitTextInput
            value={config.prefix}
            allowEmpty={false}
            onCommit={(prefix) => patch({ prefix })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg"
          />
          <span className="text-[11px] text-fg-muted">{strings.settings.prefixHint}</span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.defaultTemplateLabel}
          </span>
          <select
            value={config.default_template ?? ""}
            onChange={(event) => patch({ default_template: event.target.value || null })}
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

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.settings.followUpTemplateLabel}
          </span>
          <select
            value={config.follow_up_template ?? ""}
            onChange={(event) => patch({ follow_up_template: event.target.value || undefined })}
            className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
          >
            <option value="">{strings.settings.followUpUsesGlobal}</option>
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
          <SortableList
            itemIds={config.statuses.map((st) => st.id)}
            withKeyboard
            onReorder={(activeId, overId) => reorder("statuses", activeId, overId)}
          >
          {config.statuses.map((st: StatusDef, idx) => (
            <SortableItem
              key={st.id}
              itemId={st.id}
              label={st.label}
              className="relative flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface py-2 pr-2.5 pl-1"
            >
              <span className="w-28 truncate font-mono text-[11px] text-fg-muted">{st.id}</span>
              <CommitTextInput
                aria-label={strings.settings.statusLabelHeader}
                value={st.label}
                allowEmpty={false}
                onCommit={(label) =>
                  patch({
                    statuses: config.statuses.map((row, i) => (i === idx ? { ...row, label } : row)),
                  })
                }
                className="h-7 min-w-28 flex-1 rounded border border-line bg-input px-2 text-xs text-fg"
              />
              <select
                aria-label={strings.settings.statusGroupHeader}
                value={st.group}
                onChange={(event) => {
                  const group = event.target.value as StatusGroup
                  patch({
                    statuses: config.statuses.map((row, i) => (i === idx ? { ...row, group } : row)),
                  })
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
                    patch({
                      statuses: config.statuses.map((row, i) =>
                        i === idx ? { ...row, visible_on_board: checked } : row,
                      ),
                    })
                  }}
                />
                <span>{strings.settings.statusBoardHeader}</span>
              </label>

              <div className="flex items-center gap-1">
                <DeleteItemButton
                  itemLabel={st.label}
                  usageCount={usage.status(st.id)}
                  disabled={config.statuses.length <= 1}
                  onDelete={() =>
                    void saveConfig(
                      { ...config, statuses: config.statuses.filter((_, i) => i !== idx) },
                      deletedToast(st.label),
                    )
                  }
                />
              </div>
            </SortableItem>
          ))}
          </SortableList>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="text"
            value={newStatusLabel}
            onChange={(event) => setNewStatusLabel(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && handleAddStatus()}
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
          <div className="flex flex-col gap-1.5">
            <SortableList
              itemIds={config.types.map((item) => item.id)}
              withKeyboard
              onReorder={(activeId, overId) => reorder("types", activeId, overId)}
            >
            {config.types.map((item, idx) => (
              <SortableItem
                key={item.id}
                itemId={item.id}
                label={item.label}
                className="relative flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface pr-1 pl-1 text-xs text-fg"
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <DeleteItemButton
                  itemLabel={item.label}
                  usageCount={usage.type(item.id)}
                  disabled={config.types.length <= 1}
                  onDelete={() =>
                    void saveConfig(
                      { ...config, types: config.types.filter((_, i) => i !== idx) },
                      deletedToast(item.label),
                    )
                  }
                />
              </SortableItem>
            ))}
            </SortableList>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newTypeLabel}
              onChange={(event) => setNewTypeLabel(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && handleAddType()}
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
          <div className="flex flex-col gap-1.5">
            <SortableList
              itemIds={config.labels.map((label) => label.id)}
              withKeyboard
              onReorder={(activeId, overId) => reorder("labels", activeId, overId)}
            >
            {config.labels.map((label, idx) => (
              <SortableItem
                key={label.id}
                itemId={label.id}
                label={label.label}
                className="relative flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface pr-1 pl-1 text-xs text-fg"
              >
                <span className="min-w-0 flex-1 truncate">{label.label}</span>
                {!sameId(label.id, QUICK_WIN_LABEL) ? (
                  <DeleteItemButton
                    itemLabel={label.label}
                    usageCount={usage.label(label.id)}
                    onDelete={() =>
                      void saveConfig(
                        { ...config, labels: config.labels.filter((_, i) => i !== idx) },
                        deletedToast(label.label),
                      )
                    }
                  />
                ) : (
                  <span className="w-1.5" />
                )}
              </SortableItem>
            ))}
            </SortableList>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newLabelName}
              onChange={(event) => setNewLabelName(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && handleAddLabel()}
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

      <ChangelogSettings
        project={project}
        onSave={(versionSource) => patch({ version_source: versionSource })}
      />

      <SubprojectsEditor
        config={config}
        usageCount={usage.subproject}
        onSave={(subprojects) => patch({ subprojects })}
        renderDelete={(sub, usageCount, onDelete) => (
          <DeleteItemButton itemLabel={sub.name} usageCount={usageCount} onDelete={onDelete} />
        )}
      />
    </div>
  )
}

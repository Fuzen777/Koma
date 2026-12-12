import { useMemo, useState, type ReactNode } from "react"
import {
  Copy,
  FileText,
  GripVertical,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Zap,
} from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { Template } from "../bindings/Template"
import { AutoGrowTextarea } from "../components/AutoGrowTextarea"
import { MarkdownBody } from "../components/MarkdownBody"
import { SortableList } from "../components/SortableList"
import { PrioritySlider } from "../components/PrioritySlider"
import { clampPriority } from "../draftState"
import {
  useDeleteGlobalTemplate,
  useDeleteProjectTemplate,
  useSaveSettings,
  useSettings,
  useUpdateProjectConfig,
  useUpsertGlobalTemplate,
  useUpsertProjectTemplate,
} from "../queries"
import { SubprojectSelect } from "../components/SubprojectControls"
import { strings } from "../strings"
import { projectSubprojects } from "../subprojects"
import { QUICK_WIN_LABEL, hasActiveQuickWin } from "../taskUtils"
import { moveTemplate } from "../templateOrder"
import { newTaskDefaults } from "../newTaskDefaults"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"

function SortableTemplateButton({
  template,
  active,
  trailing,
  onSelect,
}: {
  template: Template
  active: boolean
  trailing: ReactNode
  onSelect: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(template.id)
  return (
    <div
      {...rowProps}
      className={`group flex items-center rounded-lg transition-colors ${
        active ? "bg-active" : "hover:bg-input"
      } ${isDragging ? "bg-input shadow-lg" : ""}`}
    >
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${template.name}`}
        title={strings.projectOrder.dragHandle}
        className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-l-lg text-fg-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
      >
        <GripVertical className="size-3" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className={`flex min-w-0 flex-1 items-center justify-between gap-2 py-2 pr-2.5 text-left text-xs ${
          active ? "font-medium text-fg" : "text-fg-secondary hover:text-fg"
        }`}
      >
        <span className="truncate">{template.name}</span>
        {trailing}
      </button>
    </div>
  )
}

type SelectedTarget =
  | { scope: "global"; templateId: string | null; template: Template }
  | { scope: "project"; projectUid: string; templateId: string | null; template: Template }

function TemplateOptionCheckbox({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  hint: string
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-xs">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-fg">{label}</span>
        <span className="text-fg-muted">{hint}</span>
      </span>
    </label>
  )
}

interface TemplatesViewProps {
  projects: ProjectSummary[]
}

function slugifyTemplateId(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return clean || `template-${Date.now()}`
}

function makeBlankTemplate(index: number): Template {
  return {
    id: `template-${index}`,
    name: `New Template ${index}`,
    title_prefix: null,
    default_type: null,
    default_status: null,
    default_priority: 5,
    default_labels: [],
    body: "",
  }
}

function TemplateEditorCard({
  selection,
  project,
  isProjectDefault,
  onSaved,
  onDeleted,
  onDuplicate,
  onToggleDefault,
}: {
  selection: SelectedTarget
  project: ProjectSummary | undefined
  isProjectDefault: boolean
  onSaved: (nextSelection: SelectedTarget) => void
  onDeleted: () => void
  onDuplicate: (draft: Template) => void
  onToggleDefault: () => void
}) {
  const [draft, setDraft] = useState<Template>(() => structuredClone(selection.template))
  const [previewBody, setPreviewBody] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const upsertGlobal = useUpsertGlobalTemplate()
  const deleteGlobal = useDeleteGlobalTemplate()
  const upsertProject = useUpsertProjectTemplate()
  const deleteProject = useDeleteProjectTemplate()
  const { pushToast } = useToast()

  const isDirty = JSON.stringify(draft) !== JSON.stringify(selection.template)
  const isNewRecord = selection.templateId === null

  const toggleLabel = (labelId: string) => {
    setDraft((prev) => {
      const exists = prev.default_labels.some(
        (existing) => existing.toLowerCase() === labelId.toLowerCase(),
      )
      return {
        ...prev,
        default_labels: exists
          ? prev.default_labels.filter((existing) => existing.toLowerCase() !== labelId.toLowerCase())
          : [...prev.default_labels, labelId],
      }
    })
  }

  const handleSave = async () => {
    const cleanId = draft.id.trim() || slugifyTemplateId(draft.name)
    const cleanName = draft.name.trim() || cleanId
    const nextTemplate: Template = {
      ...draft,
      id: cleanId,
      name: cleanName,
      title_prefix: draft.title_prefix?.trim() ? draft.title_prefix : null,
      default_type: draft.default_type?.trim() ? draft.default_type : null,
      default_status: draft.default_status?.trim() ? draft.default_status : null,
      default_priority:
        draft.default_priority !== null ? clampPriority(draft.default_priority) : null,
    }

    try {
      if (selection.scope === "global") {
        await upsertGlobal.mutateAsync(nextTemplate)
        onSaved({ scope: "global", templateId: nextTemplate.id, template: nextTemplate })
      } else {
        await upsertProject.mutateAsync({
          projectUid: selection.projectUid,
          template: nextTemplate,
        })
        onSaved({
          scope: "project",
          projectUid: selection.projectUid,
          templateId: nextTemplate.id,
          template: nextTemplate,
        })
      }
      pushToast({
        tone: "success",
        title: strings.templatesView.savedToastTitle,
        message: nextTemplate.name,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.templatesView.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const handleDelete = async () => {
    const existingId = selection.templateId
    if (existingId === null) {
      onDeleted()
      return
    }
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    try {
      if (selection.scope === "global") {
        await deleteGlobal.mutateAsync(existingId)
      } else {
        await deleteProject.mutateAsync({
          projectUid: selection.projectUid,
          templateId: existingId,
        })
      }
      pushToast({
        tone: "info",
        title: strings.templatesView.deletedToastTitle,
        message: draft.name,
      })
      onDeleted()
    } catch (error) {
      setConfirmDelete(false)
      pushToast({
        tone: "error",
        title: strings.templatesView.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  // A global template offers the global configuration's statuses, types and labels.
  const { data: settings } = useSettings()
  const global = settings?.global_taxonomy
  const availableTypes = project?.config.types ?? global?.types ?? []
  const availableStatuses = project?.config.statuses ?? global?.statuses ?? []
  const fallback = newTaskDefaults(
    { statuses: availableStatuses, types: availableTypes },
    project?.config,
    settings,
  )
  const extraLabels = (project?.config.labels ?? global?.labels ?? []).filter(
    (l) =>
      l.id.toLowerCase() !== QUICK_WIN_LABEL &&
      (!l.ephemeral ||
        draft.default_labels.some((existing) => existing.toLowerCase() === l.id.toLowerCase())),
  )
  const isQuickWin = hasActiveQuickWin(draft.default_labels)

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-line bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-fg">{draft.name || draft.id}</h2>
          <p className="font-mono text-[11px] text-fg-muted">{draft.id}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {selection.scope === "project" && !isNewRecord ? (
            <button
              type="button"
              onClick={onToggleDefault}
              className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors ${
                isProjectDefault
                  ? "border-accent-border bg-accent-soft text-accent"
                  : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
              }`}
            >
              <Star className="size-3" aria-hidden="true" />
              <span>
                {isProjectDefault
                  ? strings.templatesView.clearProjectDefault
                  : strings.templatesView.setAsProjectDefault}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onDuplicate(draft)}
            title={strings.templatesView.duplicateTemplate}
            className="inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
          >
            <Copy className="size-3" aria-hidden="true" />
            <span>{strings.templatesView.duplicateTemplate}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors ${
              confirmDelete
                ? "border-danger-border bg-danger-fill text-on-danger hover:bg-danger-fill-hover"
                : "border-line bg-input text-fg-muted hover:border-danger-border hover:text-danger"
            }`}
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>
              {confirmDelete
                ? strings.templatesView.confirmDelete
                : strings.templatesView.deleteTemplate}
            </span>
          </button>
        </div>
      </header>

      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.templateName}
            </span>
            <input
              type="text"
              value={draft.name}
              onChange={(event) => {
                const nextName = event.target.value
                setDraft((prev) => ({
                  ...prev,
                  name: nextName,
                  id: isNewRecord ? slugifyTemplateId(nextName) : prev.id,
                }))
              }}
              placeholder={strings.templatesView.templateNamePlaceholder}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.templateId}
            </span>
            <input
              type="text"
              disabled={!isNewRecord}
              value={draft.id}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, id: slugifyTemplateId(event.target.value) }))
              }
              placeholder={strings.templatesView.templateIdPlaceholder}
              className="h-8 rounded-lg border border-line bg-input px-2.5 font-mono text-xs text-fg disabled:opacity-60"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.titlePrefix}
            </span>
            <input
              type="text"
              value={draft.title_prefix ?? ""}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  title_prefix: event.target.value || null,
                }))
              }
              placeholder={strings.templatesView.titlePrefixPlaceholder}
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.defaultType}
            </span>
            <select
              value={draft.default_type ?? ""}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  default_type: event.target.value || null,
                }))
              }
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              <option value="">
                {`${strings.templatesView.noDefaultChoice} (${fallback.type?.label ?? ""})`}
              </option>
              {availableTypes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.defaultStatus}
            </span>
            <select
              value={draft.default_status ?? ""}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  default_status: event.target.value || null,
                }))
              }
              className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
            >
              <option value="">
                {`${strings.templatesView.noDefaultChoice} (${fallback.status?.label ?? ""})`}
              </option>
              {availableStatuses.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </label>

          {selection.scope === "project" && projectSubprojects(project?.config).length > 0 ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.subprojects.label}
              </span>
              <SubprojectSelect
                config={project?.config}
                ariaLabel={strings.subprojects.label}
                value={draft.default_subproject}
                onChange={(subproject) =>
                  setDraft((prev) => ({ ...prev, default_subproject: subproject ?? undefined }))
                }
                className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
              />
            </label>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.defaultPriority}
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={draft.default_priority !== null}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    default_priority: event.target.checked ? 5 : null,
                  }))
                }
              />
              <span>{strings.templatesView.enablePriorityOverride}</span>
            </label>
          </div>
          {draft.default_priority !== null ? (
            <PrioritySlider
              value={draft.default_priority}
              onChange={(val) => setDraft((prev) => ({ ...prev, default_priority: val }))}
            />
          ) : (
            <p className="text-xs text-fg-muted">{strings.templatesView.noDefaultPriority}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.templatesView.defaultLabels}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={isQuickWin}
              onClick={() => toggleLabel(QUICK_WIN_LABEL)}
              className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors ${
                isQuickWin
                  ? "border-accent-border bg-accent-soft text-accent"
                  : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
              }`}
            >
              <Zap className="size-3" aria-hidden="true" />
              <span>{strings.task.quickWin}</span>
            </button>
            {extraLabels.map((label) => {
              const active = draft.default_labels.some(
                (existing) => existing.toLowerCase() === label.id.toLowerCase(),
              )
              return (
                <button
                  key={label.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleLabel(label.id)}
                  className={`h-7 rounded border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-line-strong bg-active text-fg"
                      : "border-line bg-input text-fg-secondary hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {label.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.bodyTemplate}
            </span>
            <button
              type="button"
              onClick={() => setPreviewBody((prev) => !prev)}
              className="h-6 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              {previewBody ? strings.markdown.writeTab : strings.markdown.previewTab}
            </button>
          </div>
          {previewBody ? (
            <div className="min-h-36 rounded-lg border border-line bg-surface p-3">
              <MarkdownBody content={draft.body} />
            </div>
          ) : (
            <AutoGrowTextarea
              rows={7}
              value={draft.body}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, body: event.target.value }))
              }
              placeholder={strings.templatesView.bodyPlaceholder}
              className="koma-scroll w-full resize-y rounded-lg border border-line bg-input p-3 font-mono text-xs leading-relaxed text-fg placeholder:text-fg-muted"
            />
          )}
          <div className="flex flex-col gap-2 pt-1">
            <TemplateOptionCheckbox
              checked={draft.enforce_structure ?? false}
              onChange={(checked) =>
                setDraft((prev) => ({
                  ...prev,
                  enforce_structure: checked,
                  allow_empty_headers: checked ? prev.allow_empty_headers : false,
                }))
              }
              label={strings.templatesView.enforceStructure}
              hint={strings.templatesView.enforceStructureHint}
            />
            {draft.enforce_structure ? (
              <TemplateOptionCheckbox
                checked={draft.allow_empty_headers ?? false}
                onChange={(checked) =>
                  setDraft((prev) => ({ ...prev, allow_empty_headers: checked }))
                }
                label={strings.templatesView.allowEmptyHeaders}
                hint={strings.templatesView.allowEmptyHeadersHint}
              />
            ) : null}
            {/* Allow Empty Headers already leaves untouched sections out, which covers this option. */}
            {draft.enforce_structure && draft.allow_empty_headers ? null : (
              <TemplateOptionCheckbox
                checked={draft.discard_untouched_body ?? false}
                onChange={(checked) =>
                  setDraft((prev) => ({ ...prev, discard_untouched_body: checked }))
                }
                label={strings.templatesView.discardUntouchedBody}
                hint={strings.templatesView.discardUntouchedBodyHint}
              />
            )}
          </div>
        </div>
      </div>

      <footer className="flex shrink-0 items-center justify-between border-t border-line px-5 py-3">
        <span className="text-xs text-fg-muted">
          {isDirty || isNewRecord ? strings.templatesView.unsavedChangesNotice : ""}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isDirty}
            onClick={() => setDraft(structuredClone(selection.template))}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{strings.templatesView.discardChanges}</span>
          </button>
          <button
            type="button"
            disabled={!isDirty && !isNewRecord}
            onClick={() => void handleSave()}
            className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {strings.templatesView.saveTemplate}
          </button>
        </div>
      </footer>
    </section>
  )
}

export function TemplatesView({ projects }: TemplatesViewProps) {
  const { data: settings } = useSettings()
  const updateProjectConfig = useUpdateProjectConfig()
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  const [selectedProjectUid, setSelectedProjectUid] = useState<string>(
    () => projects[0]?.uid ?? "",
  )
  const [selection, setSelection] = useState<SelectedTarget | null>(() => {
    const firstGlobal = settings?.global_templates[0]
    return firstGlobal
      ? { scope: "global", templateId: firstGlobal.id, template: firstGlobal }
      : null
  })

  const activeProject = useMemo(
    () => projects.find((p) => p.uid === selectedProjectUid) ?? projects[0],
    [projects, selectedProjectUid],
  )

  const globalTemplates = useMemo(
    () => settings?.global_templates ?? [],
    [settings?.global_templates],
  )
  const projectTemplates = useMemo(
    () => activeProject?.config.templates ?? [],
    [activeProject?.config.templates],
  )

  const handleCreateGlobal = () => {
    const template = makeBlankTemplate(globalTemplates.length + 1)
    setSelection({ scope: "global", templateId: null, template })
  }

  const handleCreateProject = () => {
    if (!activeProject) {
      return
    }
    const template = makeBlankTemplate(projectTemplates.length + 1)
    setSelection({
      scope: "project",
      projectUid: activeProject.uid,
      templateId: null,
      template,
    })
  }

  const handleDuplicate = (base: Template) => {
    if (!selection) {
      return
    }
    const copy: Template = {
      ...structuredClone(base),
      id: `${base.id}-copy`,
      name: `${base.name} Copy`,
    }
    if (selection.scope === "global") {
      setSelection({ scope: "global", templateId: null, template: copy })
    } else {
      setSelection({
        scope: "project",
        projectUid: selection.projectUid,
        templateId: null,
        template: copy,
      })
    }
  }

  const reportReorderFailure = (error: unknown) =>
    pushToast({
      tone: "error",
      title: strings.projectOrder.templateReorderFailedTitle,
      message: formatApiError(error),
    })

  const handleReorderGlobal = (activeId: string, overId: string) => {
    const reordered = moveTemplate(globalTemplates, activeId, overId)
    if (settings && reordered) {
      saveSettings
        .mutateAsync({ ...settings, global_templates: reordered })
        .catch(reportReorderFailure)
    }
  }

  const handleReorderProject = (activeId: string, overId: string) => {
    const reordered = moveTemplate(projectTemplates, activeId, overId)
    if (activeProject && reordered) {
      updateProjectConfig
        .mutateAsync({
          projectUid: activeProject.uid,
          config: { ...activeProject.config, templates: reordered },
        })
        .catch(reportReorderFailure)
    }
  }

  const handleToggleProjectDefault = async () => {
    if (!activeProject || !selection || selection.scope !== "project" || !selection.templateId) {
      return
    }
    const isCurrentlyDefault = activeProject.config.default_template === selection.templateId
    const nextConfig = {
      ...activeProject.config,
      default_template: isCurrentlyDefault ? null : selection.templateId,
    }
    try {
      await updateProjectConfig.mutateAsync({
        projectUid: activeProject.uid,
        config: nextConfig,
      })
      pushToast({
        tone: "success",
        title: strings.templatesView.defaultUpdatedToastTitle,
        message: activeProject.name,
      })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.templatesView.saveFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const editorKey = selection
    ? `${selection.scope}:${selection.scope === "project" ? selection.projectUid : "global"}:${selection.templateId ?? "new"}:${selection.template.id}`
    : "none"

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden p-6">
      <div>
        <h1 className="text-xl font-semibold text-fg">{strings.templatesView.title}</h1>
        <p className="mt-1 text-sm text-fg-secondary">{strings.templatesView.subtitle}</p>
      </div>

      <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
        <aside className="koma-scroll flex w-72 shrink-0 flex-col gap-5 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold tracking-wide text-fg-muted uppercase">
                {strings.templatesView.globalTemplatesHeading}
              </h2>
              <button
                type="button"
                aria-label={strings.templatesView.addGlobalTemplate}
                title={strings.templatesView.addGlobalTemplate}
                onClick={handleCreateGlobal}
                className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            {globalTemplates.length === 0 ? (
              <p className="px-1 py-1 text-xs text-fg-muted">
                {strings.templatesView.noTemplatesInGroup}
              </p>
            ) : (
              <SortableList
                itemIds={globalTemplates.map((tmpl) => tmpl.id)}
                withKeyboard
                onReorder={handleReorderGlobal}
              >
                {globalTemplates.map((tmpl) => (
                  <SortableTemplateButton
                    key={tmpl.id}
                    template={tmpl}
                    active={selection?.scope === "global" && selection.templateId === tmpl.id}
                    onSelect={() =>
                      setSelection({ scope: "global", templateId: tmpl.id, template: tmpl })
                    }
                    trailing={
                      <span className="font-mono text-[10px] text-fg-muted">{tmpl.id}</span>
                    }
                  />
                ))}
              </SortableList>
            )}
          </div>

          {projects.length > 0 && activeProject ? (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold tracking-wide text-fg-muted uppercase">
                  {strings.templatesView.projectTemplatesHeading}
                </h2>
                <button
                  type="button"
                  aria-label={strings.templatesView.addProjectTemplate}
                  title={strings.templatesView.addProjectTemplate}
                  onClick={handleCreateProject}
                  className="flex size-6 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>

              <select
                aria-label={strings.newTaskModal.projectLabel}
                value={activeProject.uid}
                onChange={(event) => setSelectedProjectUid(event.target.value)}
                className="h-7 rounded border border-line bg-input px-2 text-xs text-fg"
              >
                {projects.map((proj) => (
                  <option key={proj.uid} value={proj.uid}>
                    {proj.name}
                  </option>
                ))}
              </select>

              {projectTemplates.length === 0 ? (
                <p className="px-1 py-1 text-xs text-fg-muted">
                  {strings.templatesView.noTemplatesInGroup}
                </p>
              ) : (
                <SortableList
                  itemIds={projectTemplates.map((tmpl) => tmpl.id)}
                  withKeyboard
                  onReorder={handleReorderProject}
                >
                  {projectTemplates.map((tmpl) => (
                    <SortableTemplateButton
                      key={tmpl.id}
                      template={tmpl}
                      active={
                        selection?.scope === "project" &&
                        selection.projectUid === activeProject.uid &&
                        selection.templateId === tmpl.id
                      }
                      onSelect={() =>
                        setSelection({
                          scope: "project",
                          projectUid: activeProject.uid,
                          templateId: tmpl.id,
                          template: tmpl,
                        })
                      }
                      trailing={
                        activeProject.config.default_template === tmpl.id ? (
                          <span className="rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                            {strings.templatesView.defaultBadge}
                          </span>
                        ) : null
                      }
                    />
                  ))}
                </SortableList>
              )}
            </div>
          ) : null}
        </aside>

        {selection ? (
          <TemplateEditorCard
            key={editorKey}
            selection={selection}
            project={
              selection.scope === "project"
                ? projects.find((p) => p.uid === selection.projectUid)
                : activeProject
            }
            isProjectDefault={Boolean(
              selection.scope === "project" &&
                activeProject &&
                selection.templateId &&
                activeProject.config.default_template === selection.templateId,
            )}
            onSaved={(nextSel) => setSelection(nextSel)}
            onDeleted={() => setSelection(null)}
            onDuplicate={handleDuplicate}
            onToggleDefault={() => void handleToggleProjectDefault()}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-line bg-card p-8 text-center">
            <FileText className="size-8 text-fg-muted" aria-hidden="true" />
            <p className="text-sm text-fg-secondary">
              {strings.templatesView.selectTemplatePrompt}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

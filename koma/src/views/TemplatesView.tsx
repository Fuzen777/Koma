import { useEffect, useState, type ReactNode } from "react"
import { AnimatePresence } from "motion/react"
import {
  Copy,
  FileText,
  Plus,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react"
import {
  Button,
  CollapsibleSection,
  Input,
  ListRow,
  MultiComboBox,
  Select,
} from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { CheckTemplate } from "../bindings/CheckTemplate"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SyncedTemplate } from "../bindings/SyncedTemplate"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { Template } from "../bindings/Template"
import { CheckTemplateEditorCard } from "../components/CheckTemplateEditorCard"
import { ContextMenu } from "../components/ContextMenu"
import { LabelIcon } from "../components/LabelIcon"
import { MarkdownEditor } from "../components/MarkdownEditor"
import { SortableList } from "../components/SortableList"
import { ProjectTemplateCard } from "../components/ProjectTemplateCard"
import { NewProjectTemplateDialog } from "../components/ProjectTemplateDialogs"
import { PrioritySlider } from "../components/PrioritySlider"
import { SyncedTemplateEditorCard } from "../components/SyncedTemplateEditorCard"
import { clampPriority } from "../draftState"
import { isOfferedLabel } from "../ephemeralLabels"
import {
  useCheckTemplates,
  useCheckTemplateUsage,
  useDeleteGlobalTemplate,
  useDeleteProjectTemplate,
  useSaveSettings,
  useSettings,
  useTasks,
  useTemplateProjects,
  useTemplateProjectTasks,
  useUpdateProjectConfig,
  useUpsertGlobalTemplate,
  useUpsertProjectTemplate,
} from "../queries"
import { SubprojectSelect } from "../components/SubprojectControls"
import { strings } from "../strings"
import { activeSubprojects } from "../subprojects"
import { blankSyncedTemplate, syncedTemplateFrom, tasksFollowing } from "../syncedTasks"
import { QUICK_WIN_LABEL, hasActiveQuickWin } from "../taskUtils"
import { moveItemById } from "../listOrder"
import { moveTemplate } from "../templateOrder"
import {
  loadFoldedSections,
  loadLastTemplate,
  saveFoldedSections,
  saveLastTemplate,
  type TemplateSectionId,
} from "../templatesViewState"
import { newTaskDefaults } from "../newTaskDefaults"
import { useToast } from "../toast"
import { useSortableRow } from "../useSortableRow"

function SortableTemplateButton({
  template,
  active,
  trailing,
  onSelect,
}: {
  template: { id: string; name: string }
  active: boolean
  trailing?: ReactNode
  onSelect: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(template.id)
  return (
    <ListRow
      {...rowProps}
      {...handleProps}
      role="button"
      reorderable
      dragging={isDragging}
      selected={active}
      title={template.name}
      meta={trailing}
      onClick={onSelect}
    />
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

/** A check template being edited; `projectUid` null is for every project. */
interface SelectedCheckTemplate {
  projectUid: string | null
  template: CheckTemplate
}

interface TemplatesViewProps {
  projects: ProjectSummary[]
  /** Opens on this check template. */
  initialCheckTemplateId?: string
  /** Opens on this synced template. */
  initialSyncedTemplateId?: string
  /** Starts a synced template from this task. */
  shareTask?: { taskId: string; projectUid: string }
  /** Opens on this project template. */
  initialProjectTemplateUid?: string
  onOpenBoard: (projectUid: string) => void
  onOpenProjectSettings: (projectUid: string) => void
  onNewProjectFrom: (templateUid: string) => void
  onSaveAsTemplate: (project: ProjectSummary) => void
  onProjectTemplateDeleted: (templateUid: string) => void
}

/** A synced template being edited, with the task a new one starts from. */
interface SelectedSyncedTemplate {
  template: SyncedTemplate
  source?: TaskRecord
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
  const checkTemplates = useCheckTemplates(
    selection.scope === "project" ? selection.projectUid : undefined,
  )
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
      isOfferedLabel(l.id, draft.default_labels) &&
      (!l.ephemeral ||
        draft.default_labels.some((existing) => existing.toLowerCase() === l.id.toLowerCase())),
  )
  const isQuickWin = hasActiveQuickWin(draft.default_labels)

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-line bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-fg">{draft.name || draft.id}</h2>
          <p className="font-mono text-xs text-fg-muted">{draft.id}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {selection.scope === "project" && !isNewRecord ? (
            <Button
              onClick={onToggleDefault}
              size="sm"
              active={isProjectDefault}
            >
              <Star className="size-3" aria-hidden="true" />
              <span>
                {isProjectDefault
                  ? strings.templatesView.clearProjectDefault
                  : strings.templatesView.setAsProjectDefault}
              </span>
            </Button>
          ) : null}

          <Button
            onClick={() => onDuplicate(draft)}
            tooltip={strings.templatesView.duplicateTemplate}
            size="sm"
          >
            <Copy className="size-3" aria-hidden="true" />
            <span>{strings.templatesView.duplicateTemplate}</span>
          </Button>

          <Button
            onClick={() => void handleDelete()}
            onBlur={() => setConfirmDelete(false)}
            size="sm"
            variant={confirmDelete ? "danger" : "secondary"}
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>
              {confirmDelete
                ? strings.templatesView.confirmDelete
                : strings.templatesView.deleteTemplate}
            </span>
          </Button>
        </div>
      </header>

      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.templateName}
            </span>
            <Input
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

            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.templateId}
            </span>
            <Input
              disabled={!isNewRecord}
              value={draft.id}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, id: slugifyTemplateId(event.target.value) }))
              }
              placeholder={strings.templatesView.templateIdPlaceholder}
              className="font-mono"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.titlePrefix}
            </span>
            <Input
              value={draft.title_prefix ?? ""}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  title_prefix: event.target.value || null,
                }))
              }
              placeholder={strings.templatesView.titlePrefixPlaceholder}

            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.defaultType}
            </span>
            <Select
              value={draft.default_type ?? ""}
              options={[
                { value: "", label: `${strings.templatesView.noDefaultChoice} (${fallback.type?.label ?? ""})` },
                ...availableTypes.map((item) => ({ value: item.id, label: item.label })),
              ]}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  default_type: next || null,
                }))}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {strings.templatesView.defaultStatus}
            </span>
            <Select
              value={draft.default_status ?? ""}
              options={[
                { value: "", label: `${strings.templatesView.noDefaultChoice} (${fallback.status?.label ?? ""})` },
                ...availableStatuses.map((st) => ({ value: st.id, label: st.label })),
              ]}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  default_status: next || null,
                }))}
            />
          </label>

          {selection.scope === "project" && activeSubprojects(project?.config).length > 0 ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-secondary">
                {strings.subprojects.label}
              </span>
              <SubprojectSelect
                projectUid={project?.uid}
                config={project?.config}
                ariaLabel={strings.subprojects.label}
                value={draft.default_subproject}
                onChange={(subproject) =>
                  setDraft((prev) => ({ ...prev, default_subproject: subproject ?? undefined }))
                }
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
            <Button
              onClick={() => toggleLabel(QUICK_WIN_LABEL)}
              size="sm"
              active={isQuickWin}
            >
              <LabelIcon labelId={QUICK_WIN_LABEL} />
              <span>{strings.task.quickWin}</span>
            </Button>
            {extraLabels.map((label) => {
              const active = draft.default_labels.some(
                (existing) => existing.toLowerCase() === label.id.toLowerCase(),
              )
              return (
                <Button
                  key={label.id}
                  onClick={() => toggleLabel(label.id)}
                  size="sm"
                  active={active}
                >
                  <LabelIcon labelId={label.id} />
                  <span>{label.label}</span>
                </Button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.templatesView.taskChecks}
          </span>
          <MultiComboBox
            ariaLabel={strings.templatesView.taskChecks}
            placeholder={strings.templatesView.taskChecksPlaceholder}
            emptyMessage={strings.templatesView.taskChecksNone}
            options={checkTemplates.map((template) => ({
              value: template.id,
              label: template.name,
            }))}
            values={(draft.checks ?? []).filter((id) =>
              checkTemplates.some((template) => template.id === id),
            )}
            onChange={(checks) =>
              setDraft((prev) => ({ ...prev, checks: checks.length > 0 ? checks : undefined }))
            }
          />
          <p className="text-xs text-fg-muted">{strings.templatesView.taskChecksHint}</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-secondary">
            {strings.templatesView.bodyTemplate}
          </span>
          <MarkdownEditor
            rows={7}
            value={draft.body}
            onChange={(nextBody) => setDraft((prev) => ({ ...prev, body: nextBody }))}
            ariaLabel={strings.templatesView.bodyTemplate}
            placeholder={strings.templatesView.bodyPlaceholder}
          />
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
          <Button
            disabled={!isDirty}
            onClick={() => setDraft(structuredClone(selection.template))}
            variant="boxless"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{strings.templatesView.discardChanges}</span>
          </Button>
          <Button
            disabled={!isDirty && !isNewRecord}
            onClick={() => void handleSave()}
            variant="primary"
          >
            {strings.templatesView.saveTemplate}
          </Button>
        </div>
      </footer>
    </section>
  )
}

export function TemplatesView({
  projects,
  initialCheckTemplateId,
  initialSyncedTemplateId,
  shareTask,
  initialProjectTemplateUid,
  onOpenBoard,
  onOpenProjectSettings,
  onNewProjectFrom,
  onSaveAsTemplate,
  onProjectTemplateDeleted,
}: TemplatesViewProps) {
  const { data: settings } = useSettings()
  const { data: allTasks = [] } = useTasks({ include_archived: true })
  const { data: templateProjects = [] } = useTemplateProjects()
  const templateProjectTasks = useTemplateProjectTasks()
  // The template last open, unless the page was opened on one.
  const [last] = useState(() =>
    initialCheckTemplateId || initialSyncedTemplateId || shareTask || initialProjectTemplateUid
      ? null
      : loadLastTemplate(),
  )
  const [projectTemplateUid, setProjectTemplateUid] = useState(
    initialProjectTemplateUid ?? (last?.section === "projects" ? last.id : null),
  )
  const openProjectTemplate = templateProjects.find(
    (template) => template.uid === projectTemplateUid,
  )
  const [isNamingTemplate, setIsNamingTemplate] = useState(false)
  useEffect(() => {
    if (projectTemplateUid) {
      saveLastTemplate({ section: "projects", id: projectTemplateUid })
    }
  }, [projectTemplateUid])
  const syncedTemplates = settings?.synced_templates ?? []
  const [syncedSelection, setSyncedSelection] = useState<SelectedSyncedTemplate | null>(() => {
    const source = shareTask
      ? [...allTasks, ...templateProjectTasks].find(
          (record) =>
            record.project_uid === shareTask.projectUid && record.task.id === shareTask.taskId,
        )
      : undefined
    if (source) {
      return { template: syncedTemplateFrom(source), source }
    }
    const template = syncedTemplates.find(
      (item) =>
        item.id === (initialSyncedTemplateId ?? (last?.section === "synced" ? last.id : undefined)),
    )
    return template ? { template } : null
  })
  const updateProjectConfig = useUpdateProjectConfig()
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()

  const { data: usage = {} } = useCheckTemplateUsage()
  const [checkSelection, setCheckSelection] = useState<SelectedCheckTemplate | null>(() => {
    const wantedId = initialCheckTemplateId ?? (last?.section === "checks" ? last.id : undefined)
    const isInitial = (template: CheckTemplate) => template.id === wantedId
    const shared = settings?.check_templates?.find(isInitial)
    if (shared) {
      return { projectUid: null, template: shared }
    }
    const owner = projects.find((project) => project.config.check_templates?.some(isInitial))
    const own = owner?.config.check_templates?.find(isInitial)
    return owner && own ? { projectUid: owner.uid, template: own } : null
  })
  const [foldedSections, setFoldedSections] = useState(loadFoldedSections)
  const [addMenu, setAddMenu] = useState<{
    section: TemplateSectionId
    x: number
    y: number
  } | null>(null)
  const [selectedProjectUid, setSelectedProjectUid] = useState<string>(
    () => checkSelection?.projectUid ?? last?.projectUid ?? projects[0]?.uid ?? "",
  )
  const [selection, setSelection] = useState<SelectedTarget | null>(() => {
    if (last?.section === "tasks") {
      const owner = projects.find((project) => project.uid === last.projectUid)
      const template = (owner?.config.templates ?? settings?.global_templates)?.find(
        (item) => item.id === last.id,
      )
      if (template) {
        return owner
          ? { scope: "project", projectUid: owner.uid, templateId: template.id, template }
          : { scope: "global", templateId: template.id, template }
      }
    }
    const firstGlobal = settings?.global_templates[0]
    return firstGlobal
      ? { scope: "global", templateId: firstGlobal.id, template: firstGlobal }
      : null
  })

  const activeProject =
    projects.find((project) => project.uid === selectedProjectUid) ?? projects[0]
  const globalTemplates = settings?.global_templates ?? []
  const projectTemplates = activeProject?.config.templates ?? []
  const globalCheckTemplates = settings?.check_templates ?? []
  const projectCheckTemplates = activeProject?.config.check_templates ?? []

  const remember = (section: TemplateSectionId, id: string | null, projectUid?: string | null) => {
    if (id) {
      saveLastTemplate({ section, id, ...(projectUid ? { projectUid } : {}) })
    }
  }

  const selectCheckTemplate = (next: SelectedCheckTemplate) => {
    remember("checks", next.template.id, next.projectUid)
    setProjectTemplateUid(null)
    setSyncedSelection(null)
    setCheckSelection(next)
  }

  const selectSyncedTemplate = (next: SelectedSyncedTemplate) => {
    remember("synced", next.template.id)
    setProjectTemplateUid(null)
    setCheckSelection(null)
    setSyncedSelection(next)
  }

  const selectTaskTemplate = (next: SelectedTarget) => {
    remember("tasks", next.templateId, next.scope === "project" ? next.projectUid : null)
    setProjectTemplateUid(null)
    setCheckSelection(null)
    setSyncedSelection(null)
    setSelection(next)
  }

  const createCheckTemplate = (projectUid: string | null) =>
    selectCheckTemplate({
      projectUid,
      template: {
        id: "",
        name: strings.templatesView.newCheckTemplateName,
        sections: { main: [{ items: [{ id: "m-1", text: "" }] }], sub: [] },
      },
    })

  const toggleSection = (section: TemplateSectionId) => {
    const next = foldedSections.includes(section)
      ? foldedSections.filter((id) => id !== section)
      : [...foldedSections, section]
    setFoldedSections(next)
    saveFoldedSections(next)
  }

  const handleCreateGlobal = () => {
    const template = makeBlankTemplate(globalTemplates.length + 1)
    selectTaskTemplate({ scope: "global", templateId: null, template })
  }

  const handleCreateProject = () => {
    if (!activeProject) {
      return
    }
    const template = makeBlankTemplate(projectTemplates.length + 1)
    selectTaskTemplate({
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

  const handleReorderGlobalChecks = (activeId: string, overId: string) => {
    const reordered = moveItemById(globalCheckTemplates, activeId, overId)
    if (settings && reordered) {
      saveSettings
        .mutateAsync({ ...settings, check_templates: reordered })
        .catch(reportReorderFailure)
    }
  }

  const handleReorderProjectChecks = (activeId: string, overId: string) => {
    const reordered = moveItemById(projectCheckTemplates, activeId, overId)
    if (activeProject && reordered) {
      updateProjectConfig
        .mutateAsync({
          projectUid: activeProject.uid,
          config: { ...activeProject.config, check_templates: reordered },
        })
        .catch(reportReorderFailure)
    }
  }

  const handleReorderSynced = (activeId: string, overId: string) => {
    const reordered = moveItemById(syncedTemplates, activeId, overId)
    if (settings && reordered) {
      saveSettings
        .mutateAsync({ ...settings, synced_templates: reordered })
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

  const checkEditorKey = checkSelection
    ? `check:${checkSelection.projectUid ?? "all"}:${checkSelection.template.id || checkSelection.template.name}`
    : "none"

  const renderGroup = <Item extends { id: string; name: string }>({
    heading,
    items,
    onReorder,
    isActive,
    onSelect,
    trailing,
  }: {
    heading?: string
    items: ReadonlyArray<Item>
    onReorder: (activeId: string, overId: string) => void
    isActive: (item: Item) => boolean
    onSelect: (item: Item) => void
    trailing?: (item: Item) => ReactNode
  }) => (
    <div className="flex flex-col gap-0.5">
      {heading ? (
        <h3 className="px-2 pt-1.5 pb-0.5 text-xs font-medium text-fg-muted">{heading}</h3>
      ) : null}
      {items.length === 0 ? (
        <p className="px-2 py-1 text-xs text-fg-muted">
          {strings.templatesView.noTemplatesInGroup}
        </p>
      ) : (
        <SortableList
          itemIds={items.map((item) => item.id)}
          withKeyboard
          wholeRow
          onReorder={onReorder}
        >
          {items.map((item) => (
            <SortableTemplateButton
              key={item.id}
              template={item}
              active={isActive(item)}
              onSelect={() => onSelect(item)}
              trailing={trailing?.(item)}
            />
          ))}
        </SortableList>
      )}
    </div>
  )

  const renderSection = (
    section: TemplateSectionId,
    count: number,
    addLabel: string,
    groups: ReactNode,
  ) => (
    <CollapsibleSection
      look="bar"
      title={strings.templatesView.sections[section]}
      count={count}
      open={!foldedSections.includes(section)}
      onOpenChange={() => toggleSection(section)}
      actions={
        <Button
          aria-label={addLabel}
          tooltip={addLabel}
          aria-haspopup={section === "synced" ? undefined : "menu"}
          variant="ghost"
          size="icon-sm"
          onClick={(event) => {
            // A synced template is always for several projects: there is no scope to pick.
            if (section === "synced") {
              selectSyncedTemplate({ template: blankSyncedTemplate() })
              return
            }
            const rect = event.currentTarget.getBoundingClientRect()
            setAddMenu({ section, x: rect.left, y: rect.bottom + 4 })
          }}
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </Button>
      }
    >
      <div className="flex flex-col gap-1 pb-2">{groups}</div>
    </CollapsibleSection>
  )

  const usageLabel = (template: CheckTemplate) =>
    usage[template.id] ? (
      <span className="text-xs text-fg-muted tabular-nums">
        {strings.templatesView.inUse(usage[template.id])}
      </span>
    ) : null
  const isActiveCheck = (projectUid: string | null, template: CheckTemplate) =>
    !openProjectTemplate &&
    checkSelection?.projectUid === projectUid &&
    checkSelection.template.id === template.id

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden p-6">
      <div>
        <h1 className="text-xl font-semibold text-fg">{strings.templatesView.title}</h1>
        <p className="mt-1 text-sm text-fg-secondary">{strings.templatesView.subtitle}</p>
      </div>

      <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
        <aside className="koma-scroll flex w-72 shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
          {activeProject ? (
            <Select
              ariaLabel={strings.newTaskModal.projectLabel}
              value={activeProject.uid}
              size="sm"
              className="w-full shrink-0"
              options={projects.map((project) => ({ value: project.uid, label: project.name }))}
              onChange={setSelectedProjectUid}
            />
          ) : null}

          {renderSection(
            "tasks",
            globalTemplates.length + projectTemplates.length,
            strings.templatesView.newTaskTemplate,
            <>
              {renderGroup({
                heading: strings.templatesView.allProjectsHeading,
                items: globalTemplates,
                onReorder: handleReorderGlobal,
                isActive: (template) =>
                  !openProjectTemplate &&
                  !checkSelection &&
                  !syncedSelection &&
                  selection?.scope === "global" &&
                  selection.templateId === template.id,
                onSelect: (template) =>
                  selectTaskTemplate({ scope: "global", templateId: template.id, template }),
              })}
              {activeProject
                ? renderGroup({
                    heading: strings.templatesView.onlyInHeading(activeProject.name),
                    items: projectTemplates,
                    onReorder: handleReorderProject,
                    isActive: (template) =>
                      !openProjectTemplate &&
                      !checkSelection &&
                      !syncedSelection &&
                  !syncedSelection &&
                      selection?.scope === "project" &&
                      selection.projectUid === activeProject.uid &&
                      selection.templateId === template.id,
                    onSelect: (template) =>
                      selectTaskTemplate({
                        scope: "project",
                        projectUid: activeProject.uid,
                        templateId: template.id,
                        template,
                      }),
                    trailing: (template) =>
                      activeProject.config.default_template === template.id ? (
                        <span data-tone="signature" className="fui-badge">
                          {strings.templatesView.defaultBadge}
                        </span>
                      ) : null,
                  })
                : null}
            </>,
          )}

          {renderSection(
            "synced",
            syncedTemplates.length,
            strings.synced.newTemplate,
            renderGroup({
              items: syncedTemplates,
              onReorder: handleReorderSynced,
              isActive: (template) =>
                !openProjectTemplate && syncedSelection?.template.id === template.id,
              onSelect: (template) => selectSyncedTemplate({ template }),
              trailing: (template) => (
                <span className="text-xs text-fg-muted tabular-nums">
                  {strings.synced.taskCount(tasksFollowing(allTasks, template.id).length)}
                </span>
              ),
            }),
          )}

          {renderSection(
            "checks",
            globalCheckTemplates.length + projectCheckTemplates.length,
            strings.templatesView.newCheckTemplate,
            <>
              {renderGroup({
                heading: strings.templatesView.allProjectsHeading,
                items: globalCheckTemplates,
                onReorder: handleReorderGlobalChecks,
                isActive: (template) => isActiveCheck(null, template),
                onSelect: (template) => selectCheckTemplate({ projectUid: null, template }),
                trailing: usageLabel,
              })}
              {activeProject
                ? renderGroup({
                    heading: strings.templatesView.onlyInHeading(activeProject.name),
                    items: projectCheckTemplates,
                    onReorder: handleReorderProjectChecks,
                    isActive: (template) => isActiveCheck(activeProject.uid, template),
                    onSelect: (template) =>
                      selectCheckTemplate({ projectUid: activeProject.uid, template }),
                    trailing: usageLabel,
                  })
                : null}
            </>,
          )}

          {renderSection(
            "projects",
            templateProjects.length,
            strings.projectTemplates.newTemplate,
            templateProjects.length === 0 ? (
              <p className="px-2 py-1 text-xs text-fg-muted">
                {strings.templatesView.noTemplatesInGroup}
              </p>
            ) : (
              <div className="flex flex-col gap-0.5">
                {templateProjects.map((template) => (
                  <ListRow
                    key={template.uid}
                    role="button"
                    // In line with the rows above, which have a grip.
                    className="pl-[calc(var(--fui-row-pad-x)+8px)]!"
                    selected={openProjectTemplate?.uid === template.uid}
                    title={template.name}
                    meta={
                      <span className="text-xs text-fg-muted tabular-nums">
                        {strings.synced.taskCount(
                          templateProjectTasks.filter((row) => row.project_uid === template.uid)
                            .length,
                        )}
                      </span>
                    }
                    onClick={() => setProjectTemplateUid(template.uid)}
                  />
                ))}
              </div>
            ),
          )}
        </aside>

        {openProjectTemplate ? (
          <ProjectTemplateCard
            key={openProjectTemplate.uid}
            template={openProjectTemplate}
            onOpenBoard={() => onOpenBoard(openProjectTemplate.uid)}
            onOpenSettings={() => onOpenProjectSettings(openProjectTemplate.uid)}
            onNewProject={() => onNewProjectFrom(openProjectTemplate.uid)}
            onDeleted={() => {
              setProjectTemplateUid(null)
              onProjectTemplateDeleted(openProjectTemplate.uid)
            }}
          />
        ) : syncedSelection ? (
          <SyncedTemplateEditorCard
            key={`synced:${syncedSelection.template.id || (syncedSelection.source?.internal_uid ?? "new")}`}
            template={syncedSelection.template}
            source={syncedSelection.source}
            projects={projects}
            templates={templateProjects}
            allTasks={allTasks}
            templateTasks={templateProjectTasks}
            onSaved={(template) => setSyncedSelection({ template })}
            onDeleted={() => setSyncedSelection(null)}
          />
        ) : checkSelection ? (
          <CheckTemplateEditorCard
            key={checkEditorKey}
            template={checkSelection.template}
            projectUid={checkSelection.projectUid}
            scopeName={
              checkSelection.projectUid === null
                ? strings.templatesView.allProjectsHeading
                : strings.templatesView.onlyInHeading(
                    projects.find((project) => project.uid === checkSelection.projectUid)?.name ??
                      "",
                  )
            }
            usageCount={usage[checkSelection.template.id] ?? 0}
            onSaved={(template) =>
              setCheckSelection({ projectUid: checkSelection.projectUid, template })
            }
            onDeleted={() => setCheckSelection(null)}
            onDuplicate={(draft) =>
              setCheckSelection({
                projectUid: checkSelection.projectUid,
                template: { ...structuredClone(draft), id: "", name: `${draft.name} Copy` },
              })
            }
          />
        ) : selection ? (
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

      {addMenu ? (
        <ContextMenu
          x={addMenu.x}
          y={addMenu.y}
          onClose={() => setAddMenu(null)}
          groups={addMenu.section === "projects" ? [
            {
              id: "project-template",
              items: [
                {
                  id: "blank",
                  label: strings.projectTemplates.newBlank,
                  onSelect: () => setIsNamingTemplate(true),
                },
                {
                  id: "from-project",
                  label: strings.projectTemplates.fromProject,
                  disabled: projects.length === 0,
                  submenu: projects.map((project) => ({
                    id: project.uid,
                    label: project.name,
                    onSelect: () => onSaveAsTemplate(project),
                  })),
                },
              ],
            },
          ] : [
            {
              id: "scope",
              items: [
                {
                  id: "all",
                  label: strings.templatesView.newForAllProjects,
                  onSelect: () =>
                    addMenu.section === "tasks" ? handleCreateGlobal() : createCheckTemplate(null),
                },
                ...(activeProject
                  ? [
                      {
                        id: "project",
                        label: strings.templatesView.onlyInHeading(activeProject.name),
                        onSelect: () =>
                          addMenu.section === "tasks"
                            ? handleCreateProject()
                            : createCheckTemplate(activeProject.uid),
                      },
                    ]
                  : []),
              ],
            },
          ]}
        />
      ) : null}

      <AnimatePresence>
        {isNamingTemplate ? (
          <NewProjectTemplateDialog
            onClose={() => setIsNamingTemplate(false)}
            onCreated={(template) => {
              remember("projects", template.uid)
              onOpenBoard(template.uid)
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { motion } from "motion/react"
import { AlertTriangle, FileText, Link2, Plus, X } from "lucide-react"
import { addTaskFile, formatApiError, pickFile } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { Template } from "../bindings/Template"
import { withDescriptionIntro } from "../checkFollowUp"
import {
  applyTemplateToNewTaskDraft,
  buildInitialNewTaskDraft,
  evaluateTemplateSwitch,
  type NewTaskDraft,
} from "../draftState"
import { normalizeInitialRelated } from "../newTaskLauncher"
import { useCreateTask, useSettings, useTaskFileMutation } from "../queries"
import {
  functionKeyLabel,
  isPlainEnterSubmit,
  jumpToDescription,
  matchNewTaskModalShortcut,
} from "../shortcuts"
import { strings } from "../strings"
import { activeSubprojects, findActiveSubproject } from "../subprojects"
import { SimilarWhileTyping } from "./SimilarWhileTyping"
import { SubprojectSelect } from "./SubprojectControls"
import { mergeTemplates } from "../templateOrder"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useToast } from "../toast"
import { taskNotificationTarget } from "../notificationTargets"
import { MarkdownEditor } from "./MarkdownEditor"
import { StructuredDescriptionEditor } from "./StructuredDescriptionEditor"
import { isStructuredTemplate } from "../templateStructure"
import { PrioritySlider } from "./PrioritySlider"
import { ProjectIcon } from "./ProjectIcon"
import { getProjectColor, projectColorStyle } from "../projectColor"
import { tintedBadgeStyle } from "../taxonomyColors"
import { TaskPicker } from "./TaskPicker"
import { TaskId, TaskReference } from "./TaskReference"
import { useAutoGrow } from "../useAutoGrow"
import { filesFromPaste, pendingFromFiles, type PendingTaskFile } from "../pastedFiles"
import { PasteFileButton } from "./PasteFileButton"
import { TaskLabelsRow } from "./TaskLabelsRow"

interface NewTaskModalProps {
  projects: ProjectSummary[]
  allTasks: TaskRecord[]
  defaultProjectUid: string | null
  /** Status that wins over the template's default, e.g. when created from a board column. */
  statusOverride?: string | null
  /** Type that wins over the template's default, e.g. from a column's New Task With Type menu. */
  typeOverride?: string | null
  /** Parent Task to start with, e.g. the task a follow-up continues. */
  initialParent?: string | null
  /** Related task IDs to start with, e.g. when launched via Create Related…. */
  initialRelated?: ReadonlyArray<string> | null
  /** Template to start from instead of the project default. */
  initialTemplateId?: string | null
  /** Subproject to preselect, when it belongs to the starting project. */
  initialSubproject?: string | null
  /** Text the description starts with, above or in the first section of the template. */
  descriptionIntro?: string | null
  onClose: () => void
  onCreated: (record: TaskRecord) => void
}

function mergeProjectTemplates(
  globalTemplates: ReadonlyArray<Template>,
  project: ProjectSummary | undefined,
): Template[] {
  return mergeTemplates(globalTemplates, project?.config.templates ?? [])
}

function withKeyHint(label: string, keyLabel: string | null): string {
  return keyLabel ? `${label} (${keyLabel})` : label
}


const fileButtonClass =
  "inline-flex h-7 items-center gap-1 rounded border border-line bg-input px-2 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
export function NewTaskModal({
  projects,
  allTasks,
  defaultProjectUid,
  statusOverride = null,
  typeOverride = null,
  initialParent = null,
  initialRelated = null,
  initialTemplateId = null,
  initialSubproject = null,
  descriptionIntro = null,
  onClose,
  onCreated,
}: NewTaskModalProps) {
  const { data: settings } = useSettings()
  const createTask = useCreateTask()
  const { pushToast } = useToast()

  const initialProject =
    (defaultProjectUid
      ? projects.find((p) => p.uid === defaultProjectUid)
      : undefined) ?? projects[0]

  const initialTemplates = useMemo(
    () => mergeProjectTemplates(settings?.global_templates ?? [], initialProject),
    [settings?.global_templates, initialProject],
  )

  const keepOverrides = (nextDraft: NewTaskDraft): NewTaskDraft => {
    const project = projects.find((p) => p.uid === nextDraft.projectUid)
    const keepStatus =
      statusOverride !== null && project?.config.statuses.some((s) => s.id === statusOverride)
    const keepType =
      typeOverride !== null && project?.config.types.some((t) => t.id === typeOverride)
    return {
      ...nextDraft,
      status: keepStatus && statusOverride ? statusOverride : nextDraft.status,
      taskType: keepType && typeOverride ? typeOverride : nextDraft.taskType,
    }
  }

  const resolvedInitialSubproject =
    findActiveSubproject(initialProject?.config, initialSubproject)?.id ?? null
  const [typeManuallySet, setTypeManuallySet] = useState(false)
  const [folderSubprojectActive, setFolderSubprojectActive] = useState(
    () => resolvedInitialSubproject !== null,
  )
  const [manualSubprojectChanged, setManualSubprojectChanged] = useState(false)
  const preserveSubproject = manualSubprojectChanged || folderSubprojectActive
  const [draft, setDraft] = useState<NewTaskDraft>(() => {
    const initialDraft = buildInitialNewTaskDraft(
      initialProject,
      initialTemplates,
      initialTemplateId,
      settings?.default_template ?? null,
      settings,
      typeOverride,
    )
    const normalizedRelated = normalizeInitialRelated(initialRelated)
    return keepOverrides({
      ...initialDraft,
      description: descriptionIntro
        ? withDescriptionIntro(
            initialTemplates.find((template) => template.id === initialDraft.templateId),
            initialDraft.description,
            descriptionIntro,
          )
        : initialDraft.description,
      parent: initialParent ?? "",
      related: normalizedRelated.length > 0 ? normalizedRelated : initialDraft.related,
      subproject: resolvedInitialSubproject ?? initialDraft.subproject,
    })
  })
  const [pendingTemplateConfirm, setPendingTemplateConfirm] = useState<{
    open: boolean
    targetId: string | null
  }>({ open: false, targetId: null })
  // Files linked or pasted before the task exists; attached right after it is created.
  const [pendingFiles, setPendingFiles] = useState<PendingTaskFile[]>([])
  const fileMutation = useTaskFileMutation()
  const addPasted = async (pasted: File[]) => {
    const pending = await pendingFromFiles(pasted)
    setPendingFiles((prev) => [...prev, ...pending])
  }
  const linkExistingFile = async () => {
    const picked = await pickFile(strings.taskFiles.linkDialogTitle, selectedProject?.path)
    if (picked) {
      const name = picked.split(/[\\/]/).pop() ?? picked
      setPendingFiles((prev) => [...prev, { key: `link-${picked}`, name, input: { path: picked } }])
    }
  }
  const titleRef = useRef<HTMLTextAreaElement | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const descriptionRef = useRef<HTMLDivElement | null>(null)
  const submittingRef = useRef(false)

  // Grow the title field with its content so long titles stay fully visible.
  useAutoGrow(titleRef, draft.title)

  const selectedProject =
    projects.find((p) => p.uid === draft.projectUid) ?? projects[0]

  const availableTemplates = useMemo(
    () => mergeProjectTemplates(settings?.global_templates ?? [], selectedProject),
    [settings?.global_templates, selectedProject],
  )
  const selectedTemplate =
    availableTemplates.find((template) => template.id === draft.templateId) ?? null

  const blockerCandidates = useMemo(
    () => allTasks.filter((rec) => !draft.blockedBy.includes(rec.task.id)),
    [allTasks, draft.blockedBy],
  )

  const relatedCandidates = useMemo(
    () => allTasks.filter((rec) => !draft.related.includes(rec.task.id)),
    [allTasks, draft.related],
  )

  const handleProjectChange = (nextProjectUid: string) => {
    const nextProj = projects.find((p) => p.uid === nextProjectUid)
    const nextTemplates = mergeProjectTemplates(
      settings?.global_templates ?? [],
      nextProj,
    )
    setPendingTemplateConfirm({ open: false, targetId: null })
    setTypeManuallySet(false)
    setManualSubprojectChanged(false)
    setFolderSubprojectActive(false)
    setDraft(
      keepOverrides(
        buildInitialNewTaskDraft(
          nextProj,
          nextTemplates,
          null,
          settings?.default_template ?? null,
          settings,
          typeOverride,
        ),
      ),
    )
  }

  const handleTemplateSelect = (nextTemplateId: string) => {
    const target = nextTemplateId
      ? availableTemplates.find((t) => t.id === nextTemplateId) ?? null
      : null
    const decision = evaluateTemplateSwitch(
      draft,
      target,
      false,
      typeManuallySet,
      preserveSubproject,
    )
    if (decision.kind === "apply") {
      setPendingTemplateConfirm({ open: false, targetId: null })
      setDraft(decision.nextDraft)
    } else {
      setPendingTemplateConfirm({ open: true, targetId: decision.pendingTemplateId })
    }
  }

  const resolvePendingTemplate = (replaceDescription: boolean) => {
    const target = pendingTemplateConfirm.targetId
      ? availableTemplates.find((t) => t.id === pendingTemplateConfirm.targetId) ?? null
      : null
    setDraft((prev) =>
      applyTemplateToNewTaskDraft(
        prev,
        target,
        replaceDescription,
        typeManuallySet,
        preserveSubproject,
      ),
    )
    setPendingTemplateConfirm({ open: false, targetId: null })
  }

  const toggleLabel = (labelId: string) => {
    setDraft((prev) => {
      const exists = prev.labels.some(
        (existing) => existing.toLowerCase() === labelId.toLowerCase(),
      )
      return {
        ...prev,
        labels: exists
          ? prev.labels.filter((existing) => existing.toLowerCase() !== labelId.toLowerCase())
          : [...prev.labels, labelId],
      }
    })
  }

  const projectTypes = selectedProject?.config.types

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose()
        return
      }
      const shortcut = matchNewTaskModalShortcut(event)
      if (!shortcut) {
        return
      }
      event.preventDefault()
      if (shortcut.kind === "submit") {
        formRef.current?.requestSubmit()
      } else if (shortcut.kind === "template") {
        const template = availableTemplates[shortcut.index]
        if (template) {
          handleTemplateSelect(template.id)
        }
      } else {
        const taskType = projectTypes?.[shortcut.index]
        if (taskType) {
          setTypeManuallySet(true)
          setDraft((prev) => ({ ...prev, taskType: taskType.id }))
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submittingRef.current || !selectedProject || !draft.title.trim()) {
      return
    }
    submittingRef.current = true
    try {
      const created = await createTask.mutateAsync({
        project_uid: selectedProject.uid,
        title: draft.title.trim(),
        description: draft.description,
        type: draft.taskType,
        status: draft.status,
        priority: draft.priority,
        labels: draft.labels,
        template_id: draft.templateId,
        parent: draft.parent.trim() || null,
        blocked_by: draft.blockedBy,
        related: draft.related,
        subproject: draft.subproject ?? undefined,
      })
      let withFiles = created
      for (const pending of pendingFiles) {
        try {
          withFiles = await fileMutation.mutateAsync({
            run: () => addTaskFile(created.task.id, created.project_uid, pending.input),
          })
        } catch (error) {
          pushToast({
            tone: "error",
            title: strings.taskFiles.failedTitle,
            message: `${pending.name}: ${formatApiError(error)}`,
          })
        }
      }
      const targetProjectName = selectedProject?.name ?? created.project_name
      pushToast({
        tone: "success",
        title: strings.newTaskModal.createdToastTitle,
        message: `${created.task.id} — ${created.task.title}`,
        detail: targetProjectName,
        target: taskNotificationTarget(created.task.id, targetProjectName, created.project_uid),
      })
      onCreated(withFiles)
    } catch (error) {
      submittingRef.current = false
      pushToast({
        tone: "error",
        title: strings.newTaskModal.createFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const selectedProjectTasks = useMemo(
    () =>
      selectedProject
        ? allTasks.filter((record) => record.project_uid === selectedProject.uid)
        : [],
    [allTasks, selectedProject],
  )
  const selectedProjectColor = getProjectColor(selectedProject?.config)

  return (
    <motion.div
      {...BACKDROP_MOTION}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-4"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        role="dialog"
        aria-modal="true"
        aria-label={strings.newTaskModal.title}
        style={projectColorStyle(selectedProjectColor)}
        className={`flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl ${
          selectedProjectColor ? "koma-project-accent-top" : ""
        }`}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="shrink-0 text-base font-semibold text-fg">{strings.newTaskModal.title}</h2>
            {selectedProject ? (
              <span
                style={tintedBadgeStyle(selectedProjectColor)}
                className={`inline-flex min-w-0 items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium ${
                  selectedProjectColor
                    ? "koma-tinted-badge"
                    : "border-line bg-input text-fg-secondary"
                }`}
              >
                <ProjectIcon config={selectedProject.config} projectUid={selectedProject.uid} className="size-3.5" />
                <span className="truncate">{selectedProject.name}</span>
                <span className="shrink-0 font-mono text-[11px] opacity-85">
                  {selectedProject.prefix}
                </span>
              </span>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={strings.actions.cancel}
            title={strings.actions.cancel}
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        {!selectedProject ? (
          <div className="p-6 text-sm text-fg-secondary">
            {strings.newTaskModal.noProjectsNotice}
          </div>
        ) : (
          <form
            ref={formRef}
            onKeyDown={(event) => jumpToDescription(event, descriptionRef.current)}
            onSubmit={(e) => void handleSubmit(e)}
            onPaste={(event) => {
              const pasted = filesFromPaste(event.clipboardData)
              if (pasted.length > 0) {
                event.preventDefault()
                void addPasted(pasted)
              }
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.projectLabel}
                  </span>
                  <select
                    value={selectedProject.uid}
                    onChange={(event) => handleProjectChange(event.target.value)}
                    className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                  >
                    {projects.map((proj) => (
                      <option key={proj.uid} value={proj.uid}>
                        {proj.name} ({proj.prefix})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.templateLabel}
                  </span>
                  <select
                    value={draft.templateId ?? ""}
                    onChange={(event) => handleTemplateSelect(event.target.value)}
                    className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                  >
                    <option value="">{strings.newTaskModal.noTemplate}</option>
                    {availableTemplates.map((tmpl, index) => (
                      <option key={tmpl.id} value={tmpl.id}>
                        {withKeyHint(tmpl.name, functionKeyLabel(index, false))}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {pendingTemplateConfirm.open ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-warning-border bg-warning-soft p-3">
                  <div className="flex items-start gap-2 text-xs text-fg">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold">{strings.newTaskModal.confirmTemplateTitle}</p>
                      <p className="mt-0.5 text-fg-secondary">
                        {strings.newTaskModal.confirmTemplateBody}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => resolvePendingTemplate(false)}
                      className="h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg transition-colors hover:border-line-strong hover:bg-input-hover"
                    >
                      {strings.newTaskModal.keepMyText}
                    </button>
                    <button
                      type="button"
                      onClick={() => resolvePendingTemplate(true)}
                      className="h-7 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
                    >
                      {strings.newTaskModal.replaceDescription}
                    </button>
                  </div>
                </div>
              ) : null}

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.newTaskModal.titleLabel}
                </span>
                <textarea
                  ref={titleRef}
                  required
                  autoFocus
                  rows={1}
                  value={draft.title}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      title: event.target.value.replace(/\r?\n/g, " "),
                    }))
                  }
                  onKeyDown={(event) => {
                    if (
                      isPlainEnterSubmit({
                        key: event.key,
                        ctrlKey: event.ctrlKey,
                        metaKey: event.metaKey,
                        altKey: event.altKey,
                        shiftKey: event.shiftKey,
                        isComposing: event.nativeEvent.isComposing,
                      })
                    ) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder={strings.newTaskModal.titlePlaceholder}
                  className="min-h-9 resize-none overflow-hidden rounded-lg border border-line bg-input px-3 py-[7px] text-sm leading-5 text-fg placeholder:text-fg-muted"
                />
              </label>

              <SimilarWhileTyping title={draft.title} projectUid={selectedProject?.uid} />

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.typeLabel}
                  </span>
                  <select
                    value={draft.taskType}
                    onChange={(event) => {
                      setTypeManuallySet(true)
                      setDraft((prev) => ({ ...prev, taskType: event.target.value }))
                    }}
                    className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                  >
                    {selectedProject.config.types.map((item, index) => (
                      <option key={item.id} value={item.id}>
                        {withKeyHint(item.label, functionKeyLabel(index, true))}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.statusLabel}
                  </span>
                  <select
                    value={draft.status}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, status: event.target.value }))
                    }
                    className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                  >
                    {selectedProject.config.statuses.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.newTaskModal.priorityLabel}
                </span>
                <PrioritySlider
                  value={draft.priority}
                  onChange={(nextPriority) =>
                    setDraft((prev) => ({ ...prev, priority: nextPriority }))
                  }
                />
              </div>

              {activeSubprojects(selectedProject?.config).length > 0 ? (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.subprojects.label}
                  </span>
                  <SubprojectSelect
                    projectUid={selectedProject?.uid}
                    config={selectedProject?.config}
                    ariaLabel={strings.subprojects.label}
                    value={draft.subproject}
                    onChange={(subproject) => {
                      setManualSubprojectChanged(true)
                      setFolderSubprojectActive(false)
                      setDraft((prev) => ({ ...prev, subproject }))
                    }}
                  />
                </label>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.newTaskModal.labelsLabel}
                </span>
                <TaskLabelsRow
                  project={selectedProject}
                  projectTasks={selectedProjectTasks}
                  selectedLabels={draft.labels}
                  onToggle={toggleLabel}
                  onLabelRemoved={(id) =>
                    setDraft((prev) => ({
                      ...prev,
                      labels: prev.labels.filter(
                        (existing) => existing.toLowerCase() !== id.toLowerCase(),
                      ),
                    }))
                  }
                  size="md"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.parentLabel}
                  </span>
                  <TaskPicker
                    value={draft.parent || null}
                    candidates={allTasks}
                    scopeProjectUid={selectedProject?.uid ?? null}
                    placeholder={strings.newTaskModal.noParent}
                    ariaLabel={strings.newTaskModal.parentLabel}
                    onPick={(taskId) => setDraft((prev) => ({ ...prev, parent: taskId }))}
                    onClear={() => setDraft((prev) => ({ ...prev, parent: "" }))}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.newTaskModal.blockedByLabel}
                  </span>
                  <TaskPicker
                    value={null}
                    candidates={blockerCandidates}
                    scopeProjectUid={selectedProject?.uid ?? null}
                    placeholder={strings.newTaskModal.addBlockerPlaceholder}
                    ariaLabel={strings.newTaskModal.blockedByLabel}
                    onPick={(taskId) =>
                      setDraft((prev) =>
                        prev.blockedBy.includes(taskId)
                          ? prev
                          : { ...prev, blockedBy: [...prev.blockedBy, taskId] },
                      )
                    }
                  />
                </label>
              </div>

              {draft.blockedBy.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {draft.blockedBy.map((blockerId) => (
                    <TaskReference
                      key={blockerId}
                      taskId={blockerId}
                      className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded border border-danger-border bg-danger-soft px-2 font-mono text-[11px] text-danger"
                    >
                      <TaskId id={blockerId} />
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`${strings.actions.dismiss} ${blockerId}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            blockedBy: prev.blockedBy.filter((b) => b !== blockerId),
                          }))
                        }
                        className="rounded hover:text-fg"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </TaskReference>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.newTaskModal.relatedLabel}
                </span>
                <TaskPicker
                  value={null}
                  candidates={relatedCandidates}
                  scopeProjectUid={selectedProject?.uid ?? null}
                  placeholder={strings.newTaskModal.addRelatedPlaceholder}
                  ariaLabel={strings.newTaskModal.relatedLabel}
                  onPick={(taskId) =>
                    setDraft((prev) =>
                      prev.related.includes(taskId)
                        ? prev
                        : { ...prev, related: [...prev.related, taskId] },
                    )
                  }
                />
                {draft.related.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {draft.related.map((relatedId) => (
                      <TaskReference
                        key={relatedId}
                        taskId={relatedId}
                        className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded border border-line bg-input px-2 font-mono text-[11px] text-fg-secondary"
                      >
                        <TaskId id={relatedId} />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={`${strings.actions.dismiss} ${relatedId}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              related: prev.related.filter((id) => id !== relatedId),
                            }))
                          }
                          className="rounded hover:text-fg"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </TaskReference>
                    ))}
                  </div>
                ) : null}
              </div>

              <div ref={descriptionRef} className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.newTaskModal.descriptionLabel}
                </span>

                {selectedTemplate && isStructuredTemplate(selectedTemplate) ? (
                  <StructuredDescriptionEditor
                    template={selectedTemplate}
                    value={draft.description}
                    onChange={(nextDesc) =>
                      setDraft((prev) => ({ ...prev, description: nextDesc }))
                    }
                    onSubmitShortcut={() => formRef.current?.requestSubmit()}
                    allTasks={allTasks}
                    currentProjectUid={draft.projectUid}
                  />
                ) : (
                  <MarkdownEditor
                    value={draft.description}
                    onChange={(nextDesc) =>
                      setDraft((prev) => ({ ...prev, description: nextDesc }))
                    }
                    onSubmitShortcut={() => formRef.current?.requestSubmit()}
                    allTasks={allTasks}
                    currentProjectUid={draft.projectUid}
                    rows={5}
                    ariaLabel={strings.newTaskModal.descriptionLabel}
                    placeholder={strings.newTaskModal.descriptionPlaceholder}
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg-secondary">
                    {strings.taskFiles.heading}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <PasteFileButton onFiles={(pasted) => void addPasted(pasted)} />
                    <button
                      type="button"
                      onClick={() => void linkExistingFile()}
                      className={fileButtonClass}
                    >
                      <Link2 className="size-3.5" aria-hidden="true" />
                      <span>{strings.taskFiles.linkFile}</span>
                    </button>
                  </div>
                </div>
                {pendingFiles.length > 0 ? (
                  <ul className="flex flex-col gap-1">
                    {pendingFiles.map((pending) => (
                      <li
                        key={pending.key}
                        className="flex h-7 items-center gap-1.5 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
                      >
                        <FileText className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{pending.name}</span>
                        <button
                          type="button"
                          aria-label={`${strings.taskFiles.remove}: ${pending.name}`}
                          title={strings.taskFiles.remove}
                          onClick={() =>
                            setPendingFiles((prev) => prev.filter((p) => p.key !== pending.key))
                          }
                          className="shrink-0 text-fg-muted hover:text-fg"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-[11px] text-fg-muted">{strings.taskFiles.pendingHint}</p>
              </div>
            </div>

            <footer className="flex shrink-0 items-center justify-between border-t border-line px-5 py-3">
              <span className="text-xs text-fg-muted">{strings.markdown.mentionHint}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
                >
                  {strings.actions.cancel}
                </button>
                <button
                  type="submit"
                  title={withKeyHint(strings.newTaskModal.createButton, "Ctrl+Enter")}
                  disabled={!draft.title.trim() || createTask.isPending}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{strings.newTaskModal.createButton}</span>
                </button>
              </div>
            </footer>
          </form>
        )}
      </motion.div>
    </motion.div>
  )
}

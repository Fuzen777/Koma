import { useState, type ReactNode } from "react"
import { AnimatePresence } from "motion/react"
import { RotateCcw, Trash2 } from "lucide-react"
import { Badge, Button, Input, Select, ToggleSwitch } from "@fuzen/ui/react"
import {
  deleteSyncedTemplate,
  formatApiError,
  previewSyncedLinks,
  saveSyncedTemplate,
} from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { SharedField } from "../bindings/SharedField"
import type { SyncedLinkPreview } from "../bindings/SyncedLinkPreview"
import type { SyncedTaskLink } from "../bindings/SyncedTaskLink"
import type { SyncedTemplate } from "../bindings/SyncedTemplate"
import type { TaskRecord } from "../bindings/TaskRecord"
import { isOfferedLabel } from "../ephemeralLabels"
import { useSettings, useSyncedTaskMutation } from "../queries"
import { strings } from "../strings"
import {
  isOwnLabel,
  linkableTasks,
  sharesField,
  suggestedTask,
  tasksFollowing,
  withFollowDefaults,
  withTick,
} from "../syncedTasks"
import { useToast } from "../toast"
import { LabelIcon } from "./LabelIcon"
import { MarkdownEditor } from "./MarkdownEditor"
import { PrioritySlider } from "./PrioritySlider"
import { SyncedLinkDialog } from "./SyncedLinkDialog"
import { TaskId, TaskReference } from "./TaskReference"

const copy = strings.synced
const templateCopy = strings.templatesView

/** The choice of creating a task, in the list of a project's tasks. */
const NEW_TASK = ""

/** Edits a synced template, new while its ID is empty, and picks the projects that get its task. */
export function SyncedTemplateEditorCard({
  template,
  source,
  projects,
  templates,
  allTasks,
  templateTasks,
  onSaved,
  onDeleted,
}: {
  template: SyncedTemplate
  /** The existing task a new template starts from. */
  source?: TaskRecord
  projects: ReadonlyArray<ProjectSummary>
  /** Project templates, which can hold synced tasks too. */
  templates: ReadonlyArray<ProjectSummary>
  allTasks: ReadonlyArray<TaskRecord>
  templateTasks: ReadonlyArray<TaskRecord>
  onSaved: (saved: SyncedTemplate) => void
  onDeleted: () => void
}) {
  const { data: settings } = useSettings()
  const mutation = useSyncedTaskMutation()
  const { pushToast } = useToast()
  const [draft, setDraft] = useState(template)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [previews, setPreviews] = useState<SyncedLinkPreview[] | null>(null)

  const isNew = template.id === ""
  const everyTask = [...allTasks, ...templateTasks]
  const following = tasksFollowing(everyTask, template.id)
  const openProjects = [...projects.filter((project) => !project.is_archived), ...templates]
  const suggestionFor = (project: ProjectSummary) =>
    suggestedTask(linkableTasks(everyTask, project.uid, settings), draft.title, project.name)

  // Projects to add, each with the task to link, or none to create one.
  const initialAdded = (): Record<string, string> =>
    source
      ? Object.fromEntries(
          openProjects.flatMap((project) => {
            const task =
              project.uid === source.project_uid ? source : suggestionFor(project)
            return task ? [[project.uid, task.task.id]] : []
          }),
        )
      : {}
  const [added, setAdded] = useState(initialAdded)
  const [removed, setRemoved] = useState<ReadonlyArray<string>>([])

  const isEdited = JSON.stringify(draft) !== JSON.stringify(template)
  const isDirty = isEdited || Object.keys(added).length > 0 || removed.length > 0
  const hasTitle = draft.title.trim() !== ""
  const canSave =
    (isDirty || isNew) && draft.name.trim() !== "" && hasTitle && !mutation.isPending
  const linkedCount = Object.values(added).filter((taskId) => taskId !== NEW_TASK).length
  const summary = copy.savingSummary(
    isEdited ? following.length - removed.length : 0,
    linkedCount,
    Object.keys(added).length - linkedCount,
    removed.length,
  )

  const change = (patch: Partial<SyncedTemplate>) => setDraft((prev) => ({ ...prev, ...patch }))
  const fail = (title: string) => (error: unknown) =>
    pushToast({ tone: "error", title, message: formatApiError(error) })

  const toggleProject = (project: ProjectSummary, checked: boolean) => {
    if (following.some((record) => record.project_uid === project.uid)) {
      setRemoved((prev) =>
        checked ? prev.filter((uid) => uid !== project.uid) : [...prev, project.uid],
      )
      return
    }
    setAdded((prev) => {
      const next = { ...prev }
      if (checked) {
        next[project.uid] = suggestionFor(project)?.task.id ?? NEW_TASK
      } else {
        delete next[project.uid]
      }
      return next
    })
  }

  const toggleLabel = (labelId: string) =>
    change({
      labels: draft.labels.includes(labelId)
        ? draft.labels.filter((id) => id !== labelId)
        : [...draft.labels, labelId],
    })

  const linksWith = (notes: Record<string, string>): SyncedTaskLink[] =>
    Object.entries(added).map(([projectUid, taskId]) => ({
      project_uid: projectUid,
      task_id: taskId === NEW_TASK ? undefined : taskId,
      notes: notes[projectUid],
    }))

  const save = async (notes: Record<string, string>) => {
    try {
      const saved = (await mutation.mutateAsync({
        run: () => saveSyncedTemplate(draft, linksWith(notes), [...removed]),
      })) as SyncedTemplate
      pushToast({ tone: "success", title: templateCopy.savedToastTitle, message: saved.name })
      setPreviews(null)
      setAdded({})
      setRemoved([])
      setDraft(saved)
      onSaved(saved)
    } catch (error) {
      fail(templateCopy.saveFailedTitle)(error)
    }
  }

  const handleSave = async () => {
    if (linkedCount === 0) {
      await save({})
      return
    }
    try {
      setPreviews(await previewSyncedLinks(draft, linksWith({})))
    } catch (error) {
      fail(copy.linkFailedTitle)(error)
    }
  }

  const handleDelete = async () => {
    if (!isNew) {
      if (!confirmDelete) {
        setConfirmDelete(true)
        return
      }
      try {
        await mutation.mutateAsync({ run: () => deleteSyncedTemplate(template.id) })
        pushToast({
          tone: "info",
          title: templateCopy.deletedToastTitle,
          message: template.name,
        })
      } catch (error) {
        setConfirmDelete(false)
        fail(templateCopy.saveFailedTitle)(error)
        return
      }
    }
    onDeleted()
  }

  const types = settings?.global_taxonomy.types ?? []
  const typeOptions = types.some((item) => item.id === draft.type)
    ? types
    : [...types, { id: draft.type, label: draft.type }]
  const labels = (settings?.global_taxonomy.labels ?? []).filter(
    (label) => !isOwnLabel(label.id) && isOfferedLabel(label.id, draft.labels),
  )
  const extraLabels = draft.labels
    .filter((id) => !labels.some((label) => label.id === id))
    .map((id) => ({ id, label: id }))

  const renderField = (field: SharedField, control: ReactNode) => {
    const isShared = sharesField(draft, field)
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-secondary">{copy.fields[field]}</span>
          <label
            data-tooltip={isShared ? undefined : copy.notSharedHint}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary"
          >
            <input
              type="checkbox"
              aria-label={`${copy.shared}: ${copy.fields[field]}`}
              checked={isShared}
              onChange={(event) => setDraft((prev) => withTick(prev, field, event.target.checked))}
            />
            <span>{copy.shared}</span>
          </label>
        </div>
        {control}
      </div>
    )
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-line bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-fg">{draft.name || template.name}</h2>
          <p className="text-xs text-fg-muted">{copy.syncedTasks(tasksFollowing(allTasks, template.id).length)}</p>
        </div>
        <Button
          size="sm"
          variant={confirmDelete ? "danger" : "secondary"}
          tooltip={following.length > 0 ? copy.deleteKeepsTasks : undefined}
          onClick={() => void handleDelete()}
          onBlur={() => setConfirmDelete(false)}
        >
          <Trash2 className="size-3" aria-hidden="true" />
          <span>{confirmDelete ? templateCopy.confirmDelete : templateCopy.deleteTemplate}</span>
        </Button>
      </header>

      <div className="koma-scroll flex min-h-0 flex-1 flex-wrap content-start items-start gap-5 overflow-y-auto p-5">
        <div className="flex min-w-0 flex-[2_1_22rem] flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg-secondary">
              {templateCopy.templateName}
            </span>
            <Input
              autoFocus={isNew}
              value={draft.name}
              placeholder={copy.newTemplateName}
              onChange={(event) => change({ name: event.target.value })}
            />
          </label>

          <div className="rounded-lg border border-line px-3 py-2.5">
            <ToggleSwitch
              checked={draft.follow_defaults}
              label={copy.followDefaults}
              description={copy.followDefaultsHint}
              onChange={(follow) => setDraft((prev) => withFollowDefaults(prev, follow))}
            />
          </div>

          {renderField(
            "title",
            <Input
              value={draft.title}
              aria-label={copy.fields.title}
              placeholder={copy.titlePlaceholder}
              onChange={(event) => change({ title: event.target.value })}
            />,
          )}
          {renderField(
            "type",
            <Select
              ariaLabel={copy.fields.type}
              value={draft.type}
              options={typeOptions.map((item) => ({ value: item.id, label: item.label }))}
              onChange={(type) => change({ type })}
            />,
          )}
          {renderField(
            "priority",
            <PrioritySlider
              value={draft.priority}
              onChange={(priority) => change({ priority })}
            />,
          )}
          {renderField(
            "labels",
            <div className="flex flex-wrap items-center gap-1.5">
              {[...labels, ...extraLabels].map((label) => (
                <Button
                  key={label.id}
                  size="sm"
                  active={draft.labels.includes(label.id)}
                  onClick={() => toggleLabel(label.id)}
                >
                  <LabelIcon labelId={label.id} />
                  <span>{label.label}</span>
                </Button>
              ))}
            </div>,
          )}
          {renderField(
            "description",
            <MarkdownEditor
              rows={9}
              value={draft.description}
              allTasks={allTasks}
              ariaLabel={copy.fields.description}
              placeholder={strings.taskDrawer.descriptionPlaceholder}
              onChange={(description) => change({ description })}
            />,
          )}
          <p className="text-xs text-fg-muted">{copy.placeholderHint}</p>
        </div>

        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-secondary">{copy.projects}</span>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {openProjects.map((project) => {
              const own = following.find((record) => record.project_uid === project.uid)
              const addedTask = added[project.uid]
              const isIncluded = own ? !removed.includes(project.uid) : addedTask !== undefined
              return (
                <li key={project.uid} className="flex min-h-9 items-center gap-2 px-2.5 py-1">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={isIncluded}
                      onChange={(event) => toggleProject(project, event.target.checked)}
                    />
                    <span className={`truncate ${isIncluded ? "text-fg" : "text-fg-muted"}`}>
                      {project.name}
                    </span>
                    {project.config.is_template ? (
                      <Badge>{strings.projectTemplates.badge}</Badge>
                    ) : null}
                  </label>
                  {own ? (
                    <TaskReference
                      taskId={own.task.id}
                      projectUid={own.project_uid}
                      record={own}
                      className="font-mono text-xs text-fg-secondary"
                    >
                      <TaskId id={own.task.id} projectUid={own.project_uid} />
                    </TaskReference>
                  ) : addedTask !== undefined ? (
                    <Select
                      ariaLabel={copy.taskFor(project.name)}
                      className="w-40!"
                      size="sm"
                      searchable
                      searchPlaceholder={copy.searchTasks}
                      value={addedTask}
                      options={[
                        { value: NEW_TASK, label: copy.newTask },
                        ...linkableTasks(everyTask, project.uid, settings).map((record) => ({
                          value: record.task.id,
                          label: record.task.id,
                          description: record.task.title,
                        })),
                      ]}
                      onChange={(taskId) =>
                        setAdded((prev) => ({ ...prev, [project.uid]: taskId }))
                      }
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-fg-muted">{copy.projectsHint}</p>
        </div>
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3">
        <span className={`text-xs ${hasTitle ? "text-fg-muted" : "text-warning"}`}>
          {!hasTitle
            ? copy.needsTitle
            : summary || (isDirty || isNew ? templateCopy.unsavedChangesNotice : "")}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="boxless"
            disabled={!isDirty}
            onClick={() => {
              setDraft(template)
              setAdded(initialAdded())
              setRemoved([])
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{templateCopy.discardChanges}</span>
          </Button>
          <Button
            variant="primary"
            disabled={!canSave}
            loading={mutation.isPending && previews === null}
            onClick={() => void handleSave()}
          >
            {templateCopy.saveTemplate}
          </Button>
        </div>
      </footer>

      <AnimatePresence>
        {previews !== null ? (
          <SyncedLinkDialog
            previews={previews}
            saving={mutation.isPending}
            onCancel={() => setPreviews(null)}
            onConfirm={(notes) => void save(notes)}
          />
        ) : null}
      </AnimatePresence>
    </section>
  )
}

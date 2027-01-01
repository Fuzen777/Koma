import { useId, useState } from "react"
import { Button, Input, Select } from "@fuzen/ui/react"
import {
  addTemplateTasks,
  createTemplateProject,
  formatApiError,
  saveAsTemplateProject,
} from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskRecord } from "../bindings/TaskRecord"
import { projectNotificationTarget } from "../notificationTargets"
import {
  initialTicks,
  savedTaskGroups,
  templateTaskGroups,
  type TaskChoiceGroup,
} from "../projectTemplates"
import {
  useSettings,
  useTasks,
  useTemplateProjectMutation,
  useTemplateProjects,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { Dialog } from "./Dialog"
import { TaskChoiceList } from "./TaskChoiceList"

const copy = strings.projectTemplates

/** IDs of the ticked tasks, in the order shown, and how many tasks there are. */
function tickedTasks(groups: ReadonlyArray<TaskChoiceGroup>, ticked: ReadonlySet<string>) {
  const choices = groups.flatMap((group) => group.choices)
  return {
    total: choices.length,
    ids: choices
      .filter((choice) => ticked.has(choice.record.internal_uid))
      .map((choice) => choice.record.task.id),
  }
}

/** Names a template without tasks. */
export function NewProjectTemplateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (template: ProjectSummary) => void
}) {
  const formId = useId()
  const [name, setName] = useState("")
  const mutation = useTemplateProjectMutation()
  const { pushToast } = useToast()

  const create = async () => {
    try {
      let created: ProjectSummary | null = null
      await mutation.mutateAsync({
        run: async () => {
          created = await createTemplateProject(name.trim())
        },
      })
      if (created) {
        onCreated(created)
      }
    } catch (error) {
      pushToast({ tone: "error", title: copy.createFailedTitle, message: formatApiError(error) })
    }
  }

  return (
    <Dialog
      size="sm"
      title={copy.nameDialogTitle}
      subtitle={copy.nameDialogHint}
      onClose={onClose}
      footer={
        <>
          <Button variant="boxless" onClick={onClose}>
            {strings.actions.cancel}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={!name.trim()}
            loading={mutation.isPending}
          >
            {copy.create}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault()
          if (name.trim()) {
            void create()
          }
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{copy.nameLabel}</span>
          <Input
            value={name}
            placeholder={copy.namePlaceholder}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </form>
    </Dialog>
  )
}

/** Makes a template from a project, with the ticked tasks. */
export function SaveAsTemplateDialog({
  project,
  onClose,
  onSaved,
}: {
  project: ProjectSummary
  onClose: () => void
  onSaved: (template: ProjectSummary) => void
}) {
  const { data: tasks } = useTasks({ project_uid: project.uid, include_archived: true })
  const [name, setName] = useState(project.name)
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null)
  const mutation = useTemplateProjectMutation()
  const { pushToast } = useToast()
  const groups = savedTaskGroups(tasks ?? [])
  const ticked = chosen ?? new Set(initialTicks(groups))
  const { ids, total } = tickedTasks(groups, ticked)

  const save = async () => {
    try {
      let saved: ProjectSummary | null = null
      await mutation.mutateAsync({
        run: async () => {
          saved = await saveAsTemplateProject(project.uid, name.trim(), ids)
        },
      })
      if (saved) {
        onSaved(saved)
      }
    } catch (error) {
      pushToast({ tone: "error", title: copy.saveFailedTitle, message: formatApiError(error) })
    }
  }

  return (
    <Dialog
      title={copy.saveDialogTitle(project.name)}
      subtitle={copy.saveDialogHint(project.name)}
      onClose={onClose}
      closeOnBackdrop={false}
      footerStart={
        total > 0 ? (
          <span className="text-xs text-fg-secondary tabular-nums">
            {copy.selected(ids.length, total)}
          </span>
        ) : undefined
      }
      footer={
        <>
          <Button variant="boxless" onClick={onClose}>
            {strings.actions.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim() || !tasks}
            loading={mutation.isPending}
            onClick={() => void save()}
          >
            {copy.saveConfirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{copy.nameLabel}</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        {total > 0 ? (
          <TaskChoiceList
            groups={groups}
            config={project.config}
            ticked={ticked}
            onChange={setChosen}
          />
        ) : tasks ? (
          <p className="text-xs text-fg-muted">{copy.noTasksToSave}</p>
        ) : null}
      </div>
    </Dialog>
  )
}

/** The ticked tasks of one template, kept apart so that picking another starts afresh. */
function TemplateTasksPicker({
  template,
  templateTasks,
  project,
  projectTasks,
  onClose,
  picker,
}: {
  template: ProjectSummary
  templateTasks: ReadonlyArray<TaskRecord>
  project: ProjectSummary
  projectTasks: ReadonlyArray<TaskRecord>
  onClose: () => void
  picker: React.ReactNode
}) {
  const { data: settings } = useSettings()
  const mutation = useTemplateProjectMutation()
  const { pushToast } = useToast()
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null)
  const groups = templateTaskGroups(
    template,
    templateTasks,
    project,
    projectTasks,
    (settings?.synced_templates ?? []).map((synced) => synced.id),
  )
  const ticked = chosen ?? new Set(initialTicks(groups))
  const { ids, total } = tickedTasks(groups, ticked)

  const add = async () => {
    try {
      await mutation.mutateAsync({ run: () => addTemplateTasks(template.uid, project.uid, ids) })
      pushToast({
        tone: "success",
        title: copy.addedTitle(ids.length),
        message: project.name,
        target: projectNotificationTarget(project.uid, project.name),
      })
      onClose()
    } catch (error) {
      pushToast({ tone: "error", title: copy.addFailedTitle, message: formatApiError(error) })
    }
  }

  return (
    <Dialog
      title={copy.addDialogTitle(project.name)}
      subtitle={copy.addDialogHint}
      onClose={onClose}
      closeOnBackdrop={false}
      footerStart={
        <span className="text-xs text-fg-secondary tabular-nums">
          {copy.selected(ids.length, total)}
        </span>
      }
      footer={
        <>
          <Button variant="boxless" onClick={onClose}>
            {strings.actions.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={ids.length === 0}
            loading={mutation.isPending}
            onClick={() => void add()}
          >
            {copy.addConfirm(ids.length)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {picker}
        {total > 0 ? (
          <TaskChoiceList
            groups={groups}
            config={template.config}
            ticked={ticked}
            onChange={setChosen}
          />
        ) : (
          <p className="text-xs text-fg-muted">{copy.emptyTemplate}</p>
        )}
      </div>
    </Dialog>
  )
}

/** Copies tasks of a template into a project, after showing them. */
export function AddTemplateTasksDialog({
  project,
  onClose,
  onOpenTemplates,
}: {
  project: ProjectSummary
  onClose: () => void
  onOpenTemplates: () => void
}) {
  const { data: templates = [], isSuccess } = useTemplateProjects()
  const [templateUid, setTemplateUid] = useState("")
  const template = templates.find((candidate) => candidate.uid === templateUid) ?? templates[0]
  const { data: templateTasks } = useTasks(
    { project_uid: template?.uid, include_archived: true },
    Boolean(template),
  )
  const { data: projectTasks } = useTasks({ project_uid: project.uid, include_archived: true })

  if (!template) {
    return isSuccess ? (
      <Dialog
        size="sm"
        title={copy.noTemplatesTitle}
        onClose={onClose}
        footer={
          <>
            <Button variant="boxless" onClick={onClose}>
              {strings.actions.cancel}
            </Button>
            <Button variant="primary" onClick={onOpenTemplates}>
              {copy.openTemplates}
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-secondary">{copy.noTemplatesBody}</p>
      </Dialog>
    ) : null
  }
  if (!templateTasks || !projectTasks) {
    return null
  }
  return (
    <TemplateTasksPicker
      key={template.uid}
      template={template}
      templateTasks={templateTasks}
      project={project}
      projectTasks={projectTasks}
      onClose={onClose}
      picker={
        <Select
          ariaLabel={copy.templateLabel}
          value={template.uid}
          options={templates.map((candidate) => ({ value: candidate.uid, label: candidate.name }))}
          onChange={setTemplateUid}
        />
      }
    />
  )
}

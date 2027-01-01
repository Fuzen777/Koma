import type { AppSettings } from "./bindings/AppSettings"
import type { SharedField } from "./bindings/SharedField"
import type { SyncedTemplate } from "./bindings/SyncedTemplate"
import type { Task } from "./bindings/Task"
import type { TaskRecord } from "./bindings/TaskRecord"
import { strings } from "./strings"

/** Stands for the project's name in a synced title or description. */
export const PROJECT_PLACEHOLDER = "{project}"

export const SHARED_FIELDS: ReadonlyArray<SharedField> = [
  "title",
  "description",
  "type",
  "priority",
  "labels",
]

/** The standard set, as `SharedField::shared_by_default` in the core. */
const SHARED_BY_DEFAULT: Record<SharedField, boolean> = {
  title: true,
  description: true,
  type: true,
  priority: true,
  labels: true,
}

/** Labels that go with a task's own status, so they are never shared (`OWN_LABELS` in the core). */
const OWN_LABELS = ["sent-back", "later", "maybe", "conditional"]

export function isOwnLabel(labelId: string): boolean {
  return OWN_LABELS.includes(labelId.toLowerCase())
}

/** The template a task follows; null for a normal task, or when the template is gone. */
export function syncedTemplateOf(
  settings: AppSettings | undefined,
  task: Pick<Task, "synced">,
): SyncedTemplate | null {
  return settings?.synced_templates?.find((template) => template.id === task.synced) ?? null
}

export function sharesField(template: SyncedTemplate | null, field: SharedField): boolean {
  return template !== null && (template.shared[field] ?? SHARED_BY_DEFAULT[field])
}

/** Ticks as the core stores them: all of them, or only those that differ from the standard set. */
function settleTicks(
  followDefaults: boolean,
  isShared: (field: SharedField) => boolean,
): SyncedTemplate["shared"] {
  return Object.fromEntries(
    SHARED_FIELDS.filter(
      (field) => !followDefaults || isShared(field) !== SHARED_BY_DEFAULT[field],
    ).map((field) => [field, isShared(field)]),
  )
}

export function withTick(
  template: SyncedTemplate,
  field: SharedField,
  shared: boolean,
): SyncedTemplate {
  return {
    ...template,
    shared: settleTicks(template.follow_defaults, (candidate) =>
      candidate === field ? shared : sharesField(template, candidate),
    ),
  }
}

export function withFollowDefaults(template: SyncedTemplate, follow: boolean): SyncedTemplate {
  return {
    ...template,
    follow_defaults: follow,
    shared: settleTicks(follow, (field) => sharesField(template, field)),
  }
}

export function fillProject(text: string, projectName: string): string {
  return text.replaceAll(PROJECT_PLACEHOLDER, projectName)
}

/** Puts `{project}` in place of the project's name, where it stands as a word of its own. */
export function withPlaceholder(text: string, projectName: string): string {
  const name = projectName.trim()
  if (!name) {
    return text
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "gu"),
    () => PROJECT_PLACEHOLDER,
  )
}

export function blankSyncedTemplate(): SyncedTemplate {
  return {
    id: "",
    name: strings.synced.newTemplateName,
    title: "",
    description: "",
    type: "task",
    priority: 5,
    labels: [],
    follow_defaults: true,
    shared: {},
  }
}

/** A new template with a task's own fields, its project's name replaced by `{project}`. */
export function syncedTemplateFrom(record: TaskRecord): SyncedTemplate {
  const { task, project_name: projectName } = record
  return {
    ...blankSyncedTemplate(),
    name: withPlaceholder(task.title, projectName).replaceAll(PROJECT_PLACEHOLDER, "").replace(/\s+/g, " ").trim(),
    title: withPlaceholder(task.title, projectName),
    description: withPlaceholder(task.description, projectName),
    type: task.type,
    priority: task.priority,
    labels: task.labels.filter((label) => !isOwnLabel(label)),
  }
}

export function tasksFollowing(
  tasks: ReadonlyArray<TaskRecord>,
  templateId: string,
): TaskRecord[] {
  return templateId === "" ? [] : tasks.filter((record) => record.task.synced === templateId)
}

/** Tasks of a project that can be linked: open ones that follow no template. */
export function linkableTasks(
  tasks: ReadonlyArray<TaskRecord>,
  projectUid: string,
  settings: AppSettings | undefined,
): TaskRecord[] {
  return tasks.filter(
    (record) =>
      record.project_uid === projectUid &&
      record.status_group !== "done" &&
      syncedTemplateOf(settings, record.task) === null,
  )
}

/** The task that already has the title the template would give in this project. */
export function suggestedTask(
  candidates: ReadonlyArray<TaskRecord>,
  title: string,
  projectName: string,
): TaskRecord | undefined {
  const wanted = fillProject(title, projectName).trim().toLowerCase()
  return wanted
    ? candidates.find((record) => record.task.title.trim().toLowerCase() === wanted)
    : undefined
}

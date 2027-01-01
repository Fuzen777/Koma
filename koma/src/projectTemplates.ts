import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { strings } from "./strings"

const copy = strings.projectTemplates

/** A task offered for copying, in the add and save dialogs. */
export interface TaskChoice {
  record: TaskRecord
  /** Already copied or synced into the project: it starts unticked. */
  present: string | null
  /** Can't be copied again. */
  disabled: boolean
  /** What the project doesn't have and the copy will do without, or replaces. */
  missing: string[]
}

export interface TaskChoiceGroup {
  id: string
  label: string
  choices: TaskChoice[]
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function plainChoice(record: TaskRecord): TaskChoice {
  return { record, present: null, disabled: false, missing: [] }
}

/** What copying the task leaves out or changes, as `copy_tasks` in the core does. */
function missingIn(record: TaskRecord, template: ProjectSummary, project: ProjectSummary): string[] {
  const { task } = record
  const { config } = project
  const missing: string[] = []
  if (!config.statuses.some((status) => sameId(status.id, task.status))) {
    const fallback =
      config.statuses.find((status) => status.group === record.status_group) ??
      config.statuses.find((status) => status.group === "pending") ??
      config.statuses[0]
    missing.push(copy.becomes(fallback?.label ?? ""))
  }
  if (!config.types.some((type) => sameId(type.id, task.type))) {
    missing.push(copy.becomes(config.types[0]?.label ?? ""))
  }
  const subproject = task.subproject
  if (subproject && !config.subprojects?.some((candidate) => sameId(candidate.id, subproject))) {
    const name = template.config.subprojects?.find((candidate) => sameId(candidate.id, subproject))
    missing.push(copy.noSubproject(name?.name ?? subproject))
  }
  for (const label of task.labels) {
    if (!config.labels.some((candidate) => sameId(candidate.id, label))) {
      const known = template.config.labels.find((candidate) => sameId(candidate.id, label))
      missing.push(copy.noLabel(known?.label ?? label))
    }
  }
  return missing
}

/** A template's tasks by status, with what the project already has or lacks. */
export function templateTaskGroups(
  template: ProjectSummary,
  templateTasks: ReadonlyArray<TaskRecord>,
  project: ProjectSummary,
  projectTasks: ReadonlyArray<TaskRecord>,
  syncedTemplateIds: ReadonlyArray<string>,
): TaskChoiceGroup[] {
  const copied = new Set(projectTasks.map((row) => row.task.from_template?.task))
  const synced = new Set(projectTasks.map((row) => row.task.synced))
  const choiceOf = (record: TaskRecord): TaskChoice => {
    const syncedId = record.task.synced
    const isSynced = Boolean(
      syncedId && syncedTemplateIds.includes(syncedId) && synced.has(syncedId),
    )
    return {
      record,
      present: isSynced
        ? copy.alreadySynced
        : copied.has(record.internal_uid)
          ? copy.alreadyAdded
          : null,
      disabled: isSynced,
      missing: missingIn(record, template, project),
    }
  }
  return template.config.statuses
    .map((status) => ({
      id: status.id,
      label: status.label,
      choices: templateTasks
        .filter((record) => sameId(record.task.status, status.id))
        .map(choiceOf),
    }))
    .filter((group) => group.choices.length > 0)
}

/** A project's tasks for a new template: open ones, then those done or parked. */
export function savedTaskGroups(tasks: ReadonlyArray<TaskRecord>): TaskChoiceGroup[] {
  const isClosed = (record: TaskRecord) =>
    record.status_group === "done" || record.status_group === "parked"
  return [
    { id: "open", label: copy.openTasks, records: tasks.filter((record) => !isClosed(record)) },
    { id: "closed", label: copy.doneAndParked, records: tasks.filter(isClosed) },
  ]
    .filter((group) => group.records.length > 0)
    .map(({ id, label, records }) => ({ id, label, choices: records.map(plainChoice) }))
}

/** `internal_uid` of the tasks ticked at first. */
export function initialTicks(groups: ReadonlyArray<TaskChoiceGroup>): string[] {
  return groups
    .filter((group) => group.id !== "closed")
    .flatMap((group) => group.choices)
    .filter((choice) => choice.present === null)
    .map((choice) => choice.record.internal_uid)
}

/** "14 tasks, 3 subprojects, 2 checks", without what there is none of. */
export function templateContents(
  template: ProjectSummary,
  taskCount: number,
  checkCount: number,
): string {
  return [
    copy.taskCount(taskCount),
    template.config.subprojects?.length
      ? copy.subprojectCount(template.config.subprojects.length)
      : null,
    checkCount > 0 ? copy.checkCount(checkCount) : null,
  ]
    .filter(Boolean)
    .join(", ")
}

/** How many of a template's tasks are in each status: "2 Triage, 11 Pending". */
export function statusBreakdown(
  template: ProjectSummary,
  tasks: ReadonlyArray<TaskRecord>,
): string {
  return template.config.statuses
    .map((status) => ({
      label: status.label,
      count: tasks.filter((record) => sameId(record.task.status, status.id)).length,
    }))
    .filter(({ count }) => count > 0)
    .map(({ label, count }) => `${count} ${label}`)
    .join(", ")
}

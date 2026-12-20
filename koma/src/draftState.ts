import { findActiveSubproject } from "./subprojects"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { Template } from "./bindings/Template"
import type { AppSettings } from "./bindings/AppSettings"
import { newTaskDefaults } from "./newTaskDefaults"

export const PRIORITY_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

export function clampPriority(value: number): number {
  if (!Number.isFinite(value)) {
    return 5
  }
  return Math.min(10, Math.max(1, Math.round(value)))
}

/** Roving tabIndex for `PrioritySlider`: only the selected step is in Tab order. */
export function stepTabIndex(step: number, selectedValue: number): 0 | -1 {
  return step === clampPriority(selectedValue) ? 0 : -1
}

/** Next clamped priority for an arrow key press, or null for unrelated keys. */
export function nextPriorityFromKey(key: string, currentValue: number): number | null {
  const safe = clampPriority(currentValue)
  if (key === "ArrowLeft" || key === "ArrowDown") {
    return clampPriority(safe - 1)
  }
  if (key === "ArrowRight" || key === "ArrowUp") {
    return clampPriority(safe + 1)
  }
  return null
}

export interface NewTaskDraft {
  projectUid: string
  templateId: string | null
  title: string
  description: string
  /** Matches `template.body` from the last template application; used to detect dirty user edits. */
  lastAppliedBody: string
  taskType: string
  status: string
  priority: number
  labels: string[]
  parent: string
  blockedBy: string[]
  related: string[]
  /** Subproject ID, from the template's default when it names one of the project's subprojects. */
  subproject: string | null
}

export type TemplateSwitchDecision =
  | { kind: "apply"; nextDraft: NewTaskDraft }
  | { kind: "confirm"; pendingTemplateId: string | null }

export function findTemplateForType(
  templates: ReadonlyArray<Template>,
  projectTemplates: ReadonlyArray<Template>,
  typeId: string | null,
): Template | null {
  if (!typeId) {
    return null
  }
  const needle = typeId.toLowerCase()
  const projectIds = new Set(projectTemplates.map((template) => template.id.toLowerCase()))
  return (
    templates.find(
      (template) =>
        template.default_type?.toLowerCase() === needle &&
        projectIds.has(template.id.toLowerCase()),
    ) ??
    templates.find((template) => template.default_type?.toLowerCase() === needle) ??
    null
  )
}

export function buildInitialNewTaskDraft(
  project: ProjectSummary | undefined,
  templates: ReadonlyArray<Template>,
  /** Template to start from instead of the project default, e.g. the Follow-Up template. */
  preferredTemplateId: string | null = null,
  /** Global default template, for projects without a default of their own. */
  globalDefaultTemplateId: string | null = null,
  /** Global New Task Status and Type, for projects without their own. */
  globalNewTask: Partial<Pick<AppSettings, "new_task_status" | "new_task_type">> | null = null,
  /** Optional type override (e.g. from a Type column `+`); picks a matching template if no template was explicitly requested. */
  preferredTypeId: string | null = null,
): NewTaskDraft {
  if (!project) {
    return {
      projectUid: "",
      templateId: null,
      title: "",
      description: "",
      lastAppliedBody: "",
      taskType: "feature",
      status: "pending",
      priority: 5,
      labels: [],
      parent: "",
      blockedBy: [],
      related: [],
      subproject: null,
    }
  }

  const findById = (templateId: string | null) =>
    templateId
      ? templates.find((t) => t.id.toLowerCase() === templateId.toLowerCase()) ?? null
      : null
  const defaultTemplate =
    findById(preferredTemplateId) ??
    (preferredTypeId ? findTemplateForType(templates, project.config.templates ?? [], preferredTypeId) : null) ??
    findById(project.config.default_template) ??
    findById(globalDefaultTemplateId)

  const fallback = newTaskDefaults(project.config, project.config, globalNewTask)
  const defaultType =
    defaultTemplate?.default_type &&
    project.config.types.some((t) => t.id === defaultTemplate.default_type)
      ? defaultTemplate.default_type
      : (fallback.type?.id ?? "feature")

  const fallbackStatus = fallback.status?.id ?? "pending"
  const defaultStatus =
    defaultTemplate?.default_status &&
    project.config.statuses.some((s) => s.id === defaultTemplate.default_status)
      ? defaultTemplate.default_status
      : fallbackStatus

  const body = defaultTemplate?.body ?? ""
  const titlePrefix = defaultTemplate?.title_prefix ?? ""

  return {
    projectUid: project.uid,
    templateId: defaultTemplate?.id ?? null,
    title: titlePrefix,
    description: body,
    lastAppliedBody: body,
    taskType: defaultType,
    status: defaultStatus,
    priority: clampPriority(defaultTemplate?.default_priority ?? 5),
    labels: [...(defaultTemplate?.default_labels ?? [])],
    parent: "",
    blockedBy: [],
    related: [],
    subproject: findActiveSubproject(project.config, defaultTemplate?.default_subproject)?.id ?? null,
  }
}

export function isNewTaskDescriptionDirty(draft: NewTaskDraft): boolean {
  const current = draft.description.trim()
  if (current.length === 0) {
    return false
  }
  return current !== draft.lastAppliedBody.trim()
}

export function applyTemplateToNewTaskDraft(
  draft: NewTaskDraft,
  targetTemplate: Template | null,
  replaceDescription: boolean,
  preserveType: boolean = false,
  preserveSubproject: boolean = false,
): NewTaskDraft {
  const nextBody = targetTemplate?.body ?? ""
  const nextType = !preserveType && targetTemplate?.default_type ? targetTemplate.default_type : draft.taskType
  const nextStatus = targetTemplate?.default_status ?? draft.status
  const nextPriority =
    targetTemplate?.default_priority !== null &&
    targetTemplate?.default_priority !== undefined
      ? clampPriority(targetTemplate.default_priority)
      : draft.priority
  const nextLabels =
    targetTemplate && targetTemplate.default_labels.length > 0
      ? [...targetTemplate.default_labels]
      : draft.labels

  let nextTitle = draft.title
  if (targetTemplate?.title_prefix && nextTitle.trim().length === 0) {
    nextTitle = targetTemplate.title_prefix
  }

  return {
    ...draft,
    templateId: targetTemplate?.id ?? null,
    title: nextTitle,
    description: replaceDescription ? nextBody : draft.description,
    lastAppliedBody: replaceDescription ? nextBody : draft.lastAppliedBody,
    taskType: nextType,
    status: nextStatus,
    priority: nextPriority,
    labels: nextLabels,
    subproject: preserveSubproject
      ? draft.subproject
      : (targetTemplate?.default_subproject ?? draft.subproject),
  }
}

export function evaluateTemplateSwitch(
  draft: NewTaskDraft,
  targetTemplate: Template | null,
  forceReplace: boolean = false,
  preserveType: boolean = false,
  preserveSubproject: boolean = false,
): TemplateSwitchDecision {
  const targetBodyIsEmpty = (targetTemplate?.body ?? "").trim().length === 0
  if (!forceReplace && isNewTaskDescriptionDirty(draft)) {
    if (targetBodyIsEmpty) {
      // Nothing to offer in place of the user's text: keep it and apply the other defaults.
      return {
        kind: "apply",
        nextDraft: applyTemplateToNewTaskDraft(
          draft,
          targetTemplate,
          false,
          preserveType,
          preserveSubproject,
        ),
      }
    }
    return {
      kind: "confirm",
      pendingTemplateId: targetTemplate?.id ?? null,
    }
  }
  return {
    kind: "apply",
    nextDraft: applyTemplateToNewTaskDraft(
      draft,
      targetTemplate,
      true,
      preserveType,
      preserveSubproject,
    ),
  }
}

export interface DrawerDescriptionState {
  localText: string
  savedText: string
  isFocused: boolean
  externalConflict: string | null
}

export function createDrawerDescriptionState(initialText: string): DrawerDescriptionState {
  return {
    localText: initialText,
    savedText: initialText,
    isFocused: false,
    externalConflict: null,
  }
}

/**
 * Reconciles an incoming remote description from SQLite/watcher with active editor state.
 * Preserves local text and raises an inline conflict when the user is focused or has unsaved changes.
 */
export function reconcileExternalDescription(
  state: DrawerDescriptionState,
  incomingRemoteText: string,
): DrawerDescriptionState {
  if (incomingRemoteText === state.savedText) {
    return state
  }
  if (incomingRemoteText === state.localText) {
    return {
      ...state,
      savedText: incomingRemoteText,
      externalConflict: null,
    }
  }
  const hasLocalEdits = state.localText !== state.savedText
  if (state.isFocused || hasLocalEdits) {
    return {
      ...state,
      savedText: incomingRemoteText,
      externalConflict: incomingRemoteText,
    }
  }
  return {
    ...state,
    localText: incomingRemoteText,
    savedText: incomingRemoteText,
    externalConflict: null,
  }
}

export function resolveConflictLoadExternal(
  state: DrawerDescriptionState,
): DrawerDescriptionState {
  const nextText = state.externalConflict ?? state.savedText
  return {
    ...state,
    localText: nextText,
    savedText: nextText,
    externalConflict: null,
  }
}

export function resolveConflictOverwriteMine(
  state: DrawerDescriptionState,
): DrawerDescriptionState {
  return {
    ...state,
    externalConflict: null,
  }
}

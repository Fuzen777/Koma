import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { LabelDef } from "./bindings/LabelDef"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { TaskRecord } from "./bindings/TaskRecord"
import { sameId, uniqueId } from "./taxonomyModel"

/**
 * Ephemeral labels stay active while at least one non-Done task in the project carries them
 * (Triage, Pending, Active, Review, and Parked all count as non-Done).
 */
export function isEphemeralLabelActive(
  labelId: string,
  projectTasks: ReadonlyArray<TaskRecord>,
): boolean {
  return projectTasks.some(
    (record) =>
      record.status_group !== "done" &&
      record.task.labels.some((id) => sameId(id, labelId)),
  )
}

/**
 * Filters a project's labels for pickers and open-work filters: permanent labels stay visible,
 * active ephemeral labels stay visible, and any labels in `alwaysIncludeIds` (e.g. currently
 * assigned to a task being edited or selected in a filter) remain visible.
 */
export function visibleProjectLabels(
  config: ProjectConfig | undefined,
  projectTasks: ReadonlyArray<TaskRecord>,
  alwaysIncludeIds: ReadonlyArray<string> = [],
): LabelDef[] {
  if (!config) {
    return []
  }
  return config.labels.filter(
    (label) =>
      !label.ephemeral ||
      isEphemeralLabelActive(label.id, projectTasks) ||
      alwaysIncludeIds.some((id) => sameId(id, label.id)),
  )
}

/**
 * Adds a project-only label from the inline `[+]` popover.
 * Following projects write to `overrides.added_labels` + `overrides.after`; legacy projects append
 * directly to `config.labels`. Returns `null` if the name is empty or duplicates an existing ID.
 */
export function addQuickProjectLabel(
  config: ProjectConfig,
  global: GlobalTaxonomy,
  name: string,
  ephemeral: boolean,
): { config: ProjectConfig; label: LabelDef } | null {
  const trimmed = name.trim()
  if (!trimmed) {
    return null
  }
  const taken = [
    ...config.labels,
    ...(config.overrides ? global.labels : []),
  ].map((def) => def.id)
  const id = uniqueId(trimmed, taken)
  if (!id) {
    return null
  }
  const label: LabelDef = {
    id,
    label: trimmed,
    ...(ephemeral ? { ephemeral: true } : {}),
  }

  if (config.overrides) {
    const lastLabelId = config.labels[config.labels.length - 1]?.id ?? ""
    return {
      label,
      config: {
        ...config,
        overrides: {
          ...config.overrides,
          added_labels: [...(config.overrides.added_labels ?? []), label],
          after: {
            ...(config.overrides.after ?? {}),
            [`label:${id.toLowerCase()}`]: lastLabelId,
          },
        },
      },
    }
  }

  return {
    label,
    config: {
      ...config,
      labels: [...config.labels, label],
    },
  }
}

import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { LabelDef } from "./bindings/LabelDef"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import { isBuiltinLabelId } from "./taxonomyColors"
import { followingEdits, globalEdits, legacyEdits, sameId } from "./taxonomyModel"
import { QUICK_WIN_LABEL } from "./taskUtils"

export type LabelEditScope = "project" | "legacy" | "global" | "builtin"

export interface LabelQuickEditCapabilities {
  scope: LabelEditScope
  isGlobalTarget: boolean
  canEditColor: boolean
  canToggleEphemeral: boolean
  canRename: boolean
  canDelete: boolean
  canHide: boolean
}

function isFollowingProject(project: ProjectSummary): boolean {
  return Boolean(project.config.overrides) && project.inheritance === "in_sync"
}

/**
 * Determines which quick-edit context-menu actions apply to a label inside a project's task views.
 * Returns `null` when no actions are allowed (for example `quick-win`, built-ins in legacy
 * projects, or unreviewed projects).
 */
export function resolveLabelQuickEdit(
  label: LabelDef,
  project: ProjectSummary,
  globalTaxonomy: GlobalTaxonomy | undefined,
  builtinTaxonomy: GlobalTaxonomy | undefined,
): LabelQuickEditCapabilities | null {
  const isBuiltin =
    Boolean(builtinTaxonomy?.labels.some((item) => sameId(item.id, label.id))) ||
    isBuiltinLabelId(label.id)
  const isQuickWin = sameId(label.id, QUICK_WIN_LABEL)

  if (project.inheritance === "needs_review") {
    return null
  }

  if (isFollowingProject(project)) {
    const isProjectOwned = (project.config.overrides?.added_labels ?? []).some((item) =>
      sameId(item.id, label.id),
    )
    if (isProjectOwned) {
      const caps: LabelQuickEditCapabilities = {
        scope: "project",
        isGlobalTarget: false,
        canEditColor: !isBuiltin,
        canToggleEphemeral: !isBuiltin,
        canRename: !isBuiltin,
        canDelete: !isQuickWin,
        canHide: false,
      }
      const hasAny =
        caps.canEditColor ||
        caps.canToggleEphemeral ||
        caps.canRename ||
        caps.canDelete ||
        caps.canHide
      return hasAny ? caps : null
    }
    if (isBuiltin) {
      if (isQuickWin) {
        return null
      }
      return {
        scope: "builtin",
        isGlobalTarget: false,
        canEditColor: false,
        canToggleEphemeral: false,
        canRename: false,
        canDelete: false,
        canHide: true,
      }
    }
    const hasInGlobal = Boolean(
      globalTaxonomy?.labels.some((item) => sameId(item.id, label.id)),
    )
    return {
      scope: "global",
      isGlobalTarget: true,
      canEditColor: hasInGlobal,
      canToggleEphemeral: hasInGlobal,
      canRename: hasInGlobal,
      canDelete: false,
      canHide: true,
    }
  }

  if (isBuiltin) {
    return null
  }

  return {
    scope: "legacy",
    isGlobalTarget: false,
    canEditColor: true,
    canToggleEphemeral: true,
    canRename: true,
    canDelete: true,
    canHide: false,
  }
}

export function countLabelUsage(
  labelId: string,
  projectTasks: ReadonlyArray<TaskRecord>,
): number {
  return projectTasks.filter((record) =>
    record.task.labels.some((existing) => sameId(existing, labelId)),
  ).length
}

export function applyProjectLabelChange(
  project: ProjectSummary,
  labelId: string,
  change: Partial<LabelDef>,
): ProjectConfig {
  return isFollowingProject(project)
    ? followingEdits.update(project.config, "label", labelId, change)
    : legacyEdits.update(project.config, "label", labelId, change)
}

export function applyProjectLabelDelete(
  project: ProjectSummary,
  labelId: string,
): ProjectConfig {
  return isFollowingProject(project)
    ? followingEdits.remove(project.config, "label", labelId)
    : legacyEdits.remove(project.config, "label", labelId)
}

export function applyProjectLabelHide(
  project: ProjectSummary,
  labelId: string,
): ProjectConfig {
  return followingEdits.setHidden(project.config, "label", labelId, true)
}

export function applyGlobalLabelChange(
  globalTaxonomy: GlobalTaxonomy,
  labelId: string,
  change: Partial<LabelDef>,
): GlobalTaxonomy {
  return globalEdits.update(globalTaxonomy, "label", labelId, change)
}

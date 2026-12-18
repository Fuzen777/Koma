import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { SubprojectDef } from "./bindings/SubprojectDef"

/** DOM ID of the Subprojects section in a project's settings, for scrolling to it. */
export const SUBPROJECTS_SECTION_ID = "project-settings-subprojects"

/** Filter value matching tasks that belong to no subproject. */
export const SUBPROJECT_NONE = "none"

/** A subproject ID, `none`, or `null` to keep every task. */
export type SubprojectFilterValue = string | null

export function projectSubprojects(config: ProjectConfig | undefined): SubprojectDef[] {
  return config?.subprojects ?? []
}

export function findSubproject(
  config: ProjectConfig | undefined,
  id: string | null | undefined,
): SubprojectDef | undefined {
  if (!id) {
    return undefined
  }
  const needle = id.toLowerCase()
  return projectSubprojects(config).find((sub) => sub.id.toLowerCase() === needle)
}

export function matchesSubprojectFilter(
  subproject: string | null | undefined,
  filter: SubprojectFilterValue,
): boolean {
  if (filter === null) {
    return true
  }
  if (filter === SUBPROJECT_NONE) {
    return !subproject
  }
  return subproject?.toLowerCase() === filter.toLowerCase()
}

/** Returns the active subproject ID to preselect on new tasks, excluding parent / "none" views. */
export function activeSubprojectForNewTask(
  subproject: string | null | undefined,
): string | null {
  if (!subproject || subproject === SUBPROJECT_NONE) {
    return null
  }
  return subproject
}

/** Builds a unique ID for a new subproject from its name. */
export function subprojectIdFromName(
  name: string,
  existing: ReadonlyArray<SubprojectDef>,
): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "subproject"
  const safeBase = base === SUBPROJECT_NONE ? `${base}-1` : base
  let candidate = safeBase
  let suffix = 2
  while (existing.some((sub) => sub.id.toLowerCase() === candidate)) {
    candidate = `${safeBase}-${suffix}`
    suffix += 1
  }
  return candidate
}

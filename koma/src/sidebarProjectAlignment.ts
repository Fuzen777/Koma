import type { ProjectSummary } from "./bindings/ProjectSummary"
import { activeSubprojects } from "./subprojects"

/** True when at least one visible sidebar project has an active (non-archived) subproject. */
export function hasVisibleSidebarSubprojects(
  projects: ReadonlyArray<ProjectSummary>,
): boolean {
  return projects.some((project) => activeSubprojects(project.config).length > 0)
}

/**
 * Horizontal layout classes for a sidebar project row button.
 * Reserves the expand-chevron gutter (`pl-6`) across expanded rows when any visible project
 * has active subprojects so project icons and names stay vertically aligned.
 */
export function sidebarProjectRowPaddingClass(
  collapsed: boolean,
  reserveSubprojectSlot: boolean,
): string {
  if (collapsed) {
    return "justify-center px-0"
  }
  return `justify-between gap-2 pr-2.5 ${reserveSubprojectSlot ? "pl-6" : "pl-2.5"}`
}

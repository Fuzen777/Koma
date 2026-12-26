import type { ProjectSummary } from "./bindings/ProjectSummary"
import { activeSubprojects } from "./subprojects"

/** The projects that Expand All and Collapse All would change, out of those listed. */
export function getSidebarCollapseTargets(
  projects: ReadonlyArray<ProjectSummary>,
  collapsedUids: ReadonlyArray<string>,
): { toExpand: string[]; toCollapse: string[] } {
  const collapsed = new Set(collapsedUids)
  const expandable = projects
    .filter((project) => activeSubprojects(project.config).length > 0)
    .map((project) => project.uid)
  return {
    toExpand: expandable.filter((uid) => collapsed.has(uid)),
    toCollapse: expandable.filter((uid) => !collapsed.has(uid)),
  }
}

/** The saved collapsed list with `uids` collapsed or expanded; other projects keep their state. */
export function withProjectsCollapsed(
  collapsedUids: ReadonlyArray<string>,
  uids: ReadonlyArray<string>,
  collapse: boolean,
): string[] {
  const changed = new Set(uids)
  const others = collapsedUids.filter((uid) => !changed.has(uid))
  return collapse ? [...others, ...changed] : others
}

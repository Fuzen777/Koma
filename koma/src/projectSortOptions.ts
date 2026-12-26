import type { ProjectSort } from "./bindings/ProjectSort"
import { strings } from "./strings"

/** The project sorts in menu order, shared by the Sort & Filter popover and the sidebar menu. */
export const PROJECT_SORT_OPTIONS: ReadonlyArray<{ value: ProjectSort; label: string }> = [
  { value: "manual", label: strings.projectSort.manual },
  { value: "last_activity", label: strings.projectSort.lastActivity },
  { value: "alphabetical", label: strings.projectSort.alphabetical },
]

import type { AppSettings } from "./bindings/AppSettings"
import type { StatusDef } from "./bindings/StatusDef"
import type { TypeDef } from "./bindings/TypeDef"

export const DEFAULT_NEW_TASK_STATUS = "pending"
export const DEFAULT_NEW_TASK_TYPE = "feature"

type ChoiceSource = Partial<Pick<AppSettings, "new_task_status" | "new_task_type">>

/**
 * The status and type a new task gets when neither the request nor its template sets them: the
 * project's choice, else the global one, else Pending and Feature; a choice the lists don't have
 * falls through to the first Pending status and the first type. Mirrors `new_task_defaults` in
 * koma-core.
 */
export function newTaskDefaults(
  lists: { statuses: ReadonlyArray<StatusDef>; types: ReadonlyArray<TypeDef> },
  project: ChoiceSource | null | undefined,
  global: ChoiceSource | null | undefined,
): { status: StatusDef | undefined; type: TypeDef | undefined } {
  const pick = <T extends { id: string }>(items: ReadonlyArray<T>, ids: Array<string | null | undefined>) =>
    ids
      .filter((id): id is string => Boolean(id))
      .map((id) => items.find((item) => item.id.toLowerCase() === id.toLowerCase()))
      .find(Boolean)
  return {
    status:
      pick(lists.statuses, [project?.new_task_status, global?.new_task_status, DEFAULT_NEW_TASK_STATUS]) ??
      lists.statuses.find((s) => s.group === "pending") ??
      lists.statuses[0],
    type:
      pick(lists.types, [project?.new_task_type, global?.new_task_type, DEFAULT_NEW_TASK_TYPE]) ??
      lists.types[0],
  }
}

import { Select } from "@fuzen/ui/react"
import type { StatusDef } from "../bindings/StatusDef"
import type { TypeDef } from "../bindings/TypeDef"
import { strings } from "../strings"

type Choice = { status: string | null; type: string | null }

/**
 * New Task Status and New Task Type pickers, used globally and per project. `inherited` names what
 * an unset choice falls back to; without it (the global setting) the fallback is preselected.
 */
export function NewTaskDefaultsFields({
  statuses,
  types,
  value,
  inherited,
  onChange,
}: {
  statuses: ReadonlyArray<StatusDef>
  types: ReadonlyArray<TypeDef>
  /** The choice as stored; null is unset. */
  value: Choice
  /** Labels of what an unset choice gives, shown as its own option (project settings). */
  inherited?: { status: string; type: string }
  onChange: (next: Partial<Choice>) => void
}) {
  const select = (
    label: string,
    items: ReadonlyArray<{ id: string; label: string }>,
    current: string | null,
    fallbackLabel: string | undefined,
    save: (id: string | null) => void,
  ) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      <Select
        value={current ?? ""}
        options={[
          ...(fallbackLabel !== undefined ? [{ value: "", label: `${strings.settings.usesGlobalChoice} (${fallbackLabel})` }] : []),
          ...items.map((item) => ({ value: item.id, label: item.label })),
        ]}
        onChange={(next) => save(next || null)}
      />
    </label>
  )
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid gap-3 sm:grid-cols-2">
        {select(strings.settings.newTaskStatusLabel, statuses, value.status, inherited?.status, (id) =>
          onChange({ status: id }),
        )}
        {select(strings.settings.newTaskTypeLabel, types, value.type, inherited?.type, (id) =>
          onChange({ type: id }),
        )}
      </div>
      <span className="text-xs text-fg-muted">{strings.settings.newTaskDefaultsHint}</span>
    </div>
  )
}

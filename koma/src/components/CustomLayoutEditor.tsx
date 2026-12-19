import { GripVertical, X } from "lucide-react"
import type { CustomBoardColumn } from "../bindings/CustomBoardColumn"
import { moveSubGroup, toggleCustomColumnStatus, type SubGroupDef } from "../boardMath"
import { strings } from "../strings"
import { useSortableRow } from "../useSortableRow"
import { SortableList } from "./SortableList"

const columnKey = (column: CustomBoardColumn) => `${column.kind}:${column.id.toLowerCase()}`
const subStatusKey = (column: CustomBoardColumn, statusId: string) =>
  `substatus:${columnKey(column)}:${statusId.toLowerCase()}`

function labelOf(options: ReadonlyArray<SubGroupDef>, id: string): string {
  return options.find((option) => option.id.toLowerCase() === id.toLowerCase())?.label ?? id
}

function SortableStatusChip({
  chipId,
  label,
  onRemove,
}: {
  chipId: string
  label: string
  onRemove: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(chipId)
  return (
    <span
      {...rowProps}
      className={`inline-flex h-6 items-center gap-0.5 rounded border border-line-strong bg-active pl-1 pr-0.5 text-[11px] font-medium text-fg ${
        isDragging ? "z-10 shadow-md" : ""
      }`}
    >
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${label}`}
        title={strings.projectOrder.dragHandle}
        className="flex h-full cursor-grab touch-none items-center rounded text-fg-muted hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-3" aria-hidden="true" />
      </button>
      <span className="px-0.5">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${strings.customLayout.removeStatus}: ${label}`}
        title={`${strings.customLayout.removeStatus}: ${label}`}
        className="flex size-4 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
      >
        <X className="size-2.5" aria-hidden="true" />
      </button>
    </span>
  )
}

function LayoutRow({
  column,
  statuses,
  types,
  onChange,
  onRemove,
}: {
  column: CustomBoardColumn
  statuses: ReadonlyArray<SubGroupDef>
  types: ReadonlyArray<SubGroupDef>
  onChange: (next: CustomBoardColumn) => void
  onRemove: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(columnKey(column))
  const label = labelOf(column.kind === "status" ? statuses : types, column.id)
  const removeLabel = `${strings.customLayout.removeColumn} ${label}`

  const toggleStatus = (statusId: string) => {
    onChange({
      ...column,
      statuses: toggleCustomColumnStatus(column.statuses, statusId),
    })
  }

  const selectedKeys = new Set(column.statuses.map((id) => id.toLowerCase()))
  const unselectedStatuses = statuses.filter((status) => !selectedKeys.has(status.id.toLowerCase()))
  const statusChipIds = column.statuses.map((id) => subStatusKey(column, id))

  const handleStatusReorder = (activeKey: string, overKey: string) => {
    const activeId = column.statuses.find((id) => subStatusKey(column, id) === activeKey)
    const overId = column.statuses.find((id) => subStatusKey(column, id) === overKey)
    if (!activeId || !overId) {
      return
    }
    onChange({
      ...column,
      statuses: moveSubGroup(column.statuses, activeId, overId),
    })
  }

  return (
    <div
      {...rowProps}
      className={`flex items-start gap-2 rounded-lg border border-line bg-surface px-2 py-2 ${
        isDragging ? "shadow-lg" : ""
      }`}
    >
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${label}`}
        title={strings.projectOrder.dragHandle}
        className="flex h-6 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" aria-hidden="true" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex h-6 items-center gap-2 text-xs">
          <span className="text-fg-muted">
            {column.kind === "status"
              ? strings.customLayout.statusColumn
              : strings.customLayout.typeColumn}
          </span>
          <span className="truncate font-medium text-fg">{label}</span>
          <label className="ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-fg-secondary">
            <input
              type="checkbox"
              checked={column.hide_when_empty ?? false}
              onChange={(event) => onChange({ ...column, hide_when_empty: event.target.checked })}
            />
            {strings.customLayout.hideWhenEmpty}
          </label>
        </div>
        {column.kind === "type" ? (
          <div className="flex flex-col gap-1.5">
            {column.statuses.length > 0 ? (
              <SortableList
                itemIds={statusChipIds}
                withKeyboard
                layout="grid"
                onReorder={handleStatusReorder}
              >
                <div className="flex flex-wrap gap-1">
                  {column.statuses.map((statusId) => (
                    <SortableStatusChip
                      key={subStatusKey(column, statusId)}
                      chipId={subStatusKey(column, statusId)}
                      label={labelOf(statuses, statusId)}
                      onRemove={() => toggleStatus(statusId)}
                    />
                  ))}
                </div>
              </SortableList>
            ) : null}
            {unselectedStatuses.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {unselectedStatuses.map((status) => (
                  <button
                    key={status.id}
                    type="button"
                    aria-pressed={false}
                    onClick={() => toggleStatus(status.id)}
                    className="h-6 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-muted transition-colors hover:text-fg"
                  >
                    {status.label}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="text-[11px] text-fg-muted">
              {column.statuses.length === 0
                ? strings.customLayout.allOpenStatusesHint
                : strings.customLayout.subGroupStatusesHint}
            </p>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-input hover:text-fg"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

/**
 * Edits a Custom board layout: an ordered list of status and type columns. Type columns pick the
 * statuses they show as sub-groups. Saved on every change.
 */
export function CustomLayoutEditor({
  layout,
  statuses,
  types,
  onChange,
}: {
  layout: ReadonlyArray<CustomBoardColumn>
  /** Statuses offered, in the order sub-groups follow. */
  statuses: ReadonlyArray<SubGroupDef>
  types: ReadonlyArray<SubGroupDef>
  onChange: (next: CustomBoardColumn[]) => void
}) {
  const used = new Set(layout.map(columnKey))
  // `statuses` come most advanced first (the sub-group order); Add Column lists them in workflow
  // order instead, Triage first.
  const addableStatuses = statuses
    .filter((status) => !used.has(`status:${status.id.toLowerCase()}`))
    .reverse()
  const addableTypes = types.filter((taskType) => !used.has(`type:${taskType.id.toLowerCase()}`))

  const handleReorder = (activeKey: string, overKey: string) => {
    const order = moveSubGroup(layout.map(columnKey), activeKey, overKey)
    onChange(order.map((key) => layout.find((column) => columnKey(column) === key)!))
  }

  return (
    <div className="flex flex-col gap-2">
      {layout.length === 0 ? (
        <p className="text-xs text-fg-muted">{strings.customLayout.emptyLayout}</p>
      ) : (
        <SortableList itemIds={layout.map(columnKey)} withKeyboard onReorder={handleReorder}>
          <div className="flex flex-col gap-1.5">
            {layout.map((column, index) => (
              <LayoutRow
                key={columnKey(column)}
                column={column}
                statuses={statuses}
                types={types}
                onChange={(next) => onChange(layout.map((entry, i) => (i === index ? next : entry)))}
                onRemove={() => onChange(layout.filter((_, i) => i !== index))}
              />
            ))}
          </div>
        </SortableList>
      )}
      <select
        aria-label={strings.customLayout.addColumn}
        value=""
        disabled={addableStatuses.length + addableTypes.length === 0}
        onChange={(event) => {
          const [kind, ...rest] = event.target.value.split(":")
          const id = rest.join(":")
          if ((kind === "status" || kind === "type") && id) {
            onChange([...layout, { kind, id, statuses: [] }])
          }
        }}
        className="h-8 w-fit rounded-lg border border-line bg-input px-2.5 text-xs text-fg disabled:opacity-50"
      >
        <option value="">{strings.customLayout.addColumn}</option>
        {addableStatuses.length > 0 ? (
          <optgroup label={strings.customLayout.statusesGroup}>
            {addableStatuses.map((status) => (
              <option key={status.id} value={`status:${status.id}`}>
                {status.label}
              </option>
            ))}
          </optgroup>
        ) : null}
        {addableTypes.length > 0 ? (
          <optgroup label={strings.customLayout.typesGroup}>
            {addableTypes.map((taskType) => (
              <option key={taskType.id} value={`type:${taskType.id}`}>
                {taskType.label}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
    </div>
  )
}

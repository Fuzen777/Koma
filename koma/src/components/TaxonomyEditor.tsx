import { useState, type ReactNode } from "react"
import { Eye, GripVertical } from "lucide-react"
import type { StatusGroup } from "../bindings/StatusGroup"
import type { TaxonomyKind } from "../bindings/TaxonomyKind"
import { strings } from "../strings"
import { resolveLabelColor, resolveStatusColor, resolveTypeColor } from "../taxonomyColors"
import { STATUS_GROUPS, type TaxonomyRow, type TaxonomyRows, type TaxonomyTier } from "../taxonomyModel"
import { useSortableRow } from "../useSortableRow"
import { ColorPickerPopover } from "./ColorPickerPopover"
import { CommitTextInput } from "./CommitTextInput"
import { DeleteItemButton } from "./DeleteItemButton"
import { ExpandingIconButton } from "./ExpandingIconButton"
import { LabelIcon } from "./LabelIcon"
import { SortableList } from "./SortableList"

export interface TaxonomyEditorActions {
  usage: (kind: TaxonomyKind, id: string) => number
  onRename: (kind: TaxonomyKind, id: string, label: string) => void
  onChangeGroup: (id: string, group: StatusGroup) => void
  onChangeColor: (kind: TaxonomyKind, id: string, color: string | undefined) => void
  onPromoteEphemeral?: (id: string) => void
  onToggleBoard: (id: string, visible: boolean) => void
  onDelete: (kind: TaxonomyKind, row: TaxonomyRow) => void
  onHide: (kind: TaxonomyKind, row: TaxonomyRow) => void
  onShow: (kind: TaxonomyKind, id: string) => void
  onReorder: (kind: TaxonomyKind, activeId: string, overId: string) => void
  onAdd: (kind: TaxonomyKind, label: string, group?: StatusGroup) => void
}

function rowResolvedColor(kind: TaxonomyKind, row: TaxonomyRow): string | null {
  switch (kind) {
    case "status":
      return resolveStatusColor(row.id, row.group ?? "pending", undefined, row.color)
    case "type":
      return resolveTypeColor(row.id, undefined, row.color)
    case "label":
      return resolveLabelColor(row.id, undefined, row.color)
  }
}

function rowLockedHint(row: TaxonomyRow): string | undefined {
  if (row.canEditColor) {
    return undefined
  }
  return row.tier === "global"
    ? strings.taxonomy.inheritedColorHint
    : strings.taxonomy.builtinColorHint
}

function TierBadge({ tier }: { tier: TaxonomyTier | undefined }) {
  if (!tier) {
    return null
  }
  return (
    <span
      title={strings.taxonomy.tierHints[tier]}
      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
        tier === "project"
          ? "border border-line-strong bg-input text-fg-secondary"
          : "bg-card text-fg-muted"
      }`}
    >
      {strings.taxonomy.tiers[tier]}
    </span>
  )
}

function SortableRow({
  row,
  className,
  children,
}: {
  row: TaxonomyRow
  className: string
  children: ReactNode
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(row.id, !row.canDrag)
  return (
    <div {...rowProps} className={`${className} ${isDragging ? "shadow-lg" : ""}`}>
      {row.canDrag ? (
        <button
          type="button"
          {...handleProps}
          aria-label={`${strings.projectOrder.dragHandle}: ${row.label}`}
          title={strings.projectOrder.dragHandle}
          className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg active:cursor-grabbing"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>
      ) : (
        <span className="size-6 shrink-0" aria-hidden="true" />
      )}
      {children}
    </div>
  )
}

function RowActions({
  kind,
  row,
  rowCount,
  actions,
}: {
  kind: TaxonomyKind
  row: TaxonomyRow
  rowCount: number
  actions: TaxonomyEditorActions
}) {
  const usage = actions.usage(kind, row.id)
  if (row.canDelete) {
    return (
      <DeleteItemButton
        itemLabel={row.label}
        usageCount={usage}
        disabled={kind !== "label" && rowCount <= 1}
        onDelete={() => actions.onDelete(kind, row)}
      />
    )
  }
  if (row.canHide) {
    return (
      <DeleteItemButton
        variant="hide"
        itemLabel={row.label}
        usageCount={usage}
        disabled={kind !== "label" && rowCount <= 1}
        onDelete={() => actions.onHide(kind, row)}
      />
    )
  }
  return <span className="size-6" aria-hidden="true" />
}

function RowLabel({ kind, row, actions }: { kind: TaxonomyKind; row: TaxonomyRow; actions: TaxonomyEditorActions }) {
  return row.canRename ? (
    <CommitTextInput
      aria-label={`${strings.taxonomy.nameLabel}: ${row.id}`}
      value={row.label}
      allowEmpty={false}
      onCommit={(label) => actions.onRename(kind, row.id, label)}
      className="h-7 min-w-28 flex-1 rounded border border-line bg-input px-2 text-xs text-fg"
    />
  ) : (
    <span className="min-w-28 flex-1 truncate px-2 text-xs text-fg">{row.label}</span>
  )
}

function HiddenItems({
  kind,
  rows,
  actions,
}: {
  kind: TaxonomyKind
  rows: TaxonomyRow[]
  actions: TaxonomyEditorActions
}) {
  if (rows.length === 0) {
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-fg-muted">{strings.taxonomy.hiddenLabel}</span>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          onClick={() => actions.onShow(kind, row.id)}
          title={strings.taxonomy.showItem}
          className="inline-flex h-6 items-center gap-1 rounded border border-dashed border-line px-2 text-[11px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
        >
          <Eye className="size-3" aria-hidden="true" />
          <span>{row.label}</span>
        </button>
      ))}
    </div>
  )
}

function AddItem({
  kind,
  placeholder,
  buttonLabel,
  onAdd,
}: {
  kind: TaxonomyKind
  placeholder: string
  buttonLabel: string
  onAdd: TaxonomyEditorActions["onAdd"]
}) {
  const [label, setLabel] = useState("")
  const [group, setGroup] = useState<StatusGroup>("pending")
  const submit = () => {
    if (label.trim()) {
      onAdd(kind, label.trim(), kind === "status" ? group : undefined)
      setLabel("")
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <input
        type="text"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && submit()}
        placeholder={placeholder}
        className="h-7 min-w-32 flex-1 rounded border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
      />
      {kind === "status" ? (
        <select
          value={group}
          aria-label={strings.settings.statusGroupHeader}
          onChange={(event) => setGroup(event.target.value as StatusGroup)}
          className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
        >
          {STATUS_GROUPS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      ) : null}
      <ExpandingIconButton
        actionId="addItem"
        label={buttonLabel}
        size="sm"
        disabled={!label.trim()}
        onClick={submit}
      />
    </div>
  )
}

/**
 * Statuses, types and labels editor shared by a project's settings page (its own or inherited
 * items) and the Global editor, so both levels always offer the same things.
 */
export function TaxonomyEditor({
  rows,
  hidden,
  actions,
}: {
  rows: TaxonomyRows
  hidden: TaxonomyRows
  actions: TaxonomyEditorActions
}) {
  const simpleList = (kind: "type" | "label") => (
    <div className="flex flex-col gap-1.5">
      <SortableList
        itemIds={rows[kind].map((row) => row.id)}
        withKeyboard
        onReorder={(activeId, overId) => actions.onReorder(kind, activeId, overId)}
      >
        {rows[kind].map((row) => (
          <SortableRow
            key={row.id}
            row={row}
            className="relative flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface pr-1 pl-1 text-xs text-fg"
          >
            <ColorPickerPopover
              color={row.color}
              resolvedColor={rowResolvedColor(kind, row)}
              editable={row.canEditColor}
              itemLabel={row.label}
              lockedHint={rowLockedHint(row)}
              onChange={(color) => actions.onChangeColor(kind, row.id, color)}
            />
            {kind === "label" ? <LabelIcon labelId={row.id} className="size-3.5" /> : null}
            <RowLabel kind={kind} row={row} actions={actions} />
            {kind === "label" && row.ephemeral ? (
              <>
                <span
                  title={strings.taxonomy.ephemeralBadgeHint}
                  className="shrink-0 rounded border border-dashed border-line px-1.5 py-0.5 text-[10px] font-medium text-fg-muted"
                >
                  {strings.taxonomy.ephemeralBadge}
                </span>
                {row.canRename && actions.onPromoteEphemeral ? (
                  <button
                    type="button"
                    onClick={() => actions.onPromoteEphemeral?.(row.id)}
                    className="shrink-0 rounded border border-line bg-input px-1.5 py-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  >
                    {strings.taxonomy.makePermanent}
                  </button>
                ) : null}
              </>
            ) : null}
            <TierBadge tier={row.tier} />
            <RowActions kind={kind} row={row} rowCount={rows[kind].length} actions={actions} />
          </SortableRow>
        ))}
      </SortableList>
      <HiddenItems kind={kind} rows={hidden[kind]} actions={actions} />
    </div>
  )

  return (
    <>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.settings.statusesHeading}
        </h3>
        <div className="flex flex-col gap-1.5">
          <SortableList
            itemIds={rows.status.map((row) => row.id)}
            withKeyboard
            onReorder={(activeId, overId) => actions.onReorder("status", activeId, overId)}
          >
            {rows.status.map((row) => (
              <SortableRow
                key={row.id}
                row={row}
                className="relative flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface py-2 pr-2.5 pl-1"
              >
                <ColorPickerPopover
                  color={row.color}
                  resolvedColor={rowResolvedColor("status", row)}
                  editable={row.canEditColor}
                  itemLabel={row.label}
                  lockedHint={rowLockedHint(row)}
                  onChange={(color) => actions.onChangeColor("status", row.id, color)}
                />
                <span className="w-28 truncate font-mono text-[11px] text-fg-muted">{row.id}</span>
                <RowLabel kind="status" row={row} actions={actions} />
                <TierBadge tier={row.tier} />
                <select
                  aria-label={strings.settings.statusGroupHeader}
                  value={row.group}
                  disabled={!row.canChangeGroup}
                  onChange={(event) =>
                    actions.onChangeGroup(row.id, event.target.value as StatusGroup)
                  }
                  className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary disabled:opacity-60"
                >
                  {STATUS_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-secondary">
                  <input
                    type="checkbox"
                    checked={row.visibleOnBoard ?? false}
                    onChange={(event) => actions.onToggleBoard(row.id, event.target.checked)}
                  />
                  <span>{strings.settings.statusBoardHeader}</span>
                </label>
                <RowActions kind="status" row={row} rowCount={rows.status.length} actions={actions} />
              </SortableRow>
            ))}
          </SortableList>
          <HiddenItems kind="status" rows={hidden.status} actions={actions} />
        </div>
        <AddItem
          kind="status"
          placeholder={strings.settings.newStatusPlaceholder}
          buttonLabel={strings.settings.addStatus}
          onAdd={actions.onAdd}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
            {strings.settings.typesHeading}
          </h3>
          {simpleList("type")}
          <AddItem
            kind="type"
            placeholder={strings.settings.newTypePlaceholder}
            buttonLabel={strings.settings.addType}
            onAdd={actions.onAdd}
          />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
            {strings.settings.labelsHeading}
          </h3>
          {simpleList("label")}
          <AddItem
            kind="label"
            placeholder={strings.settings.newLabelPlaceholder}
            buttonLabel={strings.settings.addLabel}
            onAdd={actions.onAdd}
          />
        </div>
      </div>
    </>
  )
}

import { useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUp, CircleCheck, GripVertical, ListOrdered, Plus, X } from "lucide-react"
import type { SortKey } from "../bindings/SortKey"
import type { SortPrefs } from "../bindings/SortPrefs"
import type { SortRule } from "../bindings/SortRule"
import { moveSubGroup } from "../boardMath"
import { strings } from "../strings"
import { RULE_KEYS, SORT_KEYS, defaultDescending } from "../taskSort"
import { useSortableRow } from "../useSortableRow"
import { SortableList } from "./SortableList"

function DirectionButton({
  descending,
  label,
  onToggle,
}: {
  descending: boolean
  label?: string
  onToggle: () => void
}) {
  const directionLabel = descending ? strings.sort.descending : strings.sort.ascending
  const fullLabel = label ? `${label}: ${directionLabel}` : directionLabel
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={fullLabel}
      title={fullLabel}
      className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-input text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
    >
      {descending ? (
        <ArrowDown className="size-3.5" aria-hidden="true" />
      ) : (
        <ArrowUp className="size-3.5" aria-hidden="true" />
      )}
    </button>
  )
}

const ruleId = (index: number) => `rule-${index}`

function RuleRow({
  index,
  rule,
  usedKeys,
  onChange,
  onRemove,
}: {
  index: number
  rule: SortRule
  usedKeys: ReadonlySet<SortKey>
  onChange: (next: SortRule) => void
  onRemove: () => void
}) {
  const { rowProps, handleProps, isDragging } = useSortableRow(ruleId(index))
  const keyLabel = strings.sort.keys[rule.key]
  const removeLabel = `${strings.sort.removeRule} ${keyLabel}`
  return (
    <div
      {...rowProps}
      className={`flex items-center gap-1.5 rounded-lg bg-popup ${isDragging ? "shadow-lg" : ""}`}
    >
      <button
        type="button"
        {...handleProps}
        aria-label={`${strings.projectOrder.dragHandle}: ${keyLabel}`}
        title={strings.projectOrder.dragHandle}
        className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-muted hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" aria-hidden="true" />
      </button>
      <select
        aria-label={strings.sort.ruleKey}
        value={rule.key}
        onChange={(event) => {
          const key = event.target.value as SortKey
          onChange({ key, descending: defaultDescending(key) })
        }}
        className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-input px-2 text-xs text-fg"
      >
        {RULE_KEYS.filter((key) => key === rule.key || !usedKeys.has(key)).map((key) => (
          <option key={key} value={key}>
            {strings.sort.keys[key]}
          </option>
        ))}
      </select>
      <DirectionButton
        descending={rule.descending}
        label={keyLabel}
        onToggle={() => onChange({ ...rule, descending: !rule.descending })}
      />
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

/** The Custom rule list, in a popover under its button. */
function CustomRulesPopover({
  rules,
  onChange,
}: {
  rules: ReadonlyArray<SortRule>
  onChange: (next: SortRule[]) => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const usedKeys = new Set(rules.map((rule) => rule.key))
  const nextKey = RULE_KEYS.find((key) => !usedKeys.has(key))
  const handleReorder = (activeId: string, overId: string) => {
    const order = moveSubGroup(rules.map((_, index) => ruleId(index)), activeId, overId)
    onChange(order.map((id) => rules[Number(id.slice("rule-".length))]))
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
      >
        <ListOrdered className="size-3.5" aria-hidden="true" />
        <span>{strings.sort.editRules}</span>
        <span className="tabular-nums text-fg-muted">{rules.length}</span>
      </button>
      {open ? (
        <div className="absolute top-full left-0 z-30 mt-1 flex w-72 flex-col gap-1.5 rounded-xl border border-line bg-popup p-2 shadow-xl">
          {rules.length === 0 ? (
            <p className="px-1 py-1.5 text-xs text-fg-muted">{strings.sort.noRules}</p>
          ) : (
            <SortableList
              itemIds={rules.map((_, index) => ruleId(index))}
              withKeyboard
              onReorder={handleReorder}
            >
              <div className="flex flex-col gap-1">
                {rules.map((rule, index) => (
                  <RuleRow
                    key={ruleId(index)}
                    index={index}
                    rule={rule}
                    usedKeys={usedKeys}
                    onChange={(next) => onChange(rules.map((entry, i) => (i === index ? next : entry)))}
                    onRemove={() => onChange(rules.filter((_, i) => i !== index))}
                  />
                ))}
              </div>
            </SortableList>
          )}
          {nextKey ? (
            <button
              type="button"
              onClick={() =>
                onChange([...rules, { key: nextKey, descending: defaultDescending(nextKey) }])
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{strings.sort.addRule}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Sort By, shared by the Board and the List: a key, its direction, Ready First, and the rule
 * list when the key is Custom.
 */
export function SortControl({
  sort,
  onChange,
}: {
  sort: SortPrefs
  onChange: (next: SortPrefs) => void
}) {
  const isManual = sort.key === "manual"
  return (
    <div className="flex items-center gap-1.5">
      <label className="flex items-center gap-2 text-xs text-fg-muted">
        <span>{strings.sort.sortBy}</span>
        <select
          value={sort.key}
          onChange={(event) => {
            const key = event.target.value as SortKey
            onChange({ ...sort, key, descending: defaultDescending(key) })
          }}
          className="h-8 rounded-lg border border-line bg-input px-2 text-xs text-fg"
        >
          {SORT_KEYS.map((key) => (
            <option key={key} value={key}>
              {strings.sort.keys[key]}
            </option>
          ))}
        </select>
      </label>
      {sort.key === "custom" ? (
        <CustomRulesPopover
          rules={sort.custom_rules}
          onChange={(custom_rules) => onChange({ ...sort, custom_rules })}
        />
      ) : isManual ? null : (
        <DirectionButton
          descending={sort.descending}
          onToggle={() => onChange({ ...sort, descending: !sort.descending })}
        />
      )}
      <button
        type="button"
        aria-pressed={sort.ready_first && !isManual}
        disabled={isManual}
        title={isManual ? strings.sort.readyFirstManualHint : strings.sort.readyFirstHint}
        onClick={() => onChange({ ...sort, ready_first: !sort.ready_first })}
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
          sort.ready_first && !isManual
            ? "border-line-strong bg-active text-fg"
            : "border-line bg-input text-fg-secondary enabled:hover:border-line-strong enabled:hover:text-fg"
        }`}
      >
        <CircleCheck className="size-3.5" aria-hidden="true" />
        <span>{strings.sort.readyFirst}</span>
      </button>
    </div>
  )
}

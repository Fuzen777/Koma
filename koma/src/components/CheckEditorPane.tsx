import { useState, type FormEvent } from "react"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  FileText,
  GitBranch,
  Plus,
  Target,
  Trash2,
} from "lucide-react"
import { createCheck, formatApiError, updateCheck } from "../api"
import type { Check } from "../bindings/Check"
import type { CheckGroup } from "../bindings/CheckGroup"
import type { CheckSections } from "../bindings/CheckSections"
import type { CheckTier } from "../bindings/CheckTier"
import {
  convertLegacyCheckToSections,
  hasStructuredItems,
  nextEditorItemId,
  normalizeCheckSections,
} from "../checkStructure"
import { useCheckMutation } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { TierIcon } from "./CheckBadges"

const inputClass =
  "rounded-lg border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-muted"

function createInitialSections(check?: Check): CheckSections {
  if (check && hasStructuredItems(check.sections) && check.sections) {
    return structuredClone(check.sections)
  }
  if (check) {
    return convertLegacyCheckToSections(check).sections
  }
  return {
    main: [{ items: [{ id: "m-1", text: "" }] }],
    sub: [],
  }
}

/**
 * Structured Create / Edit form enforcing `Main` (`Target`) and `Sub` (`GitBranch`) tiers with
 * optional subheaders, inline `Expected` text, reorder controls, and 1-click tier moves.
 */
export function CheckEditorPane({
  projectUid,
  mode,
  check,
  onSaved,
  onCancel,
}: {
  projectUid: string
  mode: "create" | "edit"
  check?: Check
  onSaved: (saved: Check) => void
  onCancel?: () => void
}) {
  const mutation = useCheckMutation()
  const { pushToast } = useToast()
  const isLegacy = mode === "edit" && Boolean(check && !hasStructuredItems(check.sections))
  const [title, setTitle] = useState(check?.title ?? "")
  const [sections, setSections] = useState<CheckSections>(() => createInitialSections(check))
  const [sharedExpected, setSharedExpected] = useState(() => {
    if (!check) {
      return ""
    }
    if (hasStructuredItems(check.sections)) {
      return check.expected
    }
    return convertLegacyCheckToSections(check).remainingExpected
  })
  const [convertedBannerDismissed, setConvertedBannerDismissed] = useState(false)

  const normalizedPreview = normalizeCheckSections(sections)
  const hasAnyItem =
    normalizedPreview.main.some((g) => g.items.length > 0) ||
    normalizedPreview.sub.some((g) => g.items.length > 0)
  const canSave = title.trim().length > 0 && hasAnyItem && !mutation.isPending

  const updateTier = (tier: CheckTier, updater: (groups: CheckGroup[]) => CheckGroup[]) => {
    setSections((prev) => ({
      ...prev,
      [tier]: updater(prev[tier].map((g) => ({ ...g, items: g.items.map((it) => ({ ...it })) }))),
    }))
  }

  const addItem = (tier: CheckTier, groupIndex?: number) => {
    const newId = nextEditorItemId(sections, tier)
    updateTier(tier, (groups) => {
      if (groups.length === 0) {
        return [{ items: [{ id: newId, text: "" }] }]
      }
      const targetIndex = groupIndex ?? groups.length - 1
      groups[targetIndex].items.push({ id: newId, text: "" })
      return groups
    })
  }

  const addSubheader = (tier: CheckTier) => {
    const newId = nextEditorItemId(sections, tier)
    updateTier(tier, (groups) => [...groups, { header: "", items: [{ id: newId, text: "" }] }])
  }

  const moveItemOrder = (tier: CheckTier, groupIndex: number, itemIndex: number, delta: -1 | 1) => {
    updateTier(tier, (groups) => {
      const list = groups[groupIndex].items
      const target = itemIndex + delta
      if (target < 0 || target >= list.length) {
        return groups
      }
      const [moved] = list.splice(itemIndex, 1)
      list.splice(target, 0, moved)
      return groups
    })
  }

  const moveItemToOtherTier = (fromTier: CheckTier, groupIndex: number, itemIndex: number) => {
    const toTier: CheckTier = fromTier === "main" ? "sub" : "main"
    setSections((prev) => {
      const fromGroups = prev[fromTier].map((g) => ({
        ...g,
        items: g.items.map((it) => ({ ...it })),
      }))
      const toGroups = prev[toTier].map((g) => ({
        ...g,
        items: g.items.map((it) => ({ ...it })),
      }))
      const [moved] = fromGroups[groupIndex].items.splice(itemIndex, 1)
      if (!moved) {
        return prev
      }
      const cleanedFrom = fromGroups.filter((g) => g.items.length > 0)
      if (toGroups.length === 0) {
        toGroups.push({ items: [moved] })
      } else {
        toGroups[toGroups.length - 1].items.push(moved)
      }
      return {
        ...prev,
        [fromTier]: cleanedFrom,
        [toTier]: toGroups,
      }
    })
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSave) {
      return
    }
    try {
      const normalized = normalizeCheckSections(sections)
      const saved =
        mode === "create"
          ? await mutation.mutateAsync({
              run: () =>
                createCheck(projectUid, {
                  title: title.trim(),
                  sections: normalized,
                  expected: sharedExpected.trim() || undefined,
                }),
            })
          : await mutation.mutateAsync({
              run: () =>
                updateCheck(projectUid, check!.id, {
                  title: title.trim(),
                  sections: normalized,
                  expected: sharedExpected.trim(),
                }),
            })
      if (isLegacy) {
        pushToast({
          tone: "success",
          title: strings.checks.convertedTitle,
          message: strings.checks.convertedBody,
        })
      }
      onSaved(saved as Check)
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.checks.failedTitle,
        message: formatApiError(error),
      })
    }
  }

  const renderTierEditor = (tier: CheckTier) => {
    const groups = sections[tier]
    const isMain = tier === "main"
    const otherTier: CheckTier = isMain ? "sub" : "main"

    return (
      <section className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <span className={isMain ? "text-accent" : "text-fg-muted"}>
              <TierIcon tier={tier} className="size-3.5" />
            </span>
            <span>{isMain ? strings.checks.mainTierHeading : strings.checks.subTierHeading}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => addSubheader(tier)}
              className="koma-pressable inline-flex h-6 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.checks.addSubheader}</span>
            </button>
            <button
              type="button"
              onClick={() => addItem(tier)}
              className="koma-pressable inline-flex h-6 items-center gap-1 rounded border border-accent-border bg-accent-soft px-2 text-[11px] font-medium text-accent transition-colors hover:border-accent"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.checks.addItem}</span>
            </button>
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="text-[11px] text-fg-muted">{strings.checks.emptyTierHint}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((group, groupIndex) => (
              <div
                key={`${tier}-g-${groupIndex}`}
                className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-2.5"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={group.header ?? ""}
                    placeholder={strings.checks.subheaderPlaceholder}
                    aria-label={strings.checks.subheaderPlaceholder}
                    onChange={(event) => {
                      const val = event.target.value
                      updateTier(tier, (list) => {
                        list[groupIndex].header = val
                        return list
                      })
                    }}
                    className={`h-7 flex-1 text-[11px] font-medium ${inputClass}`}
                  />
                  <button
                    type="button"
                    data-tooltip={strings.checks.addItem}
                    aria-label={strings.checks.addItem}
                    onClick={() => addItem(tier, groupIndex)}
                    className="flex size-6 shrink-0 items-center justify-center rounded border border-line bg-input text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-tooltip={strings.checks.removeGroupTooltip}
                    aria-label={strings.checks.removeGroupTooltip}
                    onClick={() =>
                      updateTier(tier, (list) => list.filter((_, idx) => idx !== groupIndex))
                    }
                    className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-danger"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  {group.items.map((item, itemIndex) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 rounded-md border border-line/70 bg-bg/50 p-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={item.text}
                          placeholder={strings.checks.itemTextPlaceholder}
                          aria-label={strings.checks.itemTextPlaceholder}
                          onChange={(event) => {
                            const val = event.target.value
                            updateTier(tier, (list) => {
                              list[groupIndex].items[itemIndex].text = val
                              return list
                            })
                          }}
                          className={`h-7 flex-1 ${inputClass}`}
                        />
                        <button
                          type="button"
                          disabled={itemIndex === 0}
                          data-tooltip={strings.checks.moveUpTooltip}
                          aria-label={strings.checks.moveUpTooltip}
                          onClick={() => moveItemOrder(tier, groupIndex, itemIndex, -1)}
                          className="flex size-6 shrink-0 items-center justify-center rounded border border-line bg-input text-fg-muted transition-colors hover:text-fg disabled:opacity-30"
                        >
                          <ArrowUp className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={itemIndex === group.items.length - 1}
                          data-tooltip={strings.checks.moveDownTooltip}
                          aria-label={strings.checks.moveDownTooltip}
                          onClick={() => moveItemOrder(tier, groupIndex, itemIndex, 1)}
                          className="flex size-6 shrink-0 items-center justify-center rounded border border-line bg-input text-fg-muted transition-colors hover:text-fg disabled:opacity-30"
                        >
                          <ArrowDown className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-tooltip={
                            isMain
                              ? strings.checks.moveToSubTooltip
                              : strings.checks.moveToMainTooltip
                          }
                          aria-label={
                            isMain
                              ? strings.checks.moveToSubTooltip
                              : strings.checks.moveToMainTooltip
                          }
                          onClick={() => moveItemToOtherTier(tier, groupIndex, itemIndex)}
                          className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded border border-line bg-input px-1.5 text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                        >
                          <ArrowRight className="size-2.5" aria-hidden="true" />
                          {otherTier === "main" ? (
                            <Target className="size-3" aria-hidden="true" />
                          ) : (
                            <GitBranch className="size-3" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          data-tooltip={strings.checks.removeItemTooltip}
                          aria-label={strings.checks.removeItemTooltip}
                          onClick={() =>
                            updateTier(tier, (list) => {
                              list[groupIndex].items.splice(itemIndex, 1)
                              return list
                            })
                          }
                          className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-danger"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={item.expected ?? ""}
                        placeholder={strings.checks.itemExpectedPlaceholder}
                        aria-label={strings.checks.itemExpectedPlaceholder}
                        onChange={(event) => {
                          const val = event.target.value
                          updateTier(tier, (list) => {
                            list[groupIndex].items[itemIndex].expected = val
                            return list
                          })
                        }}
                        className={`h-7 text-[11px] ${inputClass}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    )
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="koma-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {isLegacy && !convertedBannerDismissed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{strings.checks.legacyEditorBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setConvertedBannerDismissed(true)}
              className="text-[11px] font-medium underline hover:opacity-80"
            >
              {strings.actions.dismiss}
            </button>
          </div>
        ) : null}

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-muted">{strings.checks.titleLabel}</span>
          <input
            type="text"
            autoFocus={mode === "create"}
            required
            placeholder={strings.checks.titlePlaceholder}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className={`h-8 text-sm ${inputClass}`}
          />
        </label>

        {renderTierEditor("main")}
        {renderTierEditor("sub")}

        {sharedExpected.trim() || check?.expected.trim() ? (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.checks.expectedLabel}
            </span>
            <textarea
              rows={2}
              value={sharedExpected}
              onChange={(event) => setSharedExpected(event.target.value)}
              className={`resize-y ${inputClass}`}
            />
          </label>
        ) : null}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3">
        {!hasAnyItem ? (
          <span className="text-[11px] text-warning">{strings.checks.editorNeedsItemHint}</span>
        ) : (
          <span />
        )}
        <div className="ml-auto flex items-center gap-2">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="h-8 rounded-lg px-3 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              {strings.actions.cancel}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={!canSave}
            className="koma-pressable h-8 rounded-lg bg-accent-fill px-3 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
          >
            {mode === "create" ? strings.checks.createCheck : strings.checks.saveCheck}
          </button>
        </div>
      </footer>
    </form>
  )
}

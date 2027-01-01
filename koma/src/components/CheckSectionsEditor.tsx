import type { Dispatch, SetStateAction } from "react"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  GitBranch,
  Plus,
  Target,
  Trash2,
} from "lucide-react"
import { Button, Input } from "@fuzen/ui/react"
import type { CheckGroup } from "../bindings/CheckGroup"
import type { CheckSections } from "../bindings/CheckSections"
import type { CheckTier } from "../bindings/CheckTier"
import { nextEditorItemId } from "../checkStructure"
import { strings } from "../strings"
import { TierIcon } from "./CheckBadges"

/**
 * Edits the items of a check or a check template: `Main` (`Target`) and `Sub` (`GitBranch`) tiers
 * with optional subheaders, inline `Expected` text, reorder controls, and 1-click tier moves.
 */
export function CheckSectionsEditor({
  sections,
  onChange: setSections,
}: {
  sections: CheckSections
  onChange: Dispatch<SetStateAction<CheckSections>>
}) {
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
            <Button
              onClick={() => addSubheader(tier)}
              size="sm"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.checks.addSubheader}</span>
            </Button>
            <Button
              onClick={() => addItem(tier)}
              size="sm"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>{strings.checks.addItem}</span>
            </Button>
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="text-xs text-fg-muted">{strings.checks.emptyTierHint}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((group, groupIndex) => (
              <div
                key={`${tier}-g-${groupIndex}`}
                className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-2.5"
              >
                <div className="flex items-center gap-2">
                  <Input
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
                    size="sm"
                    wrapperClassName="flex-1"
                  />
                  <Button
                    tooltip={strings.checks.addItem}
                    aria-label={strings.checks.addItem}
                    onClick={() => addItem(tier, groupIndex)}
                    className="shrink-0"
                    size="icon-sm"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                  </Button>
                  <Button
                    tooltip={strings.checks.removeGroupTooltip}
                    aria-label={strings.checks.removeGroupTooltip}
                    onClick={() =>
                      updateTier(tier, (list) => list.filter((_, idx) => idx !== groupIndex))
                    }
                    className="shrink-0"
                    variant="ghost"
                    size="icon-sm"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </Button>
                </div>

                <div className="flex flex-col gap-2">
                  {group.items.map((item, itemIndex) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 rounded-md border border-line/70 bg-bg/50 p-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <Input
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
                          size="sm"
                          wrapperClassName="flex-1"
                        />
                        <Button
                          disabled={itemIndex === 0}
                          tooltip={strings.checks.moveUpTooltip}
                          aria-label={strings.checks.moveUpTooltip}
                          onClick={() => moveItemOrder(tier, groupIndex, itemIndex, -1)}
                          className="shrink-0"
                          size="icon-sm"
                        >
                          <ArrowUp className="size-3" aria-hidden="true" />
                        </Button>
                        <Button
                          disabled={itemIndex === group.items.length - 1}
                          tooltip={strings.checks.moveDownTooltip}
                          aria-label={strings.checks.moveDownTooltip}
                          onClick={() => moveItemOrder(tier, groupIndex, itemIndex, 1)}
                          className="shrink-0"
                          size="icon-sm"
                        >
                          <ArrowDown className="size-3" aria-hidden="true" />
                        </Button>
                        <Button
                          tooltip={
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
                          className="shrink-0"
                          size="sm"
                        >
                          <ArrowRight className="size-2.5" aria-hidden="true" />
                          {otherTier === "main" ? (
                            <Target className="size-3" aria-hidden="true" />
                          ) : (
                            <GitBranch className="size-3" aria-hidden="true" />
                          )}
                        </Button>
                        <Button
                          tooltip={strings.checks.removeItemTooltip}
                          aria-label={strings.checks.removeItemTooltip}
                          onClick={() =>
                            updateTier(tier, (list) => {
                              list[groupIndex].items.splice(itemIndex, 1)
                              return list
                            })
                          }
                          className="shrink-0"
                          variant="ghost"
                          size="icon-sm"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                        </Button>
                      </div>
                      <Input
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
                        size="sm"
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
    <>
      {renderTierEditor("main")}
      {renderTierEditor("sub")}
    </>
  )
}

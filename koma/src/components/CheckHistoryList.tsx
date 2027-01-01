import { useState } from "react"
import { Bot, Check, ChevronDown, ChevronRight, CircleDashed, User, X } from "lucide-react"
import type { Check as CheckModel } from "../bindings/Check"
import type { CheckRun } from "../bindings/CheckRun"
import { computeRunCoverage } from "../checkStructure"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import {
  AgentResultIconPill,
  HumanResultIconPill,
  SplitCoveragePill,
  TierIcon,
  UntestedCountPill,
} from "./CheckBadges"
import { MarkdownBody } from "./MarkdownBody"

function resultLabel(result: CheckRun["result"]): string {
  if (result === "passed") {
    return strings.checks.passed
  }
  if (result === "failed") {
    return strings.checks.failed
  }
  return strings.checks.partial
}

/**
 * Expandable chronological run history using immutable per-run `item_results` snapshots so edits
 * to a check never alter past walk-back records.
 */
export function CheckHistoryList({
  check,
  defaultExpandLatestHuman = true,
  onOpenTask,
}: {
  check: CheckModel
  defaultExpandLatestHuman?: boolean
  onOpenTask?: (idOrAlias: string) => void
}) {
  const reversed = [...check.runs].reverse()
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    if (!defaultExpandLatestHuman) {
      return new Set()
    }
    const latestHumanWithItems = reversed.find(
      (run) => run.author_type === "human" && run.item_results && run.item_results.length > 0,
    )
    return latestHumanWithItems ? new Set([latestHumanWithItems.id]) : new Set()
  })

  if (reversed.length === 0) {
    return <p className="text-xs text-fg-muted">{strings.checks.neverRun}</p>
  }

  const toggle = (runId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(runId)) {
        next.delete(runId)
      } else {
        next.add(runId)
      }
      return next
    })
  }

  return (
    <ul className="flex flex-col gap-2">
      {reversed.map((run) => {
        const items = run.item_results ?? []
        const hasItems = items.length > 0
        const isExpanded = hasItems && expandedIds.has(run.id)
        const coverage = computeRunCoverage(run)
        const shortDate = formatShortDate(run.ran_at)
        const authorTip =
          run.author_type === "agent"
            ? strings.checks.agentAuthorTooltip
            : strings.checks.humanAuthorTooltip

        return (
          <li
            key={run.id}
            className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-2.5"
          >
            {hasItems ? (
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => toggle(run.id)}
                className="flex w-full flex-wrap items-center gap-1.5 text-left text-xs"
              >
                {isExpanded ? (
                  <ChevronDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                )}
                {run.author_type === "agent" ? (
                  <AgentResultIconPill result={run.result} author={run.author} date={shortDate} />
                ) : (
                  <HumanResultIconPill
                    result={run.result}
                    tooltip={strings.checks.humanRunTooltip(
                      resultLabel(run.result),
                      run.author,
                      shortDate,
                    )}
                  />
                )}
                {coverage ? <SplitCoveragePill coverage={coverage} /> : null}
                {coverage && coverage.untested > 0 ? (
                  <UntestedCountPill
                    count={coverage.untested}
                    tooltip={strings.checks.untestedItemsCountTooltip(coverage.untested)}
                  />
                ) : null}
                {run.quick_validated ? (
                  <span data-tone="warning" className="fui-badge">
                    {strings.checks.quickValidatedBadge}
                  </span>
                ) : null}
                <span
                  data-tooltip={authorTip}
                  className="tabular-nums ml-auto inline-flex items-center gap-1 text-xs text-fg-muted"
                >
                  {run.author_type === "agent" ? (
                    <Bot className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <User className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>{run.author}</span>
                  <span>·</span>
                  <span>{shortDate}</span>
                </span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {run.author_type === "agent" ? (
                  <AgentResultIconPill result={run.result} author={run.author} date={shortDate} />
                ) : (
                  <HumanResultIconPill
                    result={run.result}
                    tooltip={strings.checks.humanRunTooltip(
                      resultLabel(run.result),
                      run.author,
                      shortDate,
                    )}
                  />
                )}
                <span
                  data-tooltip={authorTip}
                  className="tabular-nums ml-auto inline-flex items-center gap-1 text-xs text-fg-muted"
                >
                  {run.author_type === "agent" ? (
                    <Bot className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <User className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>{run.author}</span>
                  <span>·</span>
                  <span>{shortDate}</span>
                </span>
              </div>
            )}

            {run.evidence ? (
              <MarkdownBody
                content={run.evidence}
                onOpenTask={onOpenTask}
                compact
                className="text-xs text-fg-secondary"
              />
            ) : null}

            {isExpanded ? (
              <ul className="mt-1 flex flex-col gap-1.5 border-t border-line pt-2">
                {items.map((item) => {
                  const tierTip =
                    item.tier === "main"
                      ? strings.checks.itemTierMainTooltip
                      : strings.checks.itemTierSubTooltip
                  return (
                    <li
                      key={`${run.id}:${item.item_id}`}
                      className={`flex items-start gap-2 text-xs ${
                        item.status === "untested" ? "opacity-85" : ""
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">
                        {item.status === "passed" ? (
                          <Check className="size-3.5 text-success" aria-hidden="true" />
                        ) : item.status === "failed" ? (
                          <X className="size-3.5 text-danger" aria-hidden="true" />
                        ) : (
                          <CircleDashed className="size-3.5 text-warning" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-1.5">
                          <span
                            data-tooltip={tierTip}
                            className={`mt-0.5 shrink-0 ${
                              item.tier === "main" ? "text-accent" : "text-fg-muted"
                            }`}
                          >
                            <TierIcon tier={item.tier} className="size-3" />
                          </span>
                          <span
                            className={
                              item.status === "untested" ? "text-fg-secondary" : "text-fg"
                            }
                          >
                            {item.header ? (
                              <span className="mr-1.5 text-xs font-medium text-fg-muted">
                                [{item.header}]
                              </span>
                            ) : null}
                            {item.text}
                          </span>
                        </div>
                        {item.note ? (
                          <p className="mt-0.5 border-l-2 border-danger pl-2 text-xs text-danger select-text">
                            {item.note}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

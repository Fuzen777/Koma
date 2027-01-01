import { type ReactNode } from "react"
import type { Check } from "../bindings/Check"
import type { CheckSections } from "../bindings/CheckSections"
import { hasStructuredItems, latestAgentRun } from "../checkStructure"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { AgentResultIconPill, TierIcon } from "./CheckBadges"
import { CheckHistoryList } from "./CheckHistoryList"
import { MarkdownBody } from "./MarkdownBody"

interface CheckDetailsBodyProps {
  check: Check
  linkedTasksSlot?: ReactNode
  showLatestAgentRun?: boolean
  onOpenTask?: (idOrAlias: string) => void
}

/** The items of a check, read-only. */
export function CheckItemsView({ sections }: { sections: CheckSections }) {
  return (
    <div className="flex flex-col gap-2">
      {(["main", "sub"] as const).map((tier) => {
        const groups = sections[tier]
        if (groups.length === 0) {
          return null
        }
        const isMain = tier === "main"
        return (
          <div
            key={tier}
            className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg-secondary">
              <span className={isMain ? "text-accent" : "text-fg-muted"}>
                <TierIcon tier={tier} className="size-3" />
              </span>
              <span>
                {isMain ? strings.checks.mainTierHeading : strings.checks.subTierHeading}
              </span>
            </div>
            {groups.map((group, groupIndex) => (
              <div key={`${tier}-${groupIndex}`} className="flex flex-col gap-1">
                {group.header ? (
                  <span className="text-xs font-medium text-fg-muted">
                    {group.header}
                  </span>
                ) : null}
                <ul className="flex flex-col gap-1 pl-1">
                  {group.items.map((item) => (
                    <li key={item.id} className="text-xs text-fg">
                      <span>• {item.text}</span>
                      {item.expected ? (
                        <span className="ml-1.5 text-xs text-fg-secondary">
                          — {item.expected}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Shared read-only check details block used inside expandable `TaskChecksSection` rows.
 * Renders structured `Main` / `Sub` tiers when present (with `Target` / `GitBranch` icons) or
 * falls back to legacy Markdown, paired with immutable `CheckHistoryList`.
 */
export function CheckDetailsBody({
  check,
  linkedTasksSlot,
  showLatestAgentRun = false,
  onOpenTask,
}: CheckDetailsBodyProps) {
  const isStructured = hasStructuredItems(check.sections) && Boolean(check.sections)
  const agentRun = showLatestAgentRun ? latestAgentRun(check) : null

  return (
    <div className="flex flex-col gap-3">
      {isStructured && check.sections ? (
        <CheckItemsView sections={check.sections} />
      ) : check.steps.trim() ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-muted">{strings.checks.stepsLabel}</span>
          <MarkdownBody
            content={check.steps}
            onOpenTask={onOpenTask}
            compact
            className="text-xs text-fg-secondary"
          />
        </div>
      ) : null}

      {check.expected.trim() ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-muted">
            {strings.checks.expectedLabel}
          </span>
          <MarkdownBody
            content={check.expected}
            onOpenTask={onOpenTask}
            compact
            className="text-xs text-fg-secondary"
          />
        </div>
      ) : null}

      {linkedTasksSlot}

      {agentRun ? (
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <AgentResultIconPill
              result={agentRun.result}
              author={agentRun.author}
              date={formatShortDate(agentRun.ran_at)}
            />
            <span className="font-medium text-fg">{agentRun.author}</span>
            <span className="tabular-nums text-xs text-fg-muted">
              {formatShortDate(agentRun.ran_at)}
            </span>
          </div>
          {agentRun.evidence ? (
            <MarkdownBody
              content={agentRun.evidence}
              onOpenTask={onOpenTask}
              compact
              className="text-xs text-fg-secondary"
            />
          ) : null}
        </div>
      ) : null}

      {check.runs.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-fg-muted">
            {strings.checks.runHistoryHeading} ({check.runs.length})
          </span>
          <CheckHistoryList check={check} defaultExpandLatestHuman={false} onOpenTask={onOpenTask} />
        </div>
      ) : null}
    </div>
  )
}

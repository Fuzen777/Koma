import { useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import type { Check } from "../bindings/Check"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { CheckResultBadge } from "./CheckRunForm"
import { MarkdownBody } from "./MarkdownBody"

interface CheckDetailsBodyProps {
  check: Check
  /** Optional override for `check.steps` (used by `RunCheckModal`'s ephemeral checklist scratchpad). */
  stepsContent?: string
  onToggleStepsChecklist?: (nextMarkdown: string) => void
  /** Extra badge or pill shown on the right of the Steps heading (e.g. checked progress). */
  stepsHeaderExtra?: ReactNode
  linkedTasksSlot?: ReactNode
  showLatestAgentRun?: boolean
  collapsibleHistory?: boolean
  onOpenTask?: (idOrAlias: string) => void
}

/**
 * Shared read-only check details block rendered inside expandable `TaskChecksSection` rows,
 * `ChecksView`'s library rows, and `RunCheckModal`.
 */
export function CheckDetailsBody({
  check,
  stepsContent,
  onToggleStepsChecklist,
  stepsHeaderExtra,
  linkedTasksSlot,
  showLatestAgentRun = false,
  collapsibleHistory = false,
  onOpenTask,
}: CheckDetailsBodyProps) {
  const [historyOpen, setHistoryOpen] = useState(!collapsibleHistory)
  const effectiveSteps = stepsContent ?? check.steps
  const agentRun = showLatestAgentRun
    ? [...check.runs].reverse().find((run) => run.author_type === "agent")
    : undefined
  const reversedRuns = check.runs.length > 0 ? [...check.runs].reverse() : []

  return (
    <div className="flex flex-col gap-3">
      {effectiveSteps.trim() ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.checks.stepsLabel}
            </span>
            {stepsHeaderExtra}
          </div>
          <MarkdownBody
            content={effectiveSteps}
            onToggleChecklist={onToggleStepsChecklist}
            onOpenTask={onOpenTask}
            className="text-xs text-fg-secondary"
          />
        </div>
      ) : null}

      {check.expected.trim() ? (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-fg-muted">
            {strings.checks.expectedLabel}
          </span>
          <MarkdownBody
            content={check.expected}
            onOpenTask={onOpenTask}
            className="text-xs text-fg-secondary"
          />
        </div>
      ) : null}

      {linkedTasksSlot}

      {agentRun ? (
        <div className="flex flex-col gap-0.5 rounded-lg border border-line bg-surface px-3 py-2">
          <span className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-fg-muted">
            <span>{strings.checks.latestAgentRun}</span>
            <CheckResultBadge result={agentRun.result} />
            <span className="tabular-nums">
              {formatShortDate(agentRun.ran_at)} · {agentRun.author}
            </span>
          </span>
          {agentRun.evidence ? (
            <p className="text-xs text-fg-secondary select-text">{agentRun.evidence}</p>
          ) : null}
        </div>
      ) : null}

      {reversedRuns.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {collapsibleHistory ? (
            <button
              type="button"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((prev) => !prev)}
              className="flex w-fit items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg"
            >
              {historyOpen ? (
                <ChevronDown className="size-3" aria-hidden="true" />
              ) : (
                <ChevronRight className="size-3" aria-hidden="true" />
              )}
              <span>
                {strings.checks.runHistoryHeading} ({reversedRuns.length})
              </span>
            </button>
          ) : (
            <span className="text-[11px] font-medium text-fg-muted">
              {strings.checks.runHistoryHeading}
            </span>
          )}
          {historyOpen ? (
            <ul className="flex flex-col gap-1.5">
              {reversedRuns.map((run) => (
                <li key={run.id} className="flex flex-wrap items-baseline gap-2 text-xs">
                  <CheckResultBadge result={run.result} />
                  <span className="tabular-nums text-fg-muted">
                    {formatShortDate(run.ran_at)} · {run.author}
                    {run.author_type === "agent" ? ` (${strings.checks.agentRun})` : ""}
                  </span>
                  {run.evidence ? (
                    <span className="text-fg-secondary select-text">{run.evidence}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

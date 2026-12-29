import { useState } from "react"
import { ChevronDown, ChevronRight, FlaskConical, Play, X } from "lucide-react"
import { formatApiError, linkCheck } from "../api"
import type { TaskCheckStatus } from "../bindings/TaskCheckStatus"
import type { TaskRecord } from "../bindings/TaskRecord"
import { checkDraftKey, isCheckStarted, useCheckDrafts } from "../checkDrafts"
import { otherOutstandingChecksFromTaskChecks } from "../checkRunActions"
import {
  computeCheckCoverage,
  computeRunCoverage,
  getEffectiveSections,
  latestAgentRun,
  latestHumanRun,
  latestHumanRunWithItems,
} from "../checkStructure"
import { useCheckMutation, useChecks } from "../queries"
import { strings } from "../strings"
import { formatShortDate } from "../taskUtils"
import { useToast } from "../toast"
import {
  AgentResultIconPill,
  HumanResultIconPill,
  SplitCoveragePill,
  StartedCheckPill,
  UntestedCountPill,
} from "./CheckBadges"
import { CheckDetailsBody } from "./CheckDetailsBody"
import { RunCheckModal } from "./RunCheckModal"

/** Drawer section: expandable manual checks this task needs before Done, with Run, Link, and Unlink. */
export function TaskChecksSection({
  record,
  checks,
  onOpenTask,
}: {
  record: TaskRecord
  checks: ReadonlyArray<TaskCheckStatus>
  onOpenTask?: (idOrAlias: string) => void
}) {
  const { data: library = [] } = useChecks(record.project_uid)
  const mutation = useCheckMutation()
  const drafts = useCheckDrafts()
  const { pushToast } = useToast()
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [runningCheckId, setRunningCheckId] = useState<string | null>(null)
  const linkable = library.filter(
    (summary) => !checks.some((linked) => linked.check_id === summary.check.id),
  )

  const toggleExpanded = (checkId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(checkId)) {
        next.delete(checkId)
      } else {
        next.add(checkId)
      }
      return next
    })
  }

  const setLinked = (checkId: string, linked: boolean) =>
    void mutation
      .mutateAsync({ run: () => linkCheck(record.project_uid, checkId, record.task.id, linked) })
      .catch((error) =>
        pushToast({
          tone: "error",
          title: strings.checks.failedTitle,
          message: formatApiError(error),
        }),
      )

  if (checks.length === 0 && linkable.length === 0) {
    return null
  }

  const runningLinked = runningCheckId
    ? checks.find((item) => item.check_id === runningCheckId)
    : undefined
  const runningSummary = runningCheckId
    ? library.find((summary) => summary.check.id === runningCheckId)
    : undefined

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-fg-secondary uppercase">
          {strings.checks.heading}
        </h2>
        {linkable.length > 0 ? (
          <select
            aria-label={strings.checks.linkCheck}
            value=""
            onChange={(event) => event.target.value && setLinked(event.target.value, true)}
            className="h-7 rounded border border-line bg-input px-2 text-xs text-fg-secondary"
          >
            <option value="">{strings.checks.linkCheck}</option>
            {linkable.map((summary) => (
              <option key={summary.check.id} value={summary.check.id}>
                {summary.check.title}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {checks.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
          {checks.map((check) => {
            const isExpanded = expandedIds.has(check.check_id)
            const summary = library.find((item) => item.check.id === check.check_id)
            const model = summary?.check
            const effective = model ? getEffectiveSections(model) : null
            const lastHumanItems = model ? latestHumanRunWithItems(model) : null
            const lastHuman = model ? latestHumanRun(model) : null
            const lastAgent = model ? latestAgentRun(model) : null
            const coverage = lastHumanItems
              ? computeRunCoverage(lastHumanItems)
              : effective
                ? computeCheckCoverage(effective.sections, {})
                : null

            return (
              <li key={check.check_id} className="flex flex-col gap-2 px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpanded(check.check_id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="size-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                    )}
                    <FlaskConical
                      className={`size-3.5 shrink-0 ${
                        check.outstanding ? "text-warning" : "text-fg-muted"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-xs text-fg">{check.title}</span>
                  </button>

                  {model &&
                  effective &&
                  isCheckStarted(
                    drafts[checkDraftKey(record.project_uid, model.id)],
                    effective.sections,
                  ) ? (
                    <StartedCheckPill />
                  ) : null}

                  {coverage ? (
                    <SplitCoveragePill
                      coverage={coverage}
                      isLegacy={Boolean(effective?.isLegacy && !lastHumanItems)}
                    />
                  ) : null}

                  {lastHumanItems && coverage && coverage.untested > 0 ? (
                    <UntestedCountPill count={coverage.untested} />
                  ) : null}

                  {check.outstanding && lastAgent ? (
                    <AgentResultIconPill
                      result={lastAgent.result}
                      author={lastAgent.author}
                      date={formatShortDate(lastAgent.ran_at)}
                    />
                  ) : !check.outstanding && lastHuman ? (
                    <HumanResultIconPill
                      result={lastHuman.result}
                      tooltip={strings.checks.humanRunTooltip(
                        lastHuman.result === "passed"
                          ? strings.checks.passed
                          : lastHuman.result === "failed"
                            ? strings.checks.failed
                            : strings.checks.partial,
                        lastHuman.author,
                        formatShortDate(lastHuman.ran_at),
                      )}
                    />
                  ) : null}

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      setRunningCheckId(check.check_id)
                    }}
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-line bg-input px-2 text-[11px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
                  >
                    <Play className="size-3" aria-hidden="true" />
                    <span>{strings.checks.run}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={strings.checks.unlink}
                    data-tooltip={strings.checks.unlink}
                    onClick={(event) => {
                      event.stopPropagation()
                      setLinked(check.check_id, false)
                    }}
                    className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted transition-colors hover:bg-input hover:text-fg"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                {isExpanded && summary ? (
                  <div className="pt-1 pl-5">
                    <CheckDetailsBody
                      check={summary.check}
                      showLatestAgentRun
                      onOpenTask={onOpenTask}
                    />
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}

      {runningSummary && runningLinked ? (
        <RunCheckModal
          key={runningSummary.check.id}
          projectUid={record.project_uid}
          summary={runningSummary}
          gatedTaskIds={runningLinked.outstanding ? [record.task.id] : []}
          gatedTasks={
            runningLinked.outstanding
              ? [
                  {
                    id: record.task.id,
                    title: record.task.title,
                    reviewSince: record.task.review_since,
                  },
                ]
              : []
          }
          otherOutstanding={
            runningLinked.outstanding
              ? otherOutstandingChecksFromTaskChecks(
                  runningLinked.check_id,
                  record.task.id,
                  checks,
                )
              : undefined
          }
          onOpenTask={onOpenTask}
          onClose={() => setRunningCheckId(null)}
        />
      ) : null}
    </section>
  )
}

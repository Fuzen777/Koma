import { useState } from "react"
import { ChevronDown, ChevronRight, FileText, FlaskConical, Play, X } from "lucide-react"
import { Badge, Button, ComboBox, SectionHeading } from "@fuzen/ui/react"
import { createCheck, formatApiError, linkCheck } from "../api"
import type { TaskCheckStatus } from "../bindings/TaskCheckStatus"
import type { TaskRecord } from "../bindings/TaskRecord"
import { checkDraftKey, currentCheckDraft, isCheckStarted, useCheckDrafts } from "../checkDrafts"
import { otherOutstandingChecksFromTaskChecks } from "../checkRunActions"
import {
  computeCheckCoverage,
  computeRunCoverage,
  getEffectiveSections,
  latestAgentRun,
  latestHumanRun,
  latestHumanRunWithItems,
} from "../checkStructure"
import { gatedTaskOf } from "../gatedTasks"
import { isOngoing } from "../ongoing"
import { useCheckMutation, useChecks, useCheckTemplates } from "../queries"
import { strings } from "../strings"
import { TASK_SECTION_IDS } from "../taskSections"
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

  // A task has one check per template, which then comes back with each pass.
  const templates = useCheckTemplates(record.project_uid).filter(
    (template) =>
      !library.some(
        (summary) =>
          summary.check.template === template.id &&
          checks.some((linked) => linked.check_id === summary.check.id),
      ),
  )
  const isOngoingTask = isOngoing(record.task.labels)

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

  const change = (run: () => Promise<unknown>) =>
    void mutation
      .mutateAsync({ run })
      .catch((error) =>
        pushToast({
          tone: "error",
          title: strings.checks.failedTitle,
          message: formatApiError(error),
        }),
      )

  const setLinked = (checkId: string, linked: boolean) =>
    change(() => linkCheck(record.project_uid, checkId, record.task.id, linked))

  /** Picks come as `template:<id>` or `check:<id>`. */
  const addCheck = (picked: string) => {
    const separator = picked.indexOf(":")
    const id = picked.slice(separator + 1)
    if (picked.slice(0, separator) === "template") {
      change(() =>
        createCheck(record.project_uid, { title: "", template: id, tasks: [record.task.id] }),
      )
    } else {
      setLinked(id, true)
    }
  }
  const addOptions = [
    ...templates.map((template) => ({
      value: `template:${template.id}`,
      label: template.name,
      group: strings.checks.fromTemplateGroup,
    })),
    ...linkable.map((summary) => ({
      value: `check:${summary.check.id}`,
      label: summary.check.title,
      group: strings.checks.projectChecksGroup(record.project_name),
    })),
  ]

  if (checks.length === 0 && addOptions.length === 0) {
    return null
  }

  const runningLinked = runningCheckId
    ? checks.find((item) => item.check_id === runningCheckId)
    : undefined
  const runningSummary = runningCheckId
    ? library.find((summary) => summary.check.id === runningCheckId)
    : undefined

  return (
    <section id={TASK_SECTION_IDS.checks} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <SectionHeading level={2} title={strings.checks.heading} count={checks.length || undefined} className="min-w-0 flex-1" />
        {addOptions.length > 0 ? (
          <div className="w-52 shrink-0">
            <ComboBox
              // Starts empty again once a check was added.
              key={checks.length}
              ariaLabel={strings.checks.addCheck}
              placeholder={strings.checks.addCheck}
              emptyMessage={strings.checks.addCheckNoMatch}
              value={null}
              size="sm"
              options={addOptions}
              onChange={addCheck}
            />
          </div>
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
            // On an ongoing task, the last run was for an earlier pass.
            const coverage = lastHumanItems && !(isOngoingTask && check.outstanding)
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
                    <span className="min-w-0 truncate text-xs text-fg">{check.title}</span>
                    {model?.template ? (
                      <Badge icon={<FileText className="size-2.5" aria-hidden="true" />}>
                        {strings.checks.templateBadge}
                      </Badge>
                    ) : null}
                  </button>

                  {model &&
                  effective &&
                  isCheckStarted(
                    currentCheckDraft(
                      drafts[checkDraftKey(record.project_uid, model.id)],
                      summary?.pass_at,
                    ),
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

                  <Button
                    onClick={(event) => {
                      event.stopPropagation()
                      setRunningCheckId(check.check_id)
                    }}
                    className="shrink-0"
                    size="sm"
                  >
                    <Play className="size-3" aria-hidden="true" />
                    <span>{strings.checks.run}</span>
                  </Button>
                  <Button
                    aria-label={strings.checks.unlink}
                    tooltip={strings.checks.unlink}
                    onClick={(event) => {
                      event.stopPropagation()
                      setLinked(check.check_id, false)
                    }}
                    className="shrink-0"
                    variant="ghost"
                    size="icon-sm"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </Button>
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
          gatedTasks={runningLinked.outstanding ? [gatedTaskOf(record.task.id, record)] : []}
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

import { useState } from "react"
import { ChevronDown, CircleDashed, FlaskConical, ListChecks } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import type { CheckResult } from "../bindings/CheckResult"
import type { RecordRunItemInput } from "../bindings/RecordRunItemInput"
import { formatApiError, getTaskDetail, recordCheckRun } from "../api"
import { appendUncheckedToEvidence } from "../checkChecklist"
import { buildFollowUpIntro } from "../checkFollowUp"
import {
  allTaskChecksPassed,
  pendingDoneBadge,
  suggestedMove,
  type CheckRunMove,
  type OtherOutstandingChecks,
} from "../checkRunActions"
import { useNewTaskLauncher } from "../newTaskLauncher"
import { useCheckMutation, useProjects, useSettings, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { findStatusIdByGroup } from "../taskUtils"
import { useToast } from "../toast"
import { AutoGrowTextarea } from "./AutoGrowTextarea"
import { ContextMenu, type ContextMenuItem } from "./ContextMenu"
import { SegmentedControl } from "./SegmentedControl"

/**
 * Records a human run of a check: result, optional evidence summary, and optional per-item
 * snapshot results. When the check gates tasks in Review, Record & Mark Done only marks a task
 * Done when all of its linked checks have passed (silently skipping tasks with remaining checks).
 */
export function CheckRunForm({
  projectUid,
  checkId,
  checkTitle,
  linkedTaskIds = [],
  gatedTaskIds = [],
  otherOutstanding,
  uncheckedSteps,
  controlledResult,
  onResultChange,
  isResultOverride = false,
  evidence: controlledEvidence,
  onEvidenceChange,
  untestedCount = 0,
  itemResults,
  onResetTicks,
  onBusyChange,
  onFollowUpOpenChange,
  variant = "card",
  onCancel,
  onDone,
  onRecorded,
}: {
  projectUid: string
  checkId: string
  checkTitle: string
  /** Every task linked to the check, for a follow-up when none is waiting on it. */
  linkedTaskIds?: ReadonlyArray<string>
  /** Tasks in Review this check still holds back from Done. */
  gatedTaskIds?: ReadonlyArray<string>
  /** Remaining outstanding checks on gated tasks, for the badge beside Record & Mark Done. */
  otherOutstanding?: OtherOutstandingChecks
  /** Unchecked checklist step labels (optional fallback button). */
  uncheckedSteps?: ReadonlyArray<string>
  /** Optional controlled result driven by the structured runner. */
  controlledResult?: CheckResult
  onResultChange?: (next: CheckResult) => void
  /** Whether the controlled result was manually overridden. */
  isResultOverride?: boolean
  /** Optional controlled summary, kept by the structured runner with its ticks. */
  evidence?: string
  onEvidenceChange?: (next: string) => void
  /** Count of untested items in the current structured run. */
  untestedCount?: number
  /** Per-item snapshot results sent to `record_check_run`. */
  itemResults?: ReadonlyArray<RecordRunItemInput>
  /** Optional Reset Ticks action rendered on the left of the footer action row. */
  onResetTicks?: () => void
  /** Notified when recording starts or finishes so enclosing modals can lock dismissal. */
  onBusyChange?: (busy: boolean) => void
  /** Notified while New Task is open for a follow-up to this run. */
  onFollowUpOpenChange?: (open: boolean) => void
  variant?: "card" | "footer"
  /** Optional Cancel button callback (omitted inside the persistent Split Inbox pane). */
  onCancel?: () => void
  onDone?: () => void
  onRecorded?: (move: CheckRunMove) => void
}) {
  const [internalResult, setInternalResult] = useState<CheckResult>("passed")
  const [internalEvidence, setInternalEvidence] = useState("")
  const evidence = controlledEvidence ?? internalEvidence
  const setEvidence = onEvidenceChange ?? setInternalEvidence
  const [inFlight, setInFlight] = useState<CheckRunMove | null>(null)
  const [followUpMenu, setFollowUpMenu] = useState<{ x: number; y: number } | null>(null)
  const launcher = useNewTaskLauncher()
  const mutation = useCheckMutation()
  const updateTask = useUpdateTask()
  const { data: settings } = useSettings()
  const { data: projects = [] } = useProjects()
  const { pushToast } = useToast()
  const config = projects.find((project) => project.uid === projectUid)?.config
  const author = settings?.comment_author_name ?? ""
  const result = controlledResult ?? internalResult
  const setResult = onResultChange ?? setInternalResult

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })

  const moveGatedTasks = async (move: CheckRunMove, hasFollowUp: boolean): Promise<string[]> => {
    if (!config || move === "none") {
      return []
    }
    if (move === "back") {
      return [...gatedTaskIds]
    }
    const targetStatus = findStatusIdByGroup(config, "done")
    if (!targetStatus) {
      return []
    }
    const moved: string[] = []
    for (const taskId of gatedTaskIds) {
      const detail = await getTaskDetail(taskId, projectUid)
      // A follow-up takes over what this check found, so only the task's other checks count.
      const remaining = hasFollowUp
        ? detail.checks?.filter((check) => check.check_id !== checkId)
        : detail.checks
      if (detail.record.status_group === "done" || !allTaskChecksPassed(remaining)) {
        continue
      }
      const record = await updateTask.mutateAsync({
        idOrAlias: taskId,
        projectUid,
        input: { status: targetStatus },
        skipCheckGate: hasFollowUp,
      })
      if (record.status_group === "done") {
        moved.push(taskId)
      }
    }
    return moved
  }

  const save = async (move: CheckRunMove, hasFollowUp = false) => {
    setInFlight(move)
    onBusyChange?.(true)
    try {
      await mutation.mutateAsync({
        run: () =>
          recordCheckRun(projectUid, checkId, {
            result,
            evidence,
            author,
            author_type: "human",
            item_results: itemResults ? [...itemResults] : undefined,
            send_back_tasks:
              move === "back" && gatedTaskIds.length > 0 ? [...gatedTaskIds] : undefined,
          }),
      })
      const moved = await moveGatedTasks(move, hasFollowUp)
      if (moved.length > 0) {
        pushToast({
          tone: "success",
          title: move === "done" ? strings.checks.movedDoneTitle : strings.checks.sentBackTitle,
          message: moved.join(", "),
        })
      }
      setEvidence("")
      onRecorded?.(move)
      onDone?.()
    } catch (error) {
      fail(error)
    } finally {
      setInFlight(null)
      onBusyChange?.(false)
    }
  }

  // The run and the move wait until the follow-up exists, so closing New Task changes nothing.
  const openFollowUp = (move: CheckRunMove) => {
    onFollowUpOpenChange?.(true)
    launcher?.openCheckFollowUp({
      projectUid,
      taskIds: gatedTaskIds.length > 0 ? gatedTaskIds : linkedTaskIds,
      intro: buildFollowUpIntro(
        strings.checks.followUpLead(checkTitle),
        itemResults ?? [],
        evidence,
      ),
      onCreated: () => {
        onFollowUpOpenChange?.(false)
        void save(move, true)
      },
      onCancelled: () => onFollowUpOpenChange?.(false),
    })
  }
  const followUpItems: ContextMenuItem[] = [
    { id: "none", label: strings.checks.followUpOnly, onSelect: () => openFollowUp("none") },
    ...(gatedTaskIds.length > 0
      ? [
          {
            id: "back",
            label: strings.checks.followUpAndSendBack,
            onSelect: () => openFollowUp("back"),
          },
          {
            id: "done",
            label: strings.checks.followUpAndMarkDone,
            onSelect: () => openFollowUp("done"),
          },
        ]
      : []),
  ]

  const suggested = suggestedMove(result)
  const primary: CheckRunMove | null =
    gatedTaskIds.length === 0 ? "none" : suggested === "none" ? null : suggested
  const doneBadge = pendingDoneBadge(otherOutstanding, {
    checkSingular: strings.checks.otherCheckSingular,
    checkPlural: strings.checks.otherCheckPlural,
    of: strings.checks.readyOf,
    ready: strings.checks.readyLabel,
    skipSinglePrefix: strings.checks.skipDoneTooltipSingle,
    skipMultiPrefix: strings.checks.skipDoneTooltipMulti,
    partialReadyPrefix: strings.checks.partialDoneTooltipReady,
    partialSkippedPrefix: strings.checks.partialDoneTooltipSkipped,
  })
  const button = (move: CheckRunMove, label: string) => {
    const variant = move !== primary ? "secondary" : move === "back" ? "danger" : "primary"
    return (
      <Button
        key={move}
        variant={variant}
        size="sm"
        disabled={inFlight !== null}
        loading={inFlight === move}
        onClick={() => void save(move)}
      >
        {label}
      </Button>
    )
  }

  const canInsertUnchecked =
    !itemResults && (result === "partial" || result === "failed") && (uncheckedSteps?.length ?? 0) > 0

  return (
    <div
      className={
        variant === "footer"
          ? "flex flex-col gap-2.5"
          : "flex flex-col gap-2 rounded-lg border border-line bg-surface p-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label={strings.checks.resultLabel}
          hideLabel
          options={[
            {
              value: "passed",
              label: strings.checks.passed,
              tone: "success",
            },
            {
              value: "partial",
              label: strings.checks.partial,
              tone: "warning",
            },
            {
              value: "failed",
              label: strings.checks.failed,
              tone: "error",
            },
          ]}
          value={result}
          onChange={setResult}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          {itemResults ? (
            <>
              <span>
                {isResultOverride
                  ? strings.checks.manualOverrideHint
                  : strings.checks.autoDerivedHint}
              </span>
              {untestedCount > 0 ? (
                <span
                  data-tooltip={strings.checks.untestedItemsCountTooltip(untestedCount)}
                  className="tabular-nums inline-flex h-5 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] leading-none font-medium text-warning"
                >
                  <CircleDashed className="size-3 shrink-0" aria-hidden="true" />
                  <span>{untestedCount}</span>
                </span>
              ) : null}
            </>
          ) : canInsertUnchecked ? (
            <Button
              disabled={inFlight !== null}
              onClick={() =>
                setEvidence(
                  appendUncheckedToEvidence(
                    evidence,
                    uncheckedSteps!,
                    strings.checks.uncheckedStepsHeading,
                  ),
                )
              }
              size="sm"
            >
              <ListChecks className="size-3.5" aria-hidden="true" />
              <span>{strings.checks.insertUnchecked}</span>
            </Button>
          ) : null}
        </div>
      </div>

      <AutoGrowTextarea
        rows={1}
        aria-label={strings.checks.evidenceLabel}
        placeholder={
          itemResults ? strings.checks.evidenceSummaryPlaceholder : strings.checks.evidencePlaceholder
        }
        value={evidence}
        onChange={(event) => setEvidence(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && inFlight === null) {
            event.preventDefault()
            event.stopPropagation()
            void save(primary ?? "none")
          }
        }}
        className="fui-textarea"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {onResetTicks ? (
            <button
              type="button"
              disabled={inFlight !== null}
              onClick={onResetTicks}
              className="text-xs font-medium text-fg-muted transition-colors hover:text-fg hover:underline disabled:opacity-50"
            >
              {strings.checks.resetTicks}
            </button>
          ) : null}
          <span className="text-xs text-fg-muted">{strings.checks.evidenceShortcutHint}</span>
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {onCancel ? (
            <Button
              disabled={inFlight !== null}
              onClick={onCancel}
              variant="ghost"
              size="sm"
            >
              {strings.actions.cancel}
            </Button>
          ) : null}
          {launcher ? (
            <Button size="sm"
              disabled={inFlight !== null}
              aria-haspopup={followUpItems.length > 1 ? "menu" : undefined}
              onClick={(event) => {
                if (followUpItems.length === 1) {
                  openFollowUp("none")
                  return
                }
                const rect = event.currentTarget.getBoundingClientRect()
                setFollowUpMenu({ x: rect.left, y: rect.bottom + 4 })
              }}
            >
              <span>{strings.checks.followUp}</span>
              {followUpItems.length > 1 ? (
                <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
              ) : null}
            </Button>
          ) : null}
          {followUpMenu ? (
            <ContextMenu
              x={followUpMenu.x}
              y={followUpMenu.y}
              groups={[{ id: "follow-up", items: followUpItems }]}
              onClose={() => setFollowUpMenu(null)}
            />
          ) : null}
          {gatedTaskIds.length > 0
            ? [
                button("none", strings.checks.recordRun),
                button("back", strings.checks.recordAndSendBack),
                <span key="done" className="inline-flex items-center gap-1.5">
                  {button("done", strings.checks.recordAndMarkDone)}
                  {doneBadge ? (
                    <span
                      data-tooltip={doneBadge.tooltip}
                      aria-label={doneBadge.tooltip}
                      className="tabular-nums inline-flex h-5 shrink-0 items-center gap-1 rounded border border-warning-border bg-warning-soft px-1.5 text-[11px] leading-none font-medium text-warning"
                    >
                      <FlaskConical className="size-2.5" aria-hidden="true" />
                      <span>{doneBadge.label}</span>
                    </span>
                  ) : null}
                </span>,
              ]
            : button("none", strings.checks.recordRun)}
        </div>
      </div>
    </div>
  )
}

/** Small colored result word for a run. */
export function CheckResultBadge({ result }: { result: CheckResult | null | undefined }) {
  if (!result) {
    return <span className="text-xs text-fg-muted">{strings.checks.neverRun}</span>
  }
  const tone =
    result === "passed" ? "text-success" : result === "failed" ? "text-danger" : "text-warning"
  const label =
    result === "passed"
      ? strings.checks.passed
      : result === "failed"
        ? strings.checks.failed
        : strings.checks.partial
  return <span className={`text-xs font-medium ${tone}`}>{label}</span>
}

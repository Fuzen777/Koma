import { useState } from "react"
import { FlaskConical, LoaderCircle } from "lucide-react"
import type { CheckResult } from "../bindings/CheckResult"
import { addComment, formatApiError, getTaskDetail, recordCheckRun } from "../api"
import {
  allTaskChecksPassed,
  pendingDoneBadge,
  sentBackComment,
  suggestedMove,
  type CheckRunMove,
  type OtherOutstandingChecks,
} from "../checkRunActions"
import { newTaskDefaults } from "../newTaskDefaults"
import { useCheckMutation, useProjects, useSettings, useUpdateTask } from "../queries"
import { strings } from "../strings"
import { findStatusIdByGroup } from "../taskUtils"
import { useToast } from "../toast"
import { AutoGrowTextarea } from "./AutoGrowTextarea"
import { SegmentedControl } from "./SegmentedControl"

const resultLabels: Record<CheckResult, string> = {
  passed: strings.checks.passed,
  partial: strings.checks.partial,
  failed: strings.checks.failed,
}

const secondaryButton =
  "relative h-7 rounded border border-line bg-input px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
const primaryButton =
  "relative h-7 rounded bg-accent-fill px-2.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"

/**
 * Records a human run of a check: result and evidence. When the check gates tasks in Review,
 * Record & Mark Done only marks a task Done when all of its linked checks have passed (silently
 * skipping tasks that still have outstanding checks or a non-passing run), and shows a badge beside
 * the button when other checks remain. Record & Send Back moves gated tasks to the project's New
 * Task Status with the run as a comment.
 */
export function CheckRunForm({
  projectUid,
  checkId,
  checkTitle,
  gatedTaskIds = [],
  otherOutstanding,
  onDone,
}: {
  projectUid: string
  checkId: string
  checkTitle: string
  /** Tasks in Review this check still holds back from Done. */
  gatedTaskIds?: ReadonlyArray<string>
  /** Remaining outstanding checks on gated tasks, for the badge beside Record & Mark Done. */
  otherOutstanding?: OtherOutstandingChecks
  onDone: () => void
}) {
  const [result, setResult] = useState<CheckResult>("passed")
  const [evidence, setEvidence] = useState("")
  const [inFlight, setInFlight] = useState<CheckRunMove | null>(null)
  const mutation = useCheckMutation()
  const updateTask = useUpdateTask()
  const { data: settings } = useSettings()
  const { data: projects = [] } = useProjects()
  const { pushToast } = useToast()
  const config = projects.find((project) => project.uid === projectUid)?.config
  const author = settings?.comment_author_name ?? ""

  const fail = (error: unknown) =>
    pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })

  const moveGatedTasks = async (move: CheckRunMove): Promise<string[]> => {
    if (!config || move === "none") {
      return []
    }
    const targetStatus =
      move === "done"
        ? findStatusIdByGroup(config, "done")
        : (newTaskDefaults(config, config, settings).status?.id ?? null)
    if (!targetStatus) {
      return []
    }
    const moved: string[] = []
    for (const taskId of gatedTaskIds) {
      if (move === "done") {
        // Re-check fresh details after recording the run; skip silently if anything is still outstanding.
        const detail = await getTaskDetail(taskId, projectUid)
        if (detail.record.status_group === "done" || !allTaskChecksPassed(detail.checks)) {
          continue
        }
      }
      const record = await updateTask.mutateAsync({
        idOrAlias: taskId,
        projectUid,
        input: { status: targetStatus },
      })
      if (move === "back") {
        await addComment(taskId, projectUid, {
          author,
          author_type: "human",
          body: sentBackComment(
            strings.checks.sentBackCommentHeading,
            checkTitle,
            resultLabels[result],
            evidence,
          ),
        })
        moved.push(taskId)
      } else if (record.status_group === "done") {
        moved.push(taskId)
      }
    }
    return moved
  }

  const save = async (move: CheckRunMove) => {
    setInFlight(move)
    try {
      await mutation.mutateAsync({
        run: () =>
          recordCheckRun(projectUid, checkId, { result, evidence, author, author_type: "human" }),
      })
      const moved = await moveGatedTasks(move)
      if (moved.length > 0) {
        pushToast({
          tone: "success",
          title: move === "done" ? strings.checks.movedDoneTitle : strings.checks.sentBackTitle,
          message: moved.join(", "),
        })
      }
      onDone()
    } catch (error) {
      fail(error)
    } finally {
      setInFlight(null)
    }
  }

  // Alone, Record Run is the main action. Beside the moves, the result picks the main one, and
  // Partial, which can lean either way, leaves all three equal.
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
  const button = (move: CheckRunMove, label: string) => (
    <button
      key={move}
      type="button"
      disabled={inFlight !== null}
      onClick={() => void save(move)}
      className={move === primary ? primaryButton : secondaryButton}
    >
      <span className={inFlight === move ? "invisible" : undefined}>{label}</span>
      {inFlight === move ? (
        <LoaderCircle className="absolute inset-0 m-auto size-3.5 animate-spin" aria-hidden="true" />
      ) : null}
    </button>
  )

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
      <SegmentedControl
        label={strings.checks.resultLabel}
        hideLabel
        options={[
          { value: "passed", label: strings.checks.passed },
          { value: "partial", label: strings.checks.partial },
          { value: "failed", label: strings.checks.failed },
        ]}
        value={result}
        onChange={setResult}
      />
      <AutoGrowTextarea
        rows={2}
        aria-label={strings.checks.evidenceLabel}
        placeholder={strings.checks.evidencePlaceholder}
        value={evidence}
        onChange={(event) => setEvidence(event.target.value)}
        className="resize-y rounded-lg border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-muted"
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={inFlight !== null}
          onClick={onDone}
          className="h-7 rounded px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
        >
          {strings.actions.cancel}
        </button>
        {gatedTaskIds.length > 0
          ? [
              button("none", strings.checks.recordRun),
              button("back", strings.checks.recordAndSendBack),
              <span key="done" className="inline-flex items-center gap-1.5">
                {button("done", strings.checks.recordAndMarkDone)}
                {doneBadge ? (
                  <span
                    title={doneBadge.tooltip}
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

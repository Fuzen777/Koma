import { useEffect, useState } from "react"
import { AnimatePresence } from "motion/react"
import { FlaskConical } from "lucide-react"
import { Button } from "@fuzen/ui/react"
import { formatApiError, recordCheckRun } from "../api"
import { setDoneGateHandler, type DoneGateRequest } from "../doneGate"
import { useCheckMutation, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { TierIcon } from "./CheckBadges"
import { LabelIcon } from "./LabelIcon"
import { MarkdownBody } from "./MarkdownBody"
import { TaskId, TaskReference } from "./TaskReference"
import { Dialog } from "./Dialog"

/**
 * Asks before a task with outstanding manual checks moves to Done, recapping each check so the
 * user knows what validating confirms. Quick-validating records `quick_validated: true` so every
 * skipped item is honestly marked Untested in Run History.
 */
export function DoneGateHost() {
  const [pending, setPending] = useState<{
    request: DoneGateRequest
    resolve: (go: boolean) => void
  } | null>(null)
  const [validating, setValidating] = useState(false)
  const checkMutation = useCheckMutation()
  const { data: settings } = useSettings()
  const { pushToast } = useToast()

  useEffect(() => {
    setDoneGateHandler(
      (request) => new Promise<boolean>((resolve) => setPending({ request, resolve })),
    )
    return () => setDoneGateHandler(null)
  }, [])

  useEffect(() => {
    if (!pending) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !validating) {
        event.stopPropagation()
        pending.resolve(false)
        setPending(null)
      }
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [pending, validating])

  const answer = (go: boolean) => {
    if (!pending) {
      return
    }
    pending.resolve(go)
    setPending(null)
  }

  const validateAndAnswer = async () => {
    if (!pending) {
      return
    }
    setValidating(true)
    try {
      await checkMutation.mutateAsync({
        run: async () => {
          for (const check of pending.request.checks) {
            await recordCheckRun(pending.request.projectUid, check.id, {
              result: "passed",
              evidence: strings.checks.gateValidatedEvidence,
              author: settings?.comment_author_name ?? "",
              author_type: "human",
              quick_validated: true,
            })
          }
        },
      })
      answer(true)
    } catch (error) {
      pushToast({ tone: "error", title: strings.checks.failedTitle, message: formatApiError(error) })
    } finally {
      setValidating(false)
    }
  }

  return (
    <AnimatePresence>
      {pending ? (
        <Dialog
          key={`${pending.request.taskId}-${pending.request.isOngoing ? "ongoing" : "checks"}`}
          title={pending.request.isOngoing ? strings.checks.gateOngoingTitle : strings.checks.gateTitle}
          icon={
            pending.request.isOngoing ? (
                <LabelIcon labelId="ongoing" className="size-4 text-warning" />
              ) : (
                <FlaskConical className="size-4 text-warning" aria-hidden="true" />
              )
          }
          size="md"
          onClose={() => (validating ? undefined : answer(false))}
          closeOnEscape={false}
          footer={
            <>
              <Button variant="boxless" disabled={validating} onClick={() => answer(false)}>
                {strings.actions.cancel}
              </Button>
              {pending.request.isOngoing ? null : (
                <Button variant="boxless" disabled={validating} onClick={() => answer(true)}>
                  {strings.checks.gateConfirm}
                </Button>
              )}
              <Button
                variant="primary"
                autoFocus
                loading={validating}
                onClick={() => (pending.request.isOngoing ? answer(true) : void validateAndAnswer())}
              >
                {pending.request.isOngoing
                  ? strings.checks.gateOngoingConfirm
                  : strings.checks.gateValidate}
              </Button>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-fg-secondary">
              <TaskReference as="span" taskId={pending.request.taskId} className="font-mono text-fg">
                <TaskId id={pending.request.taskId} />
              </TaskReference>{" "}
              — {pending.request.taskTitle}.{" "}
              {pending.request.isOngoing
                ? strings.checks.gateOngoingBody
                : strings.checks.gateBody}
            </p>
          <ul className="flex flex-col gap-2">
              {pending.request.checks.map((check) => (
                <li
                  key={check.id}
                  className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface px-3 py-2"
                >
                  <span className="text-sm font-medium text-fg">{check.title}</span>
                  {check.sections &&
                  (check.sections.main.length > 0 || check.sections.sub.length > 0) ? (
                    <div className="flex flex-col gap-1.5">
                      {(["main", "sub"] as const).map((tier) => {
                        const groups = check.sections![tier]
                        if (groups.length === 0) {
                          return null
                        }
                        return (
                          <div key={tier} className="flex flex-col gap-0.5 text-xs">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-medium ${
                                tier === "main" ? "text-accent" : "text-fg-muted"
                              }`}
                            >
                              <TierIcon tier={tier} className="size-3" />
                              <span>
                                {tier === "main"
                                  ? strings.checks.mainTier
                                  : strings.checks.subTier}
                              </span>
                            </span>
                            <ul className="flex flex-col gap-0.5 pl-4 text-fg-secondary">
                              {groups.flatMap((g) => g.items).map((item) => (
                                <li key={item.id}>• {item.text}</li>
                              ))}
                            </ul>
                          </div>
                        )
                      })}
                    </div>
                  ) : check.steps.trim() ? (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-medium text-fg-muted">
                        {strings.checks.stepsLabel}
                      </span>
                      <MarkdownBody content={check.steps} compact className="text-xs text-fg-secondary" />
                    </div>
                  ) : null}
                  {check.expected.trim() ? (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-medium text-fg-muted">
                        {strings.checks.expectedLabel}
                      </span>
                      <MarkdownBody content={check.expected} compact className="text-xs text-fg-secondary" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
        </Dialog>
      ) : null}
    </AnimatePresence>
  )
}

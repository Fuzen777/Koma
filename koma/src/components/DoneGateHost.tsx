import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { FlaskConical, LoaderCircle } from "lucide-react"
import { formatApiError, recordCheckRun } from "../api"
import { setDoneGateHandler, type DoneGateRequest } from "../doneGate"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION } from "../motion"
import { useCheckMutation, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { TierIcon } from "./CheckBadges"
import { LabelIcon } from "./LabelIcon"
import { MarkdownBody } from "./MarkdownBody"
import { TaskId, TaskReference } from "./TaskReference"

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
        <motion.div
          key={`${pending.request.taskId}-${pending.request.isOngoing ? "ongoing" : "checks"}`}
          {...BACKDROP_MOTION}
          role="dialog"
          aria-modal="true"
          aria-label={
            pending.request.isOngoing ? strings.checks.gateOngoingTitle : strings.checks.gateTitle
          }
          onClick={() => (validating ? undefined : answer(false))}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
        >
          <motion.div
            {...MODAL_PANEL_MOTION}
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-lg flex-col gap-3 rounded-xl border border-line-strong bg-bg p-5 shadow-2xl"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
              {pending.request.isOngoing ? (
                <LabelIcon labelId="ongoing" className="size-4 text-warning" />
              ) : (
                <FlaskConical className="size-4 text-warning" aria-hidden="true" />
              )}
              {pending.request.isOngoing
                ? strings.checks.gateOngoingTitle
                : strings.checks.gateTitle}
            </h2>
            <p className="text-sm text-fg-secondary">
              <TaskReference as="span" taskId={pending.request.taskId} className="font-mono text-fg">
                <TaskId id={pending.request.taskId} />
              </TaskReference>{" "}
              — {pending.request.taskTitle}.{" "}
              {pending.request.isOngoing
                ? strings.checks.gateOngoingBody
                : strings.checks.gateBody}
            </p>
            <ul className="koma-scroll flex min-h-0 flex-col gap-2 overflow-y-auto">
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
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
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
                      <span className="text-[11px] font-medium text-fg-muted">
                        {strings.checks.stepsLabel}
                      </span>
                      <MarkdownBody content={check.steps} className="text-xs text-fg-secondary" />
                    </div>
                  ) : null}
                  {check.expected.trim() ? (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-medium text-fg-muted">
                        {strings.checks.expectedLabel}
                      </span>
                      <MarkdownBody content={check.expected} className="text-xs text-fg-secondary" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={validating}
                onClick={() => answer(false)}
                className="h-8 rounded-lg px-3 text-sm font-medium text-fg-muted transition-colors hover:bg-input hover:text-fg disabled:opacity-50"
              >
                {strings.actions.cancel}
              </button>
              {pending.request.isOngoing ? null : (
                <button
                  type="button"
                  disabled={validating}
                  onClick={() => answer(true)}
                  className="h-8 rounded-lg border border-line bg-input px-3 text-sm font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
                >
                  {strings.checks.gateConfirm}
                </button>
              )}
              <button
                type="button"
                autoFocus
                disabled={validating}
                onClick={() =>
                  pending.request.isOngoing ? answer(true) : void validateAndAnswer()
                }
                className="relative h-8 rounded-lg bg-accent-fill px-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent-fill-hover disabled:opacity-50"
              >
                <span className={validating ? "invisible" : undefined}>
                  {pending.request.isOngoing
                    ? strings.checks.gateOngoingConfirm
                    : strings.checks.gateValidate}
                </span>
                {validating ? (
                  <LoaderCircle
                    className="absolute inset-0 m-auto size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

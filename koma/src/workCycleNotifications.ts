import type { NotificationChip } from "@fuzen/ui/core"
import type { AppSettings } from "./bindings/AppSettings"
import type { NotifySignal } from "./bindings/NotifySignal"
import { projectNotificationTarget } from "./notificationTargets"
import { strings } from "./strings"
import type { ToastInput } from "./toast"

/** Resolves whether work-cycle completion notifications are enabled for a project on this PC. */
export function shouldNotifyWorkComplete(
  settings: Pick<AppSettings, "notify_work_complete" | "notify_work_complete_projects"> | undefined,
  projectUid: string,
): boolean {
  const override = settings?.notify_work_complete_projects?.[projectUid]
  if (override !== undefined) {
    return override
  }
  return settings?.notify_work_complete ?? true
}

/** True when a work-cycle signal ended with deferred tasks or a blocker requiring attention. */
export function isWorkCycleAttention(signal: NotifySignal): boolean {
  return signal.deferred_count > 0 || signal.stop_reason === "blocked"
}

/** Converts a `NotifySignal` into an Option B sticky milestone toast payload. */
export function buildWorkCycleToastInput(signal: NotifySignal, playSound: boolean): ToastInput {
  const attention = isWorkCycleAttention(signal)
  const title =
    signal.subproject_name && signal.subproject_name.trim().length > 0
      ? `${signal.project_name} / ${signal.subproject_name.trim()}`
      : signal.project_name
  const badge = attention
    ? strings.notifications.workCompleteBadges.needsAttention
    : signal.stop_reason === "limit_reached"
      ? strings.notifications.workCompleteBadges.limitReached
      : signal.stop_reason === "stopped"
        ? strings.notifications.workCompleteBadges.cycleStopped
        : strings.notifications.workCompleteBadges.cycleDone
  const trimmedSummary = signal.summary?.trim()
  const message =
    trimmedSummary && trimmedSummary.length > 0
      ? trimmedSummary
      : attention
        ? strings.notifications.workCompleteFallbackSummary.attention
        : signal.stop_reason === "limit_reached"
          ? strings.notifications.workCompleteFallbackSummary.limitReached
          : signal.stop_reason === "stopped"
            ? strings.notifications.workCompleteFallbackSummary.stopped
            : strings.notifications.workCompleteFallbackSummary.done
  const chips: NotificationChip[] = [
    {
      label: strings.notifications.workCompleteChips.done,
      value: signal.done_count,
      tone: signal.done_count > 0 ? "success" : "neutral",
    },
    {
      label: strings.notifications.workCompleteChips.review,
      value: signal.review_count,
      tone: signal.review_count > 0 ? "info" : "neutral",
    },
    {
      label: strings.notifications.workCompleteChips.deferred,
      value: signal.deferred_count,
      tone: signal.deferred_count > 0 ? "warning" : "neutral",
    },
    {
      label: strings.notifications.workCompleteChips.left,
      value: signal.remaining_count,
      tone: "neutral",
    },
  ]

  return {
    tone: attention ? "warning" : "success",
    title,
    message,
    cardStyle: "milestone",
    badge,
    chips,
    sound: playSound ? "completion" : "none",
    durationMs: null,
    target: projectNotificationTarget(
      signal.project_uid,
      title,
      signal.subproject_id ?? undefined,
    ),
  }
}

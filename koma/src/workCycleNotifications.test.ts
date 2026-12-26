import { describe, expect, it } from "vitest"
import type { NotifySignal } from "./bindings/NotifySignal"
import {
  buildWorkCycleToastInput,
  isWorkCycleAttention,
  shouldNotifyWorkComplete,
} from "./workCycleNotifications"

function makeSignal(overrides: Partial<NotifySignal> = {}): NotifySignal {
  return {
    id: "sig-1",
    kind: "work_complete",
    project_uid: "proj-koma",
    project_name: "Koma",
    project_prefix: "KOMA",
    done_count: 2,
    review_count: 1,
    deferred_count: 0,
    remaining_count: 0,
    stop_reason: "queue_empty",
    summary: "Finished all ready tasks.",
    created_at: "2026-12-26T00:00:00Z",
    ...overrides,
  }
}

describe("workCycleNotifications", () => {
  it("resolves PC-local per-project overrides over global defaults", () => {
    const settings = {
      notify_work_complete: true,
      notify_work_complete_projects: {
        "proj-muted": false,
        "proj-forced": true,
      },
    }
    expect(shouldNotifyWorkComplete(settings, "proj-other")).toBe(true)
    expect(shouldNotifyWorkComplete(settings, "proj-muted")).toBe(false)
    expect(shouldNotifyWorkComplete(settings, "proj-forced")).toBe(true)

    const disabledGlobal = {
      ...settings,
      notify_work_complete: false,
    }
    expect(shouldNotifyWorkComplete(disabledGlobal, "proj-other")).toBe(false)
    expect(shouldNotifyWorkComplete(disabledGlobal, "proj-muted")).toBe(false)
    expect(shouldNotifyWorkComplete(disabledGlobal, "proj-forced")).toBe(true)
    expect(shouldNotifyWorkComplete(undefined, "proj-other")).toBe(true)
  })

  it("builds sticky milestone toast payloads for clean and attention cycles", () => {
    const clean = buildWorkCycleToastInput(makeSignal(), true)
    expect(clean.tone).toBe("success")
    expect(clean.cardStyle).toBe("milestone")
    expect(clean.badge).toBe("Cycle Done")
    expect(clean.durationMs).toBeNull()
    expect(clean.sound).toBe("completion")
    expect(clean.target).toEqual({ id: "project:proj-koma", label: "Koma" })
    expect(clean.chips).toEqual([
      { label: "Done", value: 2, tone: "success" },
      { label: "Review", value: 1, tone: "info" },
      { label: "Deferred", value: 0, tone: "neutral" },
      { label: "Left", value: 0, tone: "neutral" },
    ])

    const attentionSignal = makeSignal({
      subproject_id: "sidebar",
      subproject_name: "Sidebar",
      done_count: 1,
      review_count: 0,
      deferred_count: 1,
      remaining_count: 2,
      stop_reason: "blocked",
      summary: undefined,
    })
    expect(isWorkCycleAttention(attentionSignal)).toBe(true)
    const attention = buildWorkCycleToastInput(attentionSignal, false)
    expect(attention.tone).toBe("warning")
    expect(attention.title).toBe("Koma / Sidebar")
    expect(attention.badge).toBe("Needs Attention")
    expect(attention.sound).toBe("none")
    expect(attention.target).toEqual({
      id: "project:proj-koma/sidebar",
      label: "Koma / Sidebar",
    })
    expect(attention.chips?.[2]).toEqual({ label: "Deferred", value: 1, tone: "warning" })
    expect(attention.chips?.[3]).toEqual({ label: "Left", value: 2, tone: "neutral" })
  })
})

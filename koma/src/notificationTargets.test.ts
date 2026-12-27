import { describe, expect, it } from "vitest"
import {
  divergenceNotificationTarget,
  parseNotificationTarget,
  projectNotificationTarget,
  settingsNotificationTarget,
  taskNotificationTarget,
  whatsNewNotificationTarget,
} from "./notificationTargets"

describe("notificationTargets", () => {
  it("round-trips divergence targets", () => {
    const target = divergenceNotificationTarget("proj-123", "Koma")
    expect(target).toEqual({ id: "divergence:proj-123", label: "Koma" })
    expect(parseNotificationTarget(target)).toEqual({
      kind: "divergence",
      projectUid: "proj-123",
    })
  })

  it("round-trips project and subproject targets", () => {
    expect(parseNotificationTarget(projectNotificationTarget("proj-1", "Koma"))).toEqual({
      kind: "project",
      projectUid: "proj-1",
    })
    expect(
      parseNotificationTarget(projectNotificationTarget("proj-1", "Koma", "sidebar")),
    ).toEqual({
      kind: "project",
      projectUid: "proj-1",
      subprojectId: "sidebar",
    })
  })

  it("round-trips task targets and supports legacy task:<id>", () => {
    expect(
      parseNotificationTarget(taskNotificationTarget("KOMA-161", "Koma", "proj-1")),
    ).toEqual({
      kind: "task",
      projectUid: "proj-1",
      taskId: "KOMA-161",
    })
    expect(parseNotificationTarget(taskNotificationTarget("KOMA-161", "Koma"))).toEqual({
      kind: "task",
      taskId: "KOMA-161",
    })
    expect(parseNotificationTarget({ id: "task:KAGE-024", label: "Kagen" })).toEqual({
      kind: "task",
      taskId: "KAGE-024",
    })
  })

  it("round-trips whats-new and settings targets", () => {
    expect(parseNotificationTarget(whatsNewNotificationTarget("What's New"))).toEqual({
      kind: "whats-new",
    })
    expect(parseNotificationTarget(settingsNotificationTarget("Review", "setup"))).toEqual({
      kind: "settings",
      tab: "setup",
    })
    // Saved by versions without tabs, or naming a tab that no longer exists.
    expect(parseNotificationTarget({ id: "settings", label: "Review" })).toEqual({ kind: "settings" })
    expect(parseNotificationTarget({ id: "settings:gone", label: "Review" })).toEqual({
      kind: "settings",
    })
  })

  it("returns null for empty, malformed, or unknown targets", () => {
    expect(parseNotificationTarget(null)).toBeNull()
    expect(parseNotificationTarget(undefined)).toBeNull()
    expect(parseNotificationTarget({ id: "", label: "Empty" })).toBeNull()
    expect(parseNotificationTarget({ id: "divergence:", label: "No UID" })).toBeNull()
    expect(parseNotificationTarget({ id: "project:   ", label: "Blank" })).toBeNull()
    expect(parseNotificationTarget({ id: "task:proj-1/", label: "No Task" })).toBeNull()
    expect(parseNotificationTarget({ id: "unknown:123", label: "Other" })).toBeNull()
  })
})

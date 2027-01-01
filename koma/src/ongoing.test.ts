import { describe, expect, it } from "vitest"
import type { Comment } from "./bindings/Comment"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  buildPassComment,
  calendarDaysBetween,
  finishableTaskIds,
  isOngoing,
  lastPassMs,
} from "./ongoing"

function comment(body: string, created_at: string): Comment {
  return { id: created_at, author: "agent", author_type: "agent", body, created_at, updated_at: created_at }
}

describe("ongoing tasks", () => {
  it("are recognized by their label, whatever its case", () => {
    expect(isOngoing(["design", "Ongoing"])).toBe(true)
    expect(isOngoing(["design"])).toBe(false)
  })

  it("take their last pass from the latest pass comment only", () => {
    const comments = [
      comment(buildPassComment(""), "2026-12-01T10:00:00Z"),
      comment(buildPassComment("Checked the menus."), "2026-12-10T10:00:00Z"),
      comment("**Passed** the review", "2026-12-20T10:00:00Z"),
    ]
    expect(lastPassMs(comments)).toBe(Date.parse("2026-12-10T10:00:00Z"))
    expect(lastPassMs([comments[2]])).toBeNull()
  })

  it("are never marked Done or sent back by a check run", () => {
    const labels: Record<string, string[]> = { "KOMA-1": ["ongoing"], "KOMA-2": ["design"] }
    const find = (id: string) =>
      labels[id] ? ({ task: { id, labels: labels[id] } } as TaskRecord) : undefined
    expect(finishableTaskIds(["KOMA-1", "KOMA-2", "KOMA-3"], find)).toEqual(["KOMA-2", "KOMA-3"])
  })

  it("count calendar days, not spans of 24 hours", () => {
    const lateEvening = new Date(2026, 11, 26, 23, 50).getTime()
    const nextMorning = new Date(2026, 11, 27, 0, 10).getTime()
    expect(calendarDaysBetween(lateEvening, nextMorning)).toBe(1)
    expect(calendarDaysBetween(nextMorning, nextMorning)).toBe(0)
  })
})

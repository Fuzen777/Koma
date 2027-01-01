import { describe, expect, it } from "vitest"
import type { Comment } from "./bindings/Comment"
import { buildDeferralComment, latestDeferral, parseDeferralComment } from "./deferral"

function comment(body: string): Comment {
  return {
    id: body,
    author: "agent",
    author_type: "agent",
    body,
    created_at: "2026-12-05T00:00:00Z",
    updated_at: "2026-12-05T00:00:00Z",
  }
}

describe("deferral", () => {
  it("builds the same body as the core", () => {
    expect(buildDeferralComment("Transient failures\nare rare", "Logged failures rise")).toBe(
      "**Deferred**\n\n- **Why Deferred:** Transient failures\n  are rare\n- **Trigger:** Logged failures rise",
    )
    expect(buildDeferralComment("- Rare\n- Slow", null)).toBe(
      "**Deferred**\n\n- **Why Deferred:**\n  - Rare\n  - Slow",
    )
    expect(buildDeferralComment(" ", null)).toBeNull()
  })

  it("reads one value or both back", () => {
    expect(parseDeferralComment("**Deferred**\n\n- **Trigger:** Users ask")).toEqual({
      whyDeferred: null,
      trigger: "Users ask",
    })
    expect(parseDeferralComment("A normal comment")).toBeNull()
  })

  it("reads paragraphs and lists back as they were written", () => {
    const why = "First paragraph\n\nThen:\n- **one**\n  - nested\n- two"
    const trigger = "1. Users ask\n2. It breaks"
    expect(parseDeferralComment(buildDeferralComment(why, trigger) ?? "")).toEqual({
      whyDeferred: why,
      trigger,
    })
  })

  it("uses the latest deferral comment", () => {
    const comments = [
      comment(buildDeferralComment("First", null) ?? ""),
      comment(buildDeferralComment("Second", "Then") ?? ""),
      comment("Unrelated"),
    ]
    expect(latestDeferral(comments)).toEqual({ whyDeferred: "Second", trigger: "Then" })
    expect(latestDeferral([comment("Unrelated")])).toBeNull()
  })
})

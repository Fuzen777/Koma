import { describe, expect, it } from "vitest"
import type { Comment } from "./bindings/Comment"
import type { TaskCheckStatus } from "./bindings/TaskCheckStatus"
import { resolveCheckReturnComment } from "./checkReturnComment"

function makeComment(overrides: Partial<Comment>): Comment {
  return {
    id: "c-1",
    author: "Fuzen",
    author_type: "human",
    body: "",
    created_at: "2026-12-27T16:47:29Z",
    updated_at: "2026-12-27T16:47:29Z",
    ...overrides,
  }
}

const LINKED_CHECKS: TaskCheckStatus[] = [
  {
    check_id: "android-landscape-sidebar-immersive-nav-bar",
    title: "Android Landscape Sidebar & Immersive Nav Bar",
    outstanding: true,
    last_run: null,
  },
]

describe("resolveCheckReturnComment", () => {
  it("prefers structured check_return metadata when present", () => {
    const comment = makeComment({
      body: "Ignored fallback",
      check_return: {
        check_id: "sidebar-check",
        check_title: "Sidebar Check",
        run_id: "run-42",
        result: "partial",
        evidence: "  Summary note  ",
        failed_items: [
          {
            tier: "sub",
            header: "Cutouts",
            text: "Check reverse landscape.",
            note: "  Clipped icon  ",
          },
        ],
      },
    })

    expect(resolveCheckReturnComment(comment, LINKED_CHECKS)).toEqual({
      checkId: "sidebar-check",
      checkTitle: "Sidebar Check",
      runId: "run-42",
      result: "partial",
      evidence: "Summary note",
      failedItems: [
        {
          tier: "sub",
          header: "Cutouts",
          text: "Check reverse landscape.",
          note: "Clipped icon",
        },
      ],
      isLegacy: false,
    })
  })

  it("parses exact legacy @KAGE-057 single-line em-dash comments and matches check ID by title", () => {
    const comment = makeComment({
      body: [
        "**Sent Back by Check:** Android Landscape Sidebar & Immersive Nav Bar (Failed)",
        "",
        "**Failed items:**",
        "- [Main] Verify the left sidebar state on landscape entry (in both rotation directions). — [+] looks very weird : thin sig color bar instead of a square. The sidebar isn’t wide enough to accomodate it.",
        "- [Main] Tap the sidebar expand button in landscape and scroll the sidebar down. — Works, but only the chapters should scroll ; the items below the bottom separator should be sticky.",
      ].join("\n"),
    })

    expect(resolveCheckReturnComment(comment, LINKED_CHECKS)).toEqual({
      checkId: "android-landscape-sidebar-immersive-nav-bar",
      checkTitle: "Android Landscape Sidebar & Immersive Nav Bar",
      result: "failed",
      evidence: undefined,
      failedItems: [
        {
          tier: "main",
          header: undefined,
          text: "Verify the left sidebar state on landscape entry (in both rotation directions).",
          note: "[+] looks very weird : thin sig color bar instead of a square. The sidebar isn’t wide enough to accomodate it.",
        },
        {
          tier: "main",
          header: undefined,
          text: "Tap the sidebar expand button in landscape and scroll the sidebar down.",
          note: "Works, but only the chapters should scroll ; the items below the bottom separator should be sticky.",
        },
      ],
      isLegacy: true,
    })
  })

  it("parses new indented blockquote notes, subheaders, Sub tier, and missing notes", () => {
    const comment = makeComment({
      body: [
        "**Sent Back by Check:** Layout Check (Partial)",
        "",
        "Nav bar works cleanly.",
        "",
        "**Failed items:**",
        "- [Main] [Landscape Sidebar] Collapse sidebar on entry.",
        "  > First line of note.",
        "  > Second line of note.",
        "- [Sub] [Notch] Rotate 180 degrees.",
      ].join("\n"),
    })

    expect(resolveCheckReturnComment(comment)).toEqual({
      checkId: undefined,
      checkTitle: "Layout Check",
      result: "partial",
      evidence: "Nav bar works cleanly.",
      failedItems: [
        {
          tier: "main",
          header: "Landscape Sidebar",
          text: "Collapse sidebar on entry.",
          note: "First line of note.\nSecond line of note.",
        },
        {
          tier: "sub",
          header: "Notch",
          text: "Rotate 180 degrees.",
          note: undefined,
        },
      ],
      isLegacy: true,
    })
  })

  it("parses evidence-only send-backs with zero failed items", () => {
    const comment = makeComment({
      body: "**Sent Back by Check:** Tray Restore Check (Partial)\n\nNeeds another design pass",
    })

    expect(resolveCheckReturnComment(comment)).toEqual({
      checkId: undefined,
      checkTitle: "Tray Restore Check",
      result: "partial",
      evidence: "Needs another design pass",
      failedItems: [],
      isLegacy: true,
    })
  })

  it("returns null for ordinary Markdown comments", () => {
    expect(
      resolveCheckReturnComment(
        makeComment({ body: "## Implementation Summary (2026-12-27)\n\nDone." }),
      ),
    ).toBeNull()
  })
})

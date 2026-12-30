import { describe, expect, it } from "vitest"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import {
  isBuiltinLabelId,
  isBuiltinStatusId,
  isBuiltinTypeId,
  priorityColorToken,
  resolveBoardColumnColor,
  resolveLabelColor,
  resolveStatusColor,
  resolveTypeColor,
  statusGroupColor,
  tintedBadgeStyle,
  tintedColumnStyle,
} from "./taxonomyColors"

function makeConfig(): ProjectConfig {
  return {
    schema_version: 1,
    name: "Demo",
    prefix: "DEMO",
    next_id: 1,
    default_template: null,
    types: [
      { id: "bug", label: "Bug", color: "pink" },
      { id: "spike", label: "Spike", color: "cyan" },
      { id: "notes", label: "Notes" },
    ],
    statuses: [
      { id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 0 },
      { id: "qa", label: "QA", group: "review", visible_on_board: true, order: 1, color: "#12ab34" },
      { id: "wait", label: "Wait", group: "triage", visible_on_board: true, order: 2 },
    ],
    labels: [
      { id: "agent-ready", label: "Agent Ready", color: "red" },
      { id: "epic", label: "Epic", color: "pink" },
      { id: "milestone", label: "Milestone", color: "cyan" },
      { id: "v1", label: "v1", color: "orange" },
      { id: "plain", label: "Plain" },
    ],
    templates: [],
  }
}

describe("taxonomyColors", () => {
  it("locks all 8 built-in types and 9 built-in labels to their fixed tokens", () => {
    expect(isBuiltinTypeId("bug")).toBe(true)
    expect(isBuiltinTypeId("spike")).toBe(false)
    expect(isBuiltinLabelId("quick-win")).toBe(true)
    expect(isBuiltinLabelId("epic")).toBe(true)
    expect(isBuiltinLabelId("milestone")).toBe(true)
    expect(isBuiltinLabelId("v1")).toBe(false)
    expect(isBuiltinStatusId("current")).toBe(true)
    expect(isBuiltinStatusId("qa")).toBe(false)

    const config = makeConfig()
    expect(resolveTypeColor("bug", config)).toBe("var(--color-hue-red)")
    expect(resolveTypeColor("feature", config)).toBe("var(--color-hue-blue)")
    expect(resolveTypeColor("improvement", config)).toBe("var(--color-hue-teal)")
    expect(resolveTypeColor("docs", config)).toBe("var(--color-hue-indigo)")
    expect(resolveTypeColor("idea", config)).toBe("var(--color-hue-violet)")
    expect(resolveTypeColor("concern", config)).toBe("var(--color-hue-amber)")
    expect(resolveTypeColor("task", config)).toBeNull()
    expect(resolveTypeColor("chore", config)).toBeNull()

    expect(resolveLabelColor("quick-win", config)).toBe("var(--color-accent)")
    expect(resolveLabelColor("breaking-change", config)).toBe("var(--color-hue-red)")
    expect(resolveLabelColor("design", config)).toBe("var(--color-hue-violet)")
    expect(resolveLabelColor("agent-ready", config)).toBe("var(--color-hue-green)")
    expect(resolveLabelColor("epic", config)).toBe("var(--color-hue-indigo)")
    expect(resolveLabelColor("milestone", config)).toBe("var(--color-hue-amber)")
    expect(resolveLabelColor("conditional", config)).toBeNull()
    expect(resolveLabelColor("maybe", config)).toBeNull()
    expect(resolveLabelColor("later", config)).toBeNull()
  })

  it("resolves custom colors and falls back cleanly for uncolored items", () => {
    const config = makeConfig()
    expect(resolveTypeColor("spike", config)).toBe("var(--color-hue-cyan)")
    expect(resolveTypeColor("notes", config)).toBeNull()

    expect(resolveLabelColor("v1", config)).toBe("var(--color-hue-orange)")
    expect(resolveLabelColor("plain", config)).toBeNull()

    expect(resolveStatusColor("qa", "review", config)).toBe("#12ab34")
    expect(resolveStatusColor("wait", "triage", config)).toBe("var(--color-group-triage)")
    expect(statusGroupColor("pending")).toBeNull()
    expect(statusGroupColor("active")).toBe("var(--color-group-active)")
    expect(statusGroupColor("done")).toBe("var(--color-success)")
    expect(statusGroupColor("parked")).toBeNull()
  })

  it("maps priority to the 1..10 CSS ramp and emits --badge-color styles", () => {
    expect(priorityColorToken(0)).toBe("var(--color-priority-1)")
    expect(priorityColorToken(1)).toBe("var(--color-priority-1)")
    expect(priorityColorToken(5)).toBe("var(--color-priority-5)")
    expect(priorityColorToken(10)).toBe("var(--color-priority-10)")
    expect(priorityColorToken(14)).toBe("var(--color-priority-10)")

    expect(tintedBadgeStyle(null)).toBeUndefined()
    expect(tintedBadgeStyle("var(--color-hue-red)")).toEqual({
      "--fui-badge-color": "var(--color-hue-red)",
    })
  })

  it("resolves subtle board column tints for status and type axes and skips neutral columns", () => {
    const config = makeConfig()
    expect(
      resolveBoardColumnColor({ axis: "status", valueId: "current", statusGroup: "active" }, config),
    ).toBe("var(--color-group-active)")
    expect(
      resolveBoardColumnColor({ axis: "status", valueId: "qa", statusGroup: "review" }, config),
    ).toBe("#12ab34")
    expect(
      resolveBoardColumnColor({ axis: "status", valueId: "pending", statusGroup: "pending" }, config),
    ).toBeNull()

    expect(resolveBoardColumnColor({ axis: "type", valueId: "bug" }, config)).toBe(
      "var(--color-hue-red)",
    )
    expect(resolveBoardColumnColor({ axis: "type", valueId: "spike" }, config)).toBe(
      "var(--color-hue-cyan)",
    )
    expect(resolveBoardColumnColor({ axis: "type", valueId: "task" }, config)).toBeNull()
    expect(resolveBoardColumnColor({ axis: "type", valueId: "chore" }, config)).toBeNull()

    expect(tintedColumnStyle(null)).toBeUndefined()
    expect(tintedColumnStyle("var(--color-hue-teal)")).toEqual({
      "--column-color": "var(--color-hue-teal)",
    })
  })
})

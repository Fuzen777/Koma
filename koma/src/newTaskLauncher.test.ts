import { describe, expect, it } from "vitest"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import {
  normalizeInitialRelated,
  resolveFollowUpTemplateId,
  resolveInheritedSubproject,
} from "./newTaskLauncher"

const PROJECT_CONFIG: ProjectConfig = {
  schema_version: 1,
  name: "Koma",
  prefix: "KOMA",
  next_id: 1,
  default_template: null,
  types: [],
  statuses: [],
  labels: [],
  templates: [],
  subprojects: [
    { id: "ui", name: "UI", archived: false },
    { id: "old", name: "Old", archived: true },
  ],
}

describe("newTaskLauncher", () => {
  it("resolves follow-up template from project then global then null", () => {
    expect(resolveFollowUpTemplateId("proj-fu", "global-fu")).toBe("proj-fu")
    expect(resolveFollowUpTemplateId(null, "global-fu")).toBe("global-fu")
    expect(resolveFollowUpTemplateId("", "")).toBeNull()
    expect(resolveFollowUpTemplateId(undefined, undefined)).toBeNull()
  })

  it("inherits the task's active subproject or falls back to the route subproject in the same project", () => {
    expect(
      resolveInheritedSubproject(PROJECT_CONFIG, "ui", "proj-a", "proj-a", "other"),
    ).toBe("ui")
    expect(
      resolveInheritedSubproject(PROJECT_CONFIG, "old", "proj-a", "proj-a", "ui"),
    ).toBe("ui")
    expect(
      resolveInheritedSubproject(PROJECT_CONFIG, null, "proj-a", "proj-a", "ui"),
    ).toBe("ui")
    expect(
      resolveInheritedSubproject(PROJECT_CONFIG, null, "proj-a", "proj-b", "ui"),
    ).toBeNull()
  })

  it("normalizes initial related IDs by trimming, dropping blanks, and deduplicating", () => {
    expect(normalizeInitialRelated(null)).toEqual([])
    expect(normalizeInitialRelated([])).toEqual([])
    expect(normalizeInitialRelated([" KOMA-1 ", "", "koma-1", "KOMA-2", "  "])).toEqual([
      "KOMA-1",
      "KOMA-2",
    ])
  })
})

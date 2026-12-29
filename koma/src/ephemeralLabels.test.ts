import { describe, expect, it } from "vitest"
import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  addQuickProjectLabel,
  isEphemeralLabelActive,
  isOfferedLabel,
  visibleProjectLabels,
} from "./ephemeralLabels"

function makeTask(id: string, statusGroup: TaskRecord["status_group"], labels: string[]): TaskRecord {
  return {
    internal_uid: id,
    project_uid: "p1",
    project_name: "Koma",
    project_prefix: "KOMA",
    status_group: statusGroup,
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: id,
      description: "",
      type: "feature",
      status: statusGroup,
      priority: 5,
      labels,
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-12-11T00:00:00Z",
      updated_at: "2026-12-11T00:00:00Z",
      closed_at: null,
    },
  }
}

const globalTax: GlobalTaxonomy = {
  statuses: [],
  types: [],
  labels: [{ id: "quick-win", label: "Quick Win" }],
  hidden_builtins: [],
}

function legacyConfig(): ProjectConfig {
  return {
    schema_version: 1,
    name: "Koma",
    prefix: "KOMA",
    next_id: 1,
    default_template: null,
    statuses: [],
    types: [],
    labels: [
      { id: "quick-win", label: "Quick Win" },
      { id: "v1", label: "v1", ephemeral: true },
      { id: "v0", label: "v0", ephemeral: true },
    ],
    templates: [],
  }
}

describe("ephemeralLabels", () => {
  it("keeps ephemeral labels visible while any non-Done task carries them, including Parked", () => {
    const config = legacyConfig()
    const tasks = [
      makeTask("KOMA-001", "parked", ["v1"]),
      makeTask("KOMA-002", "done", ["v0"]),
    ]

    expect(isEphemeralLabelActive("v1", tasks)).toBe(true)
    expect(isEphemeralLabelActive("v0", tasks)).toBe(false)
    expect(visibleProjectLabels(config, tasks).map((l) => l.id)).toEqual(["quick-win", "v1"])

    // Reopening a Done task makes the label active again.
    const reopened = [makeTask("KOMA-001", "done", ["v1"]), makeTask("KOMA-002", "pending", ["v0"])]
    expect(visibleProjectLabels(config, reopened).map((l) => l.id)).toEqual(["quick-win", "v0"])

    // alwaysIncludeIds keeps selected labels visible even when inactive.
    expect(visibleProjectLabels(config, [makeTask("KOMA-001", "done", ["v1"])], ["v1"]).map((l) => l.id)).toEqual([
      "quick-win",
      "v1",
    ])
  })

  it("writes quick-created labels to overrides for following projects and labels list for legacy", () => {
    const legacy = legacyConfig()
    const createdLegacy = addQuickProjectLabel(legacy, globalTax, "Alpha Release", true)
    expect(createdLegacy?.label).toEqual({ id: "alpha-release", label: "Alpha Release", ephemeral: true })
    expect(createdLegacy?.config.labels.map((l) => l.id)).toContain("alpha-release")
    expect(addQuickProjectLabel(legacy, globalTax, "v1", true)).toBeNull()

    const following: ProjectConfig = {
      ...legacy,
      labels: [{ id: "quick-win", label: "Quick Win" }],
      overrides: {
        generated: "",
        global_fingerprint: "fp",
      },
    }
    const createdFollowing = addQuickProjectLabel(following, globalTax, "Beta", false)
    expect(createdFollowing?.label).toEqual({ id: "beta", label: "Beta" })
    expect(createdFollowing?.config.overrides?.added_labels).toEqual([{ id: "beta", label: "Beta" }])
    expect(createdFollowing?.config.overrides?.after?.["label:beta"]).toBe("quick-win")
    // Following projects never mutate config.labels directly.
    expect(createdFollowing?.config.labels.map((l) => l.id)).toEqual(["quick-win"])
    expect(addQuickProjectLabel(following, globalTax, "Quick Win", true)).toBeNull()
  })
})

describe("Sent Back label", () => {
  it("is offered only on a task that has it, and filters only while an open task carries it", () => {
    expect(isOfferedLabel("sent-back", [])).toBe(false)
    expect(isOfferedLabel("sent-back", ["Sent-Back"])).toBe(true)
    expect(isOfferedLabel("design", [])).toBe(true)

    const base = legacyConfig()
    const config = { ...base, labels: [...base.labels, { id: "sent-back", label: "Sent Back" }] }
    const ids = (tasks: TaskRecord[]) => visibleProjectLabels(config, tasks).map((l) => l.id)
    expect(ids([])).toEqual(["quick-win"])
    expect(ids([makeTask("KOMA-001", "pending", ["sent-back"])])).toEqual([
      "quick-win",
      "sent-back",
    ])
  })
})

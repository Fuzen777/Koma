import { describe, expect, it } from "vitest"
import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { LabelDef } from "./bindings/LabelDef"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  applyGlobalLabelChange,
  applyProjectLabelChange,
  applyProjectLabelDelete,
  applyProjectLabelHide,
  countLabelUsage,
  resolveLabelQuickEdit,
} from "./labelQuickEdit"

const BUILTIN_LABELS: LabelDef[] = [
  { id: "quick-win", label: "Quick Win" },
  { id: "agent-ready", label: "Agent Ready" },
  { id: "design", label: "Design" },
  { id: "breaking-change", label: "Breaking Change" },
  { id: "conditional", label: "Conditional" },
  { id: "maybe", label: "Maybe" },
  { id: "later", label: "Later" },
  { id: "epic", label: "Epic" },
  { id: "milestone", label: "Milestone" },
]

const GLOBAL_CUSTOM: LabelDef = { id: "shared-qa", label: "Shared QA", color: "teal" }
const PROJECT_OWNED: LabelDef = { id: "beta", label: "Beta", color: "blue", ephemeral: true }

const builtinTaxonomy: GlobalTaxonomy = {
  statuses: [],
  types: [],
  labels: BUILTIN_LABELS,
  hidden_builtins: [],
}

const globalTaxonomy: GlobalTaxonomy = {
  statuses: [],
  types: [],
  labels: [...BUILTIN_LABELS, GLOBAL_CUSTOM],
  hidden_builtins: [],
}

function makeProject(options: {
  inheritance: ProjectSummary["inheritance"]
  following?: boolean
  addedLabels?: LabelDef[]
  labels?: LabelDef[]
}): ProjectSummary {
  const labels = options.labels ?? [...BUILTIN_LABELS, GLOBAL_CUSTOM, ...(options.addedLabels ?? [])]
  return {
    uid: "proj-1",
    name: "Demo",
    prefix: "DEMO",
    path: "C:/Demo",
    next_id: 2,
    is_pinned: false,
    is_archived: false,
    last_branch: null,
    open_count: 1,
    review_count: 0,
    triage_count: 0,
    pending_count: 0,
    active_count: 0,
    agent_ready_count: 0,
    agent_unready_count: 0,
    divergence_count: 0,
    last_activity: null,
    open_last_activity: null,
    triage_last_activity: null,
    pending_last_activity: null,
    active_last_activity: null,
    review_last_activity: null,
    inheritance: options.inheritance,
    subproject_counts: [],
    config: {
      schema_version: 1,
      name: "Demo",
      prefix: "DEMO",
      next_id: 2,
      types: [{ id: "feature", label: "Feature" }],
      statuses: [{ id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 0 }],
      labels,
      templates: [],
      default_template: null,
      overrides: options.following
        ? {
            generated: "",
            global_fingerprint: "abc",
            added_labels: options.addedLabels ?? [],
          }
        : undefined,
    },
  }
}

function makeTask(id: string, labels: string[], statusGroup: TaskRecord["status_group"]): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: "proj-1",
    project_name: "Demo",
    project_prefix: "DEMO",
    status_group: statusGroup,
    sync_state: "synced",
    task: {
      schema_version: 1,
      id,
      aliases: [],
      title: id,
      description: "",
      type: "feature",
      status: statusGroup === "done" ? "done" : "pending",
      priority: 5,
      labels,
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
      closed_at: null,
    },
  }
}

describe("resolveLabelQuickEdit", () => {
  it("supports full edit and delete for project-owned labels on following projects", () => {
    const project = makeProject({ inheritance: "in_sync", following: true, addedLabels: [PROJECT_OWNED] })
    expect(resolveLabelQuickEdit(PROJECT_OWNED, project, globalTaxonomy, builtinTaxonomy)).toEqual({
      scope: "project",
      isGlobalTarget: false,
      canEditColor: true,
      canToggleEphemeral: true,
      canRename: true,
      canDelete: true,
      canHide: false,
    })
  })

  it("exposes global edits plus hide for inherited global custom labels", () => {
    const project = makeProject({ inheritance: "in_sync", following: true, addedLabels: [PROJECT_OWNED] })
    expect(resolveLabelQuickEdit(GLOBAL_CUSTOM, project, globalTaxonomy, builtinTaxonomy)).toEqual({
      scope: "global",
      isGlobalTarget: true,
      canEditColor: true,
      canToggleEphemeral: true,
      canRename: true,
      canDelete: false,
      canHide: true,
    })

    const missingGlobal: GlobalTaxonomy = { ...globalTaxonomy, labels: BUILTIN_LABELS }
    expect(resolveLabelQuickEdit(GLOBAL_CUSTOM, project, missingGlobal, builtinTaxonomy)).toEqual({
      scope: "global",
      isGlobalTarget: true,
      canEditColor: false,
      canToggleEphemeral: false,
      canRename: false,
      canDelete: false,
      canHide: true,
    })
  })

  it("limits non-quick-win built-ins (including epic and milestone) to hide-only on following projects", () => {
    const project = makeProject({ inheritance: "in_sync", following: true })
    for (const id of ["agent-ready", "epic", "milestone", "design", "later"]) {
      const def = BUILTIN_LABELS.find((item) => item.id === id)
      expect(def).toBeDefined()
      expect(resolveLabelQuickEdit(def!, project, globalTaxonomy, builtinTaxonomy)).toEqual({
        scope: "builtin",
        isGlobalTarget: false,
        canEditColor: false,
        canToggleEphemeral: false,
        canRename: false,
        canDelete: false,
        canHide: true,
      })
    }
    expect(resolveLabelQuickEdit(BUILTIN_LABELS[0], project, globalTaxonomy, builtinTaxonomy)).toBeNull()
  })

  it("handles legacy projects and locks built-ins", () => {
    const project = makeProject({ inheritance: "legacy", following: false, labels: [...BUILTIN_LABELS, PROJECT_OWNED] })
    expect(resolveLabelQuickEdit(PROJECT_OWNED, project, globalTaxonomy, builtinTaxonomy)).toEqual({
      scope: "legacy",
      isGlobalTarget: false,
      canEditColor: true,
      canToggleEphemeral: true,
      canRename: true,
      canDelete: true,
      canHide: false,
    })
    expect(resolveLabelQuickEdit(BUILTIN_LABELS[0], project, globalTaxonomy, builtinTaxonomy)).toBeNull()
    expect(
      resolveLabelQuickEdit(
        BUILTIN_LABELS.find((item) => item.id === "epic")!,
        project,
        globalTaxonomy,
        builtinTaxonomy,
      ),
    ).toBeNull()
  })

  it("returns null on needs_review projects", () => {
    const project = makeProject({ inheritance: "needs_review", following: true, addedLabels: [PROJECT_OWNED] })
    expect(resolveLabelQuickEdit(PROJECT_OWNED, project, globalTaxonomy, builtinTaxonomy)).toBeNull()
    expect(resolveLabelQuickEdit(GLOBAL_CUSTOM, project, globalTaxonomy, builtinTaxonomy)).toBeNull()
  })
})

describe("countLabelUsage", () => {
  it("counts matching tasks case-insensitively across open and done statuses", () => {
    const tasks = [
      makeTask("DEMO-001", ["beta"], "pending"),
      makeTask("DEMO-002", ["BETA", "design"], "done"),
      makeTask("DEMO-003", ["design"], "active"),
    ]
    expect(countLabelUsage("beta", tasks)).toBe(2)
    expect(countLabelUsage("missing", tasks)).toBe(0)
  })
})

describe("labelQuickEdit mutation helpers", () => {
  it("updates, deletes, and hides labels for following projects without losing fields", () => {
    const project = makeProject({ inheritance: "in_sync", following: true, addedLabels: [PROJECT_OWNED] })

    const recolored = applyProjectLabelChange(project, "BETA", { color: "pink" })
    expect(recolored.overrides?.added_labels?.[0]).toEqual({
      id: "beta",
      label: "Beta",
      color: "pink",
      ephemeral: true,
    })

    const clearedColor = applyProjectLabelChange(project, "beta", { color: undefined })
    expect(clearedColor.overrides?.added_labels?.[0].color).toBeUndefined()
    expect(clearedColor.overrides?.added_labels?.[0].ephemeral).toBe(true)

    const permanent = applyProjectLabelChange(project, "beta", { ephemeral: false })
    expect(permanent.overrides?.added_labels?.[0].ephemeral).toBe(false)
    expect(permanent.overrides?.added_labels?.[0].color).toBe("blue")

    const deleted = applyProjectLabelDelete(project, "beta")
    expect(deleted.overrides?.added_labels).toEqual([])

    const hidden = applyProjectLabelHide(project, "shared-qa")
    expect(hidden.overrides?.hidden_labels).toEqual(["shared-qa"])
  })

  it("updates and deletes labels on legacy projects and updates global taxonomy", () => {
    const legacy = makeProject({ inheritance: "legacy", following: false, labels: [...BUILTIN_LABELS, PROJECT_OWNED] })
    const renamed = applyProjectLabelChange(legacy, "beta", { label: "Beta Release" })
    expect(renamed.labels.find((l) => l.id === "beta")).toEqual({
      id: "beta",
      label: "Beta Release",
      color: "blue",
      ephemeral: true,
    })

    const deleted = applyProjectLabelDelete(legacy, "beta")
    expect(deleted.labels.some((l) => l.id === "beta")).toBe(false)

    const updatedGlobal = applyGlobalLabelChange(globalTaxonomy, "shared-qa", {
      ephemeral: true,
      color: "indigo",
    })
    expect(updatedGlobal.labels.find((l) => l.id === "shared-qa")).toEqual({
      id: "shared-qa",
      label: "Shared QA",
      color: "indigo",
      ephemeral: true,
    })
  })
})

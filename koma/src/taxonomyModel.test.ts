import { describe, expect, it } from "vitest"
import type { GlobalTaxonomy } from "./bindings/GlobalTaxonomy"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import { followingEdits, followingRows, globalEdits, globalRows, legacyRows } from "./taxonomyModel"

const builtin: GlobalTaxonomy = {
  statuses: [
    { id: "triage", label: "Triage", group: "triage", visible_on_board: true, order: 0 },
    { id: "pending", label: "Pending", group: "pending", visible_on_board: true, order: 1 },
    { id: "done", label: "Done", group: "done", visible_on_board: true, order: 2 },
  ],
  types: [
    { id: "bug", label: "Bug" },
    { id: "task", label: "Task" },
  ],
  labels: [{ id: "quick-win", label: "Quick Win" }],
  hidden_builtins: [],
}

const following: ProjectConfig = {
  schema_version: 1,
  name: "Koma",
  prefix: "KOMA",
  next_id: 1,
  default_template: null,
  statuses: builtin.statuses,
  types: [...builtin.types, { id: "spike", label: "Spike" }],
  labels: builtin.labels,
  templates: [],
  overrides: {
    generated: "",
    global_fingerprint: "x",
    added_types: [{ id: "spike", label: "Spike" }],
    hidden_labels: [],
    after: { "type:spike": "task" },
  },
}

describe("taxonomy rows", () => {
  it("marks inherited and own items in a following project", () => {
    const { rows } = followingRows(following, builtin, builtin)
    const spike = rows.type.find((row) => row.id === "spike")
    const bug = rows.type.find((row) => row.id === "bug")
    expect(spike).toMatchObject({
      tier: "project",
      canRename: true,
      canEditColor: true,
      canDrag: true,
      canHide: false,
    })
    expect(bug).toMatchObject({
      tier: "builtin",
      canRename: false,
      canEditColor: false,
      canDrag: false,
      canHide: true,
    })
  })

  it("keeps Quick Win undeletable and built-in colors locked in a legacy project", () => {
    const rows = legacyRows(following, builtin)
    expect(rows.label[0].canDelete).toBe(false)
    expect(rows.type.find((r) => r.id === "bug")?.canEditColor).toBe(false)
    expect(rows.type.find((r) => r.id === "spike")?.canEditColor).toBe(true)
  })

  it("lets built-ins be hidden but not deleted or recolored globally", () => {
    const hidden = globalEdits.setHidden(builtin, "type", "bug", true)
    const { rows, hidden: hiddenRows } = globalRows(hidden, builtin)
    expect(rows.type.map((row) => row.id)).toEqual(["task"])
    expect(hiddenRows.type.map((row) => row.id)).toEqual(["bug"])
    expect(globalRows(builtin, builtin).rows.type[0]).toMatchObject({
      canDelete: false,
      canHide: true,
      canEditColor: false,
    })
    const colored = globalEdits.update(
      globalEdits.add(builtin, "type", "Spike")!,
      "type",
      "spike",
      { color: "teal" },
    )
    expect(colored.types.find((t) => t.id === "spike")?.color).toBe("teal")
    const cleared = globalEdits.update(colored, "type", "spike", { color: undefined })
    expect(cleared.types.find((t) => t.id === "spike")?.color).toBeUndefined()
  })
})

describe("following edits", () => {
  it("adds after the last item and refuses a taken name", () => {
    const next = followingEdits.add(following, builtin, "label", "Needs Specs")
    expect(next?.overrides?.added_labels?.[0].id).toBe("needs-specs")
    expect(next?.overrides?.after?.["label:needs-specs"]).toBe("quick-win")
    expect(followingEdits.add(following, builtin, "type", "Bug")).toBeNull()
  })

  it("anchors a moved item after its new neighbor", () => {
    const moved = followingEdits.move(following, "type", "spike", "bug")
    expect(moved?.overrides?.after?.["type:spike"]).toBe("")
  })

  it("hides and shows inherited items, and keeps board choices per project", () => {
    const hidden = followingEdits.setHidden(following, "type", "bug", true)
    expect(hidden.overrides?.hidden_types).toEqual(["bug"])
    expect(followingEdits.setHidden(hidden, "type", "bug", false).overrides?.hidden_types).toEqual([])
    expect(followingEdits.setBoard(following, "done", false).overrides?.board).toEqual({ done: false })
  })
})

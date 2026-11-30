import { describe, expect, it } from "vitest"
import type { Template } from "./bindings/Template"
import { mergeTemplates, moveTemplate } from "./templateOrder"

function template(id: string, name = id): Template {
  return {
    id,
    name,
    title_prefix: null,
    default_type: null,
    default_status: null,
    default_priority: null,
    default_labels: [],
    body: "",
  }
}

describe("mergeTemplates", () => {
  it("keeps global order, lets project overrides take their place, and appends the rest", () => {
    const merged = mergeTemplates(
      [template("bug"), template("feature"), template("chore")],
      [template("spike"), template("Feature", "Feature (Project)")],
    )
    expect(merged.map((tmpl) => tmpl.name)).toEqual([
      "bug",
      "Feature (Project)",
      "chore",
      "spike",
    ])
  })
})

describe("moveTemplate", () => {
  it("moves a template to the hovered position", () => {
    const moved = moveTemplate([template("a"), template("b"), template("c")], "c", "a")
    expect(moved?.map((tmpl) => tmpl.id)).toEqual(["c", "a", "b"])
    expect(moveTemplate([template("a")], "a", "a")).toBeNull()
  })
})

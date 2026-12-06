import { describe, expect, it } from "vitest"
import type { StatusDef } from "./bindings/StatusDef"
import { newTaskDefaults } from "./newTaskDefaults"

const status = (id: string, group: StatusDef["group"]): StatusDef => ({
  id,
  label: id,
  group,
  visible_on_board: true,
  order: 0,
})
const lists = {
  statuses: [status("triage", "triage"), status("pending", "pending"), status("review", "review")],
  types: [
    { id: "bug", label: "Bug" },
    { id: "feature", label: "Feature" },
  ],
}

describe("newTaskDefaults", () => {
  it("uses Pending and Feature, then the global choice, then the project's", () => {
    const pick = (project: object | null, global: object | null) => {
      const result = newTaskDefaults(lists, project, global)
      return [result.status?.id, result.type?.id]
    }
    expect(pick(null, null)).toEqual(["pending", "feature"])
    expect(pick(null, { new_task_status: "triage", new_task_type: "bug" })).toEqual(["triage", "bug"])
    expect(pick({ new_task_status: "review" }, { new_task_status: "triage" })).toEqual(["review", "feature"])
    expect(pick({ new_task_status: "gone" }, null)).toEqual(["pending", "feature"])
  })
})

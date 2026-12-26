import { describe, expect, it } from "vitest"
import type { ProjectSummary } from "./bindings/ProjectSummary"
import type { SubprojectDef } from "./bindings/SubprojectDef"
import { getSidebarCollapseTargets, withProjectsCollapsed } from "./sidebarCollapse"

function makeProject(uid: string, subprojects: SubprojectDef[]): ProjectSummary {
  return { uid, config: { subprojects } } as unknown as ProjectSummary
}

describe("getSidebarCollapseTargets", () => {
  it("splits projects with visible subprojects by their current state", () => {
    const projects = [
      makeProject("open", [{ id: "a", name: "A" }]),
      makeProject("closed", [{ id: "b", name: "B" }]),
      makeProject("plain", []),
      makeProject("archived-only", [{ id: "c", name: "C", archived: true }]),
    ]
    expect(getSidebarCollapseTargets(projects, ["closed", "plain"])).toEqual({
      toExpand: ["closed"],
      toCollapse: ["open"],
    })
  })
})

describe("withProjectsCollapsed", () => {
  it("collapses and expands only the given projects", () => {
    expect(withProjectsCollapsed(["hidden"], ["a", "b"], true)).toEqual(["hidden", "a", "b"])
    expect(withProjectsCollapsed(["hidden", "a", "b"], ["a", "b"], false)).toEqual(["hidden"])
  })
})

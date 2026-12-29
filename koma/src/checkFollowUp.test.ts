import { describe, expect, it } from "vitest"
import type { RecordRunItemInput } from "./bindings/RecordRunItemInput"
import type { TaskRecord } from "./bindings/TaskRecord"
import type { Template } from "./bindings/Template"
import {
  buildFollowUpIntro,
  followUpLinks,
  sharedSubproject,
  withDescriptionIntro,
} from "./checkFollowUp"
import { parseStructuredDescription } from "./templateStructure"

const inSubproject = (subproject?: string) => ({ task: { subproject } }) as TaskRecord

describe("check follow-ups", () => {
  it("lists only failed items, with their notes, then the summary", () => {
    const items = [
      { item_id: "a", tier: "main", text: "Opens", status: "passed" },
      { item_id: "b", tier: "main", text: "Saves", header: "Editor", status: "failed", note: "Lost\ntext" },
      { item_id: "c", tier: "sub", text: "Closes", status: "failed" },
    ] as RecordRunItemInput[]
    expect(buildFollowUpIntro("From X.", items, " Seen twice ")).toBe(
      "From X.\n\n- Editor: Saves\n  > Lost\n  > text\n- Closes\n\nSeen twice",
    )
    expect(buildFollowUpIntro("From X.", [], "")).toBe("From X.")
  })

  it("starts the first section of a structured template, or goes above free text", () => {
    const template = { body: "## Goal\n\n## Current\n", enforce_structure: true } as Template
    const description = withDescriptionIntro(template, template.body, "From X.\n\n- Saves")
    expect(parseStructuredDescription(template, description)).toEqual({
      sections: ["From X.\n\n- Saves", ""],
      notes: "",
    })
    expect(withDescriptionIntro(null, "Body\n", "From X.")).toBe("From X.\n\nBody")
    expect(withDescriptionIntro(null, "", "From X.")).toBe("From X.")
  })

  it("makes one task the parent, and relates several without a parent", () => {
    expect(followUpLinks(["K-1"])).toEqual({ parent: "K-1", related: [] })
    expect(followUpLinks(["K-1", "K-2"])).toEqual({ parent: null, related: ["K-1", "K-2"] })
  })

  it("inherits a subproject only when every task is in it", () => {
    expect(sharedSubproject([inSubproject("ui"), inSubproject("ui")])).toBe("ui")
    expect(sharedSubproject([inSubproject("ui"), inSubproject()])).toBeNull()
    expect(sharedSubproject([])).toBeNull()
  })
})

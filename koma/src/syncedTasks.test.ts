import { describe, expect, it } from "vitest"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  blankSyncedTemplate,
  sharesField,
  suggestedTask,
  syncedTemplateFrom,
  withFollowDefaults,
  withPlaceholder,
  withTick,
} from "./syncedTasks"

const record = (title: string, labels: string[] = []) =>
  ({
    project_name: "Koma",
    task: { title, description: "Koma's own, not Komatsu.", type: "chore", priority: 5, labels },
  }) as unknown as TaskRecord

describe("synced templates", () => {
  it("shares every field until a tick is changed", () => {
    const template = withTick(blankSyncedTemplate(), "priority", false)
    expect(template.shared).toEqual({ priority: false })
    expect(sharesField(template, "title")).toBe(true)
    expect(sharesField(template, "priority")).toBe(false)
    expect(withTick(template, "priority", true).shared).toEqual({})
    expect(sharesField(null, "title")).toBe(false)
  })

  it("keeps the ticks as they are when Follow Defaults goes off and on", () => {
    const off = withFollowDefaults(withTick(blankSyncedTemplate(), "labels", false), false)
    expect(off.shared).toEqual({
      title: true,
      description: true,
      type: true,
      priority: true,
      labels: false,
    })
    expect(withFollowDefaults(off, true).shared).toEqual({ labels: false })
  })

  it("starts from a task, with {project} only where its name is a word", () => {
    const template = syncedTemplateFrom(record("Audit Koma Against DESIGN", ["ongoing", "later"]))
    expect(template.title).toBe("Audit {project} Against DESIGN")
    expect(template.name).toBe("Audit Against DESIGN")
    expect(template.description).toBe("{project}'s own, not Komatsu.")
    expect(template.labels).toEqual(["ongoing"])
    expect(withPlaceholder("C++ (x)", "C++")).toBe("{project} (x)")
  })

  it("suggests the task that already has the filled-in title", () => {
    const match = record("Audit Koma")
    expect(suggestedTask([record("Other"), match], "audit {project}", "Koma")).toBe(match)
    expect(suggestedTask([match], "", "Koma")).toBeUndefined()
  })
})

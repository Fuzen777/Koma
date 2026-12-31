import { describe, expect, it } from "vitest"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  detectActiveMentionQuery,
  filterMentionCandidates,
  filterPickerCandidates,
  insertMentionAtRange,
  partitionMentionCandidates,
} from "./mentionAutocomplete"

function makeCandidate(
  id: string,
  title: string,
  projectName: string,
  priority: number,
  aliases: string[] = [],
): TaskRecord {
  return {
    internal_uid: `uid-${id}`,
    project_uid: `proj-${projectName}`,
    project_name: projectName,
    project_prefix: id.split("-")[0],
    status_group: "pending",
    task: {
      schema_version: 1,
      id,
      aliases,
      title,
      description: "",
      type: "task",
      status: "pending",
      priority,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-11-27T10:00:00Z",
      updated_at: "2026-11-27T10:00:00Z",
      closed_at: null,
    },
  }
}

describe("mentionAutocomplete", () => {
  it("detects word-start @ queries and ignores email local parts", () => {
    expect(detectActiveMentionQuery("Check @koto", 11)).toEqual({
      query: "koto",
      startIndex: 6,
      endIndex: 11,
    })
    expect(detectActiveMentionQuery("(@TSUN", 6)).toEqual({
      query: "TSUN",
      startIndex: 1,
      endIndex: 6,
    })
    expect(detectActiveMentionQuery("user@koto", 9)).toBeNull()
  })

  it("matches candidates across projects and historical aliases and inserts cleanly", () => {
    const tasks = [
      makeCandidate("KOTO-001", "Audio DSP pipeline", "Kotodama", 6),
      makeCandidate("TSUN-012", "Queue archive view", "Tsundoku", 9, ["KOTO-099"]),
    ]

    expect(filterMentionCandidates(tasks, "KOTO-09").map((t) => t.task.id)).toEqual([
      "TSUN-012",
    ])
    expect(filterMentionCandidates(tasks, "queue").map((t) => t.task.id)).toEqual([
      "TSUN-012",
    ])

    const inserted = insertMentionAtRange("Linked to @tsu here", 10, 14, "TSUN-012")
    expect(inserted.text).toBe("Linked to @TSUN-012 here")
    expect(inserted.nextCaret).toBe(19)
  })

  it("prioritizes current project matches above other projects and preserves caps", () => {
    const tasks = [
      makeCandidate("KOTO-001", "Audio fix", "Kotodama", 3),
      makeCandidate("KOTO-002", "Audio DSP", "Kotodama", 5),
      makeCandidate("TSUN-001", "Audio queue", "Tsundoku", 10),
      makeCandidate("TSUN-002", "Audio tab", "Tsundoku", 9),
    ]

    const result = partitionMentionCandidates(tasks, "audio", "proj-Kotodama")
    expect(result.currentProject.map((t) => t.task.id)).toEqual(["KOTO-002", "KOTO-001"])
    expect(result.otherProjects.map((t) => t.task.id)).toEqual(["TSUN-001", "TSUN-002"])
    expect(result.all.map((t) => t.task.id)).toEqual([
      "KOTO-002",
      "KOTO-001",
      "TSUN-001",
      "TSUN-002",
    ])

    const manyTasks = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeCandidate(`KOTO-${String(i + 1).padStart(3, "0")}`, "Task", "Kotodama", 5),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        makeCandidate(`TSUN-${String(i + 1).padStart(3, "0")}`, "Task", "Tsundoku", 8),
      ),
    ]
    const capped = partitionMentionCandidates(manyTasks, "", "proj-Kotodama")
    expect(capped.currentProject).toHaveLength(7)
    expect(capped.otherProjects).toHaveLength(5)
    expect(capped.all).toHaveLength(12)
  })

  it("omits empty groups and keeps flat ordering without a current project", () => {
    const tasks = [
      makeCandidate("KOTO-001", "Unique alpha", "Kotodama", 5),
      makeCandidate("TSUN-001", "Unique beta", "Tsundoku", 9),
    ]

    const crossOnly = partitionMentionCandidates(tasks, "TSUN", "proj-Kotodama")
    expect(crossOnly.currentProject).toEqual([])
    expect(crossOnly.otherProjects.map((t) => t.task.id)).toEqual(["TSUN-001"])
    expect(crossOnly.all.map((t) => t.task.id)).toEqual(["TSUN-001"])

    const currentOnly = partitionMentionCandidates(tasks, "alpha", "proj-Kotodama")
    expect(currentOnly.currentProject.map((t) => t.task.id)).toEqual(["KOTO-001"])
    expect(currentOnly.otherProjects).toEqual([])
    expect(currentOnly.all.map((t) => t.task.id)).toEqual(["KOTO-001"])

    const flat = partitionMentionCandidates(tasks, "", null)
    expect(flat.currentProject).toEqual([])
    expect(flat.otherProjects.map((t) => t.task.id)).toEqual(["TSUN-001", "KOTO-001"])
    expect(flat.all.map((t) => t.task.id)).toEqual(["TSUN-001", "KOTO-001"])
  })
})

describe("filterPickerCandidates", () => {
  const at = (record: TaskRecord, updated_at: string): TaskRecord => ({
    ...record,
    task: { ...record.task, updated_at },
  })
  const tasks = [
    at(makeCandidate("KOMA-1", "Old Urgent", "Koma", 10), "2026-11-28T10:00:00Z"),
    at(makeCandidate("KOMA-2", "Recent", "Koma", 1), "2026-12-20T10:00:00Z"),
    at(makeCandidate("TSUN-1", "Newest Elsewhere", "Tsundoku", 5), "2026-12-25T10:00:00Z"),
  ]
  const koma = { projectUid: "proj-Koma", subproject: null }
  const ids = (records: TaskRecord[]) => records.map((record) => record.task.id)

  it("lists recent tasks first with nothing typed, this project's before the others", () => {
    expect(ids(filterPickerCandidates(tasks, " ", 50, koma))).toEqual([
      "KOMA-2",
      "KOMA-1",
      "TSUN-1",
    ])
    expect(ids(filterPickerCandidates(tasks, "", 2))).toEqual(["TSUN-1", "KOMA-2"])
  })

  it("keeps the mention ranking once something is typed", () => {
    expect(filterPickerCandidates(tasks, "koma", 50, koma)).toEqual(
      filterMentionCandidates(tasks, "koma", 50),
    )
  })

  const inSubproject = (record: TaskRecord, subproject: string): TaskRecord => ({
    ...record,
    task: { ...record.task, subproject },
  })
  const sidebar = { projectUid: "proj-Koma", subproject: "sidebar" }

  it("puts the same subproject before the rest of the project, newest first in each", () => {
    const mixed = [
      ...tasks,
      inSubproject(at(makeCandidate("KOMA-3", "Older Sidebar", "Koma", 1), "2026-12-01T10:00:00Z"), "sidebar"),
      inSubproject(at(makeCandidate("KOMA-4", "Newer Sidebar", "Koma", 1), "2026-12-02T10:00:00Z"), "sidebar"),
      // Another project may use the same subproject ID.
      inSubproject(at(makeCandidate("TSUN-2", "Their Sidebar", "Tsundoku", 1), "2026-12-26T10:00:00Z"), "sidebar"),
    ]
    expect(ids(filterPickerCandidates(mixed, "", 50, sidebar))).toEqual([
      "KOMA-4",
      "KOMA-3",
      "KOMA-2",
      "KOMA-1",
      "TSUN-2",
      "TSUN-1",
    ])
  })

  it("only breaks ties by subproject while typing, before priority", () => {
    const mixed = [
      makeCandidate("KOMA-10", "Queue Colors", "Koma", 9),
      inSubproject(makeCandidate("KOMA-11", "Queue Icons", "Koma", 2), "sidebar"),
      makeCandidate("QUEUE-1", "Best Match", "Queue", 1),
    ]
    expect(ids(filterPickerCandidates(mixed, "queue", 50, sidebar))).toEqual([
      "QUEUE-1",
      "KOMA-11",
      "KOMA-10",
    ])
    expect(ids(filterPickerCandidates(mixed, "queue", 50, koma))).toEqual([
      "QUEUE-1",
      "KOMA-10",
      "KOMA-11",
    ])
  })
})

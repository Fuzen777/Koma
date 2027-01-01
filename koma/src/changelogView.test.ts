import { describe, expect, it } from "vitest"
import type { ProjectConfig } from "./bindings/ProjectConfig"
import type { TaskRecord } from "./bindings/TaskRecord"
import {
  buildPreviewReleases,
  buildRollupPrompt,
  bumpSemver,
  groupChangelogTasks,
  isIncludedInChangelog,
  pickLatestSemver,
  suggestTargetVersion,
} from "./changelogView"

const CONFIG: ProjectConfig = {
  schema_version: 1,
  name: "Koma",
  prefix: "KOMA",
  next_id: 10,
  default_template: null,
  types: [
    { id: "feature", label: "Feature" },
    { id: "improvement", label: "Improvement" },
    { id: "bug", label: "Bug" },
    { id: "task", label: "Task" },
  ],
  statuses: [
    { id: "review", label: "Review", group: "review", visible_on_board: true, order: 0 },
    { id: "done", label: "Done", group: "done", visible_on_board: true, order: 1 },
  ],
  labels: [],
  templates: [],
  subprojects: [{ id: "desktop", name: "Desktop" }],
}

function makeTask(overrides: Partial<TaskRecord["task"]> & { status_group?: TaskRecord["status_group"] }): TaskRecord {
  const { status_group = "done", ...task } = overrides
  return {
    internal_uid: `uid-${task.id ?? "1"}`,
    project_uid: "proj-1",
    project_name: "Koma",
    project_prefix: "KOMA",
    status_group,
    task: {
      schema_version: 1,
      id: "KOMA-001",
      aliases: [],
      title: "Default title",
      description: "",
      type: "feature",
      status: status_group,
      priority: 5,
      labels: [],
      order: 1000,
      parent: null,
      blocked_by: [],
      comments: [],
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-10T10:00:00Z",
      closed_at: status_group === "done" ? "2026-12-10T10:00:00Z" : null,
      ...task,
    },
  }
}

describe("changelogView helpers", () => {
  it("treats omitted include_in_changelog as true", () => {
    expect(isIncludedInChangelog(makeTask({ id: "KOMA-001" }))).toBe(true)
    expect(
      isIncludedInChangelog(makeTask({ id: "KOMA-002", include_in_changelog: false })),
    ).toBe(false)
  })

  it("groups release notes by version and canonical category, routing breaking-change labels", () => {
    const tasks = [
      makeTask({
        id: "KOMA-001",
        type: "feature",
        done_version: "0.2.0",
        changelog_entry: "**Tabs** - Added tabs.",
      }),
      makeTask({
        id: "KOMA-002",
        type: "improvement",
        labels: ["breaking-change"],
        done_version: "0.2.0",
        changelog_entry: "**Settings Key** - Renamed key.",
      }),
      makeTask({
        id: "KOMA-003",
        type: "bug",
        done_version: "0.1.9",
        changelog_entry: "**Crash** - Fixed resume crash.",
      }),
      makeTask({
        id: "KOMA-004",
        type: "task",
        status_group: "review",
        changelog_entry: "Upcoming review line.",
      }),
      makeTask({
        id: "KOMA-005",
        type: "chore",
        done_version: "0.2.0",
      }),
    ]

    const releaseGroups = groupChangelogTasks({
      tasks,
      config: CONFIG,
      currentVersion: "0.2.0",
      lastPublishAt: null,
      mode: "release-notes",
      rangeMode: "all",
      sinceVersion: "",
      sinceDate: "",
      search: "",
      subprojectFilter: null,
      includeReview: true,
      showMissingEntry: false,
    })

    expect(releaseGroups.map((g) => g.version)).toEqual(["0.2.0", "0.1.9"])
    expect(releaseGroups[0].categories.map((c) => c.heading)).toEqual([
      "Features",
      "Breaking",
      "Task",
    ])

    const withMissing = groupChangelogTasks({
      tasks,
      config: CONFIG,
      currentVersion: "0.2.0",
      lastPublishAt: null,
      mode: "release-notes",
      rangeMode: "all",
      sinceVersion: "",
      sinceDate: "",
      search: "",
      subprojectFilter: null,
      includeReview: false,
      showMissingEntry: true,
    })
    expect(withMissing[0].count).toBe(3)

    const ledgerGroups = groupChangelogTasks({
      tasks,
      config: CONFIG,
      currentVersion: "0.2.0",
      lastPublishAt: null,
      mode: "dev-ledger",
      rangeMode: "all",
      sinceVersion: "",
      sinceDate: "",
      search: "",
      subprojectFilter: null,
      includeReview: false,
      showMissingEntry: false,
    })
    expect(ledgerGroups.reduce((sum, g) => sum + g.count, 0)).toBe(4)
  })

  it("builds a /user-docs rollup prompt and parses section previews for @fuzen/ui", () => {
    const prompt = buildRollupPrompt({
      projectName: "Koma",
      projectPrefix: "KOMA",
      targetVersion: "0.2.0",
      kind: "minor",
      unreleasedTasks: [
        {
          id: "KOMA-001",
          task_type: "feature",
          entry: "Added Changelog tab.",
          title: "Changelog Tab",
          status_group: "done",
          include_in_changelog: true,
          done_version: "0.2.0",
          closed_at: "2026-12-20T00:00:00Z",
        },
      ],
      clusters: [
        { id: "c1", label: "2 Linked Tasks", reason: "Parent Follow-Up", task_ids: ["KOMA-001", "KOMA-002"] },
      ],
      collapsiblePatchSections: ["0.1.1", "0.1.2"],
    })
    expect(prompt).toContain("koma_release_workspace")
    expect(prompt).toContain("koma_save_release_draft")
    expect(prompt).toContain("**Label** - Definition")
    expect(prompt).toContain("0.1.1, 0.1.2")

    const releases = buildPreviewReleases(
      "0.2.0",
      "### Features\n\n- **Changelog Tab** - Curate release notes in one place.\n",
      "2026-12-20",
    )
    expect(releases).toHaveLength(1)
    expect(releases[0].version).toBe("0.2.0")
    expect(releases[0].groups[0].kind).toBe("feature")
    expect(releases[0].groups[0].items[0]).toEqual({
      label: "Changelog Tab",
      body: "Curate release notes in one place.",
    })
  })

  it("bumps SemVer versions and avoids double-bumping ahead-of-release versions", () => {
    expect(bumpSemver("1.2.3", "patch")).toBe("1.2.4")
    expect(bumpSemver("1.2.3", "minor")).toBe("1.3.0")
    expect(bumpSemver("1.2.3", "major")).toBe("2.0.0")
    expect(bumpSemver("v1.2", "patch")).toBe("1.2.1")
    expect(bumpSemver("nightly", "minor")).toBeNull()
    for (const published of ["0.4.1", "0.5.0-beta.3"]) {
      expect(suggestTargetVersion("0.5.0-beta.3", published, "minor")).toBe("0.5.0")
      expect(suggestTargetVersion("0.5.0-beta.3", published, "major")).toBe("1.0.0")
    }
    expect(bumpSemver("0.4.2-beta.1", "minor")).toBe("0.5.0")
    expect(pickLatestSemver(["0.5.0-beta.10", "0.5.0-beta.9", "0.4.9"])).toBe("0.5.0-beta.10")
    expect(pickLatestSemver(["0.5.0-beta.10", "0.5.0"])).toBe("0.5.0")

    expect(pickLatestSemver([null, "0.1.9", "v0.1.12", "invalid"])).toBe("0.1.12")

    expect(suggestTargetVersion("1.2.3", null, "patch")).toBe("1.2.4")
    expect(suggestTargetVersion("1.2.3", "1.2.3", "minor")).toBe("1.3.0")
    expect(suggestTargetVersion("1.3.0", "1.2.3", "minor")).toBe("1.3.0")
    expect(suggestTargetVersion("1.3.0", "1.2.3", "patch")).toBe("1.2.4")
    expect(suggestTargetVersion("1.3.0", "1.2.3", "major")).toBe("2.0.0")
    expect(suggestTargetVersion("0.1.132", "0.1.120", "patch")).toBe("0.1.132")
    expect(suggestTargetVersion("0.1.132", "0.1.120", "minor")).toBe("0.2.0")
    expect(suggestTargetVersion(null, "1.0.0", "patch")).toBeNull()
    expect(suggestTargetVersion("dev-build", "1.0.0", "major")).toBe("dev-build")
  })
})

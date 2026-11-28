import { describe, expect, it } from "vitest"
import type { DivergenceInfo } from "./bindings/DivergenceInfo"
import { formatSyncStateLabel, summarizeBulkSyncImpact } from "./syncUtils"

function makeDivergence(taskId: string, state: DivergenceInfo["sync_state"]): DivergenceInfo {
  return {
    project_uid: "proj-a",
    task_id: taskId,
    sync_state: state,
    db_hash: "db-hash",
    disk_hash: "disk-hash",
    last_synced_hash: "base-hash",
    last_synced_branch: "main",
    current_branch: "main",
  }
}

describe("syncUtils", () => {
  it("computes exact push and pull impact counts matching koma-core sync semantics", () => {
    const divergences: DivergenceInfo[] = [
      makeDivergence("KOTO-001", "diverged_app_newer"),
      makeDivergence("KOTO-002", "diverged_repo_newer"),
      makeDivergence("KOTO-003", "diverged_conflict"),
      makeDivergence("KOTO-004", "diverged_deleted_in_app"),
      makeDivergence("KOTO-005", "missing_on_disk"),
      makeDivergence("KOTO-006", "untracked_on_disk"),
    ]

    expect(summarizeBulkSyncImpact(divergences, "push_app_to_repo")).toEqual({
      writeOrImportCount: 4,
      deleteOrRemoveCount: 1,
      untouchedCount: 1,
      totalAffected: 5,
    })

    expect(summarizeBulkSyncImpact(divergences, "pull_repo_to_app")).toEqual({
      writeOrImportCount: 5,
      deleteOrRemoveCount: 0,
      untouchedCount: 1,
      totalAffected: 5,
    })

    expect(formatSyncStateLabel("diverged_conflict")).toBe("Both Changed")
    expect(formatSyncStateLabel("missing_on_disk")).toBe("Missing on Disk")
  })
})

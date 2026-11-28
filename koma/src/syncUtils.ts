import type { DivergenceInfo } from "./bindings/DivergenceInfo"
import type { ProjectSyncDirection } from "./bindings/ProjectSyncDirection"
import type { SyncState } from "./bindings/SyncState"
import { strings } from "./strings"

export interface BulkSyncImpact {
  writeOrImportCount: number
  deleteOrRemoveCount: number
  untouchedCount: number
  totalAffected: number
}

/**
 * Mirrors `koma-core/src/sync.rs` `resolve_project_sync` rules to compute exact confirmation counts.
 */
export function summarizeBulkSyncImpact(
  divergences: ReadonlyArray<DivergenceInfo>,
  direction: ProjectSyncDirection,
): BulkSyncImpact {
  let writeOrImportCount = 0
  let deleteOrRemoveCount = 0
  let untouchedCount = 0

  for (const div of divergences) {
    if (direction === "push_app_to_repo") {
      switch (div.sync_state) {
        case "diverged_app_newer":
        case "diverged_conflict":
        case "missing_on_disk":
        case "diverged_repo_newer":
          writeOrImportCount += 1
          break
        case "diverged_deleted_in_app":
          deleteOrRemoveCount += 1
          break
        case "untracked_on_disk":
          untouchedCount += 1
          break
        case "synced":
          break
      }
    } else {
      switch (div.sync_state) {
        case "untracked_on_disk":
        case "diverged_repo_newer":
        case "diverged_conflict":
        case "diverged_deleted_in_app":
        case "diverged_app_newer":
          writeOrImportCount += 1
          break
        case "missing_on_disk":
          // Core keeps MissingOnDisk rows intact on Pull so branch switches never lose tasks silently.
          untouchedCount += 1
          break
        case "synced":
          break
      }
    }
  }

  return {
    writeOrImportCount,
    deleteOrRemoveCount,
    untouchedCount,
    totalAffected: writeOrImportCount + deleteOrRemoveCount,
  }
}

export function formatSyncStateLabel(state: SyncState): string {
  switch (state) {
    case "synced":
      return strings.divergence.stateSynced
    case "untracked_on_disk":
      return strings.divergence.stateUntracked
    case "missing_on_disk":
      return strings.divergence.stateMissing
    case "diverged_app_newer":
      return strings.divergence.stateAppNewer
    case "diverged_repo_newer":
      return strings.divergence.stateRepoNewer
    case "diverged_conflict":
      return strings.divergence.stateConflict
    case "diverged_deleted_in_app":
      return strings.divergence.stateDeletedInApp
  }
}

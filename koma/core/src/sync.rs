//! Three-way divergence sync engine comparing SQLite mirror, `.tasks/` JSON files, baselines, and tombstones.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use uuid::Uuid;

use crate::db::{StoredProject, StoredTask, UpsertTaskParams};
use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::{
    TASKS_DIR_NAME, canonical_task_json, list_task_files, read_project_config, read_task_file,
    task_file_path, write_task_file,
};
use crate::git::read_current_branch;
use crate::id::normalize_lookup_key;
use crate::model::{
    DivergenceInfo, ProjectSyncDirection, ProjectSyncStatus, StatusGroup, SyncResolutionSummary,
    SyncState, Task, TaskSyncResolution,
};

struct DiskTaskEntry {
    task: Task,
    hash: String,
}

impl Engine {
    /// Inspects disk `.tasks/*.json` vs SQLite mirror + baseline + tombstones without losing SQLite rows on branch changes.
    pub fn scan_project_sync(&self, project_uid: &str) -> KomaResult<ProjectSyncStatus> {
        let project = self.require_project(project_uid)?;
        let project_root = Path::new(&project.path);
        let tasks_dir = project_root.join(TASKS_DIR_NAME);
        let current_branch = read_current_branch(project_root);

        self.db
            .update_project_branch(&project.uid, current_branch.as_deref())?;

        let mut parse_warnings = Vec::new();
        let mut disk_entries: HashMap<String, DiskTaskEntry> = HashMap::new();
        if tasks_dir.is_dir() {
            for file in list_task_files(&tasks_dir)? {
                match read_task_file(&file) {
                    Ok((task, hash)) => {
                        if let Ok(key) = normalize_lookup_key(&task.id) {
                            disk_entries.insert(key, DiskTaskEntry { task, hash });
                        }
                    }
                    Err(err) => {
                        parse_warnings.push(format!("{}: {err}", file.display()));
                    }
                }
            }
        }

        let db_rows = self.db.list_project_tasks(&project.uid)?;
        let tombstones = self.db.list_tombstones(&project.uid)?;
        let tombstone_keys: HashSet<String> =
            tombstones.iter().map(|t| t.lookup_key.clone()).collect();

        let mut divergences = Vec::new();
        let mut seen_disk_keys = HashSet::new();

        for row in db_rows {
            let key = normalize_lookup_key(&row.task.id)?;
            if let Some(disk) = disk_entries.get(&key) {
                seen_disk_keys.insert(key);
                let new_state = classify_present_pair(
                    &row.db_hash,
                    &disk.hash,
                    row.last_synced_hash.as_deref(),
                );
                let updated_baseline = if new_state == SyncState::Synced {
                    Some(disk.hash.as_str())
                } else {
                    row.last_synced_hash.as_deref()
                };
                let updated_branch = if new_state == SyncState::Synced {
                    current_branch.as_deref()
                } else {
                    row.last_synced_branch.as_deref()
                };

                if row.sync_state != new_state
                    || row.disk_hash.as_deref() != Some(disk.hash.as_str())
                {
                    self.db.update_task_sync_state(
                        &row.internal_uid,
                        Some(&disk.hash),
                        updated_baseline,
                        updated_branch,
                        new_state,
                    )?;
                }

                if new_state != SyncState::Synced {
                    divergences.push(DivergenceInfo {
                        project_uid: project.uid.clone(),
                        task_id: row.task.id.clone(),
                        sync_state: new_state,
                        db_hash: Some(row.db_hash.clone()),
                        disk_hash: Some(disk.hash.clone()),
                        last_synced_hash: row.last_synced_hash.clone(),
                        last_synced_branch: row.last_synced_branch.clone(),
                        current_branch: current_branch.clone(),
                    });
                }
            } else {
                // Missing on disk (e.g. checked out an older branch): flag without deleting SQLite row.
                if row.sync_state != SyncState::MissingOnDisk || row.disk_hash.is_some() {
                    self.db.update_task_sync_state(
                        &row.internal_uid,
                        None,
                        row.last_synced_hash.as_deref(),
                        row.last_synced_branch.as_deref(),
                        SyncState::MissingOnDisk,
                    )?;
                }
                divergences.push(DivergenceInfo {
                    project_uid: project.uid.clone(),
                    task_id: row.task.id.clone(),
                    sync_state: SyncState::MissingOnDisk,
                    db_hash: Some(row.db_hash.clone()),
                    disk_hash: None,
                    last_synced_hash: row.last_synced_hash.clone(),
                    last_synced_branch: row.last_synced_branch.clone(),
                    current_branch: current_branch.clone(),
                });
            }
        }

        // Disk-only files: either untracked externally or deleted in app earlier (tombstoned).
        let mut extra_keys: Vec<String> = disk_entries
            .keys()
            .filter(|k| !seen_disk_keys.contains(*k))
            .cloned()
            .collect();
        extra_keys.sort();

        for key in extra_keys {
            let disk = &disk_entries[&key];
            let sync_state = if tombstone_keys.contains(&key) {
                SyncState::DivergedDeletedInApp
            } else {
                SyncState::UntrackedOnDisk
            };
            divergences.push(DivergenceInfo {
                project_uid: project.uid.clone(),
                task_id: disk.task.id.clone(),
                sync_state,
                db_hash: None,
                disk_hash: Some(disk.hash.clone()),
                last_synced_hash: None,
                last_synced_branch: project.last_branch.clone(),
                current_branch: current_branch.clone(),
            });
        }

        divergences.sort_by(|a, b| a.task_id.cmp(&b.task_id));
        Ok(ProjectSyncStatus {
            project_uid: project.uid,
            project_name: project.name,
            current_branch,
            last_synced_branch: project.last_branch,
            divergences,
            parse_warnings,
        })
    }

    /// Scans divergence status across every registered project.
    pub fn sync_status_all(&self) -> KomaResult<Vec<ProjectSyncStatus>> {
        let projects = self.db.list_projects()?;
        let mut out = Vec::with_capacity(projects.len());
        for project in projects {
            out.push(self.scan_project_sync(&project.uid)?);
        }
        Ok(out)
    }

    /// Resolves divergence for a single task choosing either the SQLite app copy (`KeepApp`) or repo file (`KeepRepo`).
    pub fn resolve_task_sync(
        &self,
        project_uid: &str,
        task_id: &str,
        resolution: TaskSyncResolution,
    ) -> KomaResult<ProjectSyncStatus> {
        {
            let _guard = self.lock_io()?;
            let project = self.require_project(project_uid)?;
            let tasks_dir = Path::new(&project.path).join(TASKS_DIR_NAME);
            let current_branch = read_current_branch(Path::new(&project.path));
            let lookup_key = normalize_lookup_key(task_id)?;

            let db_row = self
                .db
                .find_task_by_id_or_alias(task_id, Some(&project.uid))?;
            let disk_match = find_disk_task_by_key(&tasks_dir, &lookup_key)?;
            let tombstone_exists = self
                .db
                .list_tombstones(&project.uid)?
                .into_iter()
                .any(|t| t.lookup_key == lookup_key);

            match resolution {
                TaskSyncResolution::KeepApp => {
                    if let Some(row) = db_row {
                        self.push_row_to_disk(
                            &project,
                            &tasks_dir,
                            &row,
                            current_branch.as_deref(),
                        )?;
                    } else if tombstone_exists {
                        if let Some((disk_path, _)) = disk_match {
                            self.self_writes.record_write(&disk_path);
                            if disk_path.exists() {
                                fs::remove_file(&disk_path)?;
                            }
                        }
                    } else {
                        return Err(KomaError::NotFound(format!(
                            "Task '{task_id}' has no app copy to push"
                        )));
                    }
                }
                TaskSyncResolution::KeepRepo => {
                    if let Some((disk_path, (disk_task, disk_hash))) = disk_match {
                        self.db.delete_tombstone(&project.uid, &lookup_key)?;
                        self.pull_disk_into_db(
                            &project,
                            &disk_path,
                            &disk_task,
                            &disk_hash,
                            db_row.as_ref(),
                            current_branch.as_deref(),
                        )?;
                    } else if let Some(row) = db_row {
                        // Missing on disk + KeepRepo accepts the branch's absence cleanly.
                        self.db.delete_task(&row.internal_uid, None)?;
                    } else {
                        return Err(KomaError::NotFound(format!(
                            "Task '{task_id}' not found on disk or in SQLite"
                        )));
                    }
                }
            }
        }

        self.scan_project_sync(project_uid)
    }

    /// Resolves all project divergences in one direction (`PushAppToRepo` or `PullRepoToApp`).
    pub fn resolve_project_sync(
        &self,
        project_uid: &str,
        direction: ProjectSyncDirection,
    ) -> KomaResult<SyncResolutionSummary> {
        let initial_status = self.scan_project_sync(project_uid)?;
        let mut pushed_count = 0_u32;
        let mut pulled_count = 0_u32;
        let mut deleted_files_count = 0_u32;
        let mut removed_db_count = 0_u32;

        {
            let _guard = self.lock_io()?;
            let mut project = self.require_project(project_uid)?;
            let tasks_dir = Path::new(&project.path).join(TASKS_DIR_NAME);
            let current_branch = read_current_branch(Path::new(&project.path));

            if direction == ProjectSyncDirection::PullRepoToApp
                && let Ok(disk_cfg) = read_project_config(&tasks_dir)
            {
                project.name = disk_cfg.name.clone();
                project.prefix = disk_cfg.prefix.clone();
                project.next_id = disk_cfg.next_id.max(project.next_id);
                project.config = disk_cfg;
                project.last_branch = current_branch.clone();
                project.updated_at = now_rfc3339();
                self.db.upsert_project(&project)?;
            }

            for div in &initial_status.divergences {
                let lookup_key = normalize_lookup_key(&div.task_id)?;
                let db_row = self
                    .db
                    .find_task_by_id_or_alias(&div.task_id, Some(&project.uid))?;

                match direction {
                    ProjectSyncDirection::PushAppToRepo => match div.sync_state {
                        SyncState::DivergedAppNewer
                        | SyncState::DivergedConflict
                        | SyncState::MissingOnDisk
                        | SyncState::DivergedRepoNewer => {
                            if let Some(row) = db_row {
                                self.push_row_to_disk(
                                    &project,
                                    &tasks_dir,
                                    &row,
                                    current_branch.as_deref(),
                                )?;
                                pushed_count += 1;
                            }
                        }
                        SyncState::DivergedDeletedInApp => {
                            if let Some((disk_path, _)) =
                                find_disk_task_by_key(&tasks_dir, &lookup_key)?
                            {
                                self.self_writes.record_write(&disk_path);
                                if disk_path.exists() {
                                    fs::remove_file(&disk_path)?;
                                    deleted_files_count += 1;
                                }
                            }
                        }
                        SyncState::UntrackedOnDisk | SyncState::Synced => {}
                    },
                    ProjectSyncDirection::PullRepoToApp => match div.sync_state {
                        SyncState::UntrackedOnDisk
                        | SyncState::DivergedRepoNewer
                        | SyncState::DivergedConflict
                        | SyncState::DivergedDeletedInApp
                        | SyncState::DivergedAppNewer => {
                            if let Some((disk_path, (disk_task, disk_hash))) =
                                find_disk_task_by_key(&tasks_dir, &lookup_key)?
                            {
                                self.db.delete_tombstone(&project.uid, &lookup_key)?;
                                self.pull_disk_into_db(
                                    &project,
                                    &disk_path,
                                    &disk_task,
                                    &disk_hash,
                                    db_row.as_ref(),
                                    current_branch.as_deref(),
                                )?;
                                pulled_count += 1;
                            } else {
                                let _ = &mut removed_db_count;
                            }
                        }
                        // MissingOnDisk DB rows stay intact on Pull so branch switches never lose tasks silently.
                        SyncState::MissingOnDisk | SyncState::Synced => {}
                    },
                }
            }
        }

        let final_status = self.scan_project_sync(project_uid)?;
        Ok(SyncResolutionSummary {
            project_uid: project_uid.to_string(),
            pushed_count,
            pulled_count,
            deleted_files_count,
            removed_db_count,
            remaining_divergences: final_status.divergences.len() as u32,
        })
    }

    fn push_row_to_disk(
        &self,
        project: &StoredProject,
        tasks_dir: &Path,
        row: &StoredTask,
        current_branch: Option<&str>,
    ) -> KomaResult<()> {
        let target_path = task_file_path(tasks_dir, &row.task.id);
        self.self_writes.record_write(&target_path);
        let (written_path, hash) = write_task_file(tasks_dir, &row.task)?;
        let json = canonical_task_json(&row.task)?;
        let written_str = written_path.to_string_lossy().to_string();
        let group = project
            .config
            .status_group_of(&row.task.status)
            .unwrap_or(row.status_group);

        self.db.upsert_task(&UpsertTaskParams {
            internal_uid: &row.internal_uid,
            project_uid: &project.uid,
            status_group: group,
            task: &row.task,
            payload_json: &json,
            db_hash: &hash,
            last_synced_hash: Some(&hash),
            last_synced_branch: current_branch,
            disk_hash: Some(&hash),
            disk_path: Some(&written_str),
            sync_state: SyncState::Synced,
        })
    }

    fn pull_disk_into_db(
        &self,
        project: &StoredProject,
        disk_path: &Path,
        disk_task: &Task,
        disk_hash: &str,
        existing_row: Option<&StoredTask>,
        current_branch: Option<&str>,
    ) -> KomaResult<()> {
        let internal_uid = existing_row
            .map(|r| r.internal_uid.clone())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let json = canonical_task_json(disk_task)?;
        let disk_path_str = disk_path.to_string_lossy().to_string();
        let group = project
            .config
            .status_group_of(&disk_task.status)
            .unwrap_or(StatusGroup::Pending);

        self.db.upsert_task(&UpsertTaskParams {
            internal_uid: &internal_uid,
            project_uid: &project.uid,
            status_group: group,
            task: disk_task,
            payload_json: &json,
            db_hash: disk_hash,
            last_synced_hash: Some(disk_hash),
            last_synced_branch: current_branch,
            disk_hash: Some(disk_hash),
            disk_path: Some(&disk_path_str),
            sync_state: SyncState::Synced,
        })
    }
}

fn classify_present_pair(db_hash: &str, disk_hash: &str, baseline: Option<&str>) -> SyncState {
    if db_hash == disk_hash {
        return SyncState::Synced;
    }
    match baseline {
        Some(base) if base == disk_hash => SyncState::DivergedAppNewer,
        Some(base) if base == db_hash => SyncState::DivergedRepoNewer,
        _ => SyncState::DivergedConflict,
    }
}

fn find_disk_task_by_key(
    tasks_dir: &Path,
    lookup_key: &str,
) -> KomaResult<Option<(std::path::PathBuf, (Task, String))>> {
    if !tasks_dir.is_dir() {
        return Ok(None);
    }
    for path in list_task_files(tasks_dir)? {
        if let Ok((task, hash)) = read_task_file(&path)
            && normalize_lookup_key(&task.id).ok().as_deref() == Some(lookup_key)
        {
            return Ok(Some((path, (task, hash))));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CreateTaskInput, UpdateTaskInput};

    fn setup_git_project(
        temp: &TempDir,
    ) -> (Engine, crate::model::ProjectSummary, std::path::PathBuf) {
        let repo = temp.path().join("Kotodama");
        let git_dir = repo.join(".git");
        fs::create_dir_all(&git_dir).unwrap();
        fs::write(git_dir.join("HEAD"), "ref: refs/heads/main\n").unwrap();

        let engine = Engine::open(&temp.path().join("koma.db")).unwrap();
        let proj = engine.init_project(&repo, "Kotodama", "KOTO").unwrap();
        (engine, proj, repo)
    }

    #[test]
    fn covers_all_divergence_states_and_resolutions() {
        let temp = TempDir::new().unwrap();
        let (engine, proj, repo) = setup_git_project(&temp);
        let tasks_dir = repo.join(TASKS_DIR_NAME);

        // 1. Clean baseline
        let t1 = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Clean task".to_string(),
                ..Default::default()
            })
            .unwrap();
        let status = engine.scan_project_sync(&proj.uid).unwrap();
        assert!(status.divergences.is_empty());

        // 2. External file edit -> DivergedRepoNewer, resolved via KeepRepo
        let t1_path = task_file_path(&tasks_dir, &t1.task.id);
        let mut ext_t1 = t1.task.clone();
        ext_t1.title = "Edited externally on disk".to_string();
        fs::write(&t1_path, canonical_task_json(&ext_t1).unwrap()).unwrap();

        let repo_newer = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(
            repo_newer.divergences[0].sync_state,
            SyncState::DivergedRepoNewer
        );

        let after_keep_repo = engine
            .resolve_task_sync(&proj.uid, &t1.task.id, TaskSyncResolution::KeepRepo)
            .unwrap();
        assert!(after_keep_repo.divergences.is_empty());
        assert_eq!(
            engine
                .get_task(&t1.task.id, Some(&proj.uid))
                .unwrap()
                .task
                .title,
            "Edited externally on disk"
        );

        // 3. Simulated branch switch removes file -> MissingOnDisk without wiping DB row
        fs::write(
            repo.join(".git").join("HEAD"),
            "ref: refs/heads/older-branch\n",
        )
        .unwrap();
        fs::remove_file(&t1_path).unwrap();
        let missing = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(missing.current_branch.as_deref(), Some("older-branch"));
        assert_eq!(missing.divergences[0].sync_state, SyncState::MissingOnDisk);
        assert!(engine.get_task(&t1.task.id, Some(&proj.uid)).is_ok());

        // PullRepoToApp must leave MissingOnDisk intact; PushAppToRepo restores file cleanly.
        let pull_summary = engine
            .resolve_project_sync(&proj.uid, ProjectSyncDirection::PullRepoToApp)
            .unwrap();
        assert_eq!(pull_summary.remaining_divergences, 1);
        let push_summary = engine
            .resolve_project_sync(&proj.uid, ProjectSyncDirection::PushAppToRepo)
            .unwrap();
        assert_eq!(push_summary.pushed_count, 1);
        assert_eq!(push_summary.remaining_divergences, 0);
        assert!(t1_path.exists());

        // 4. Untracked file on disk -> UntrackedOnDisk, resolved via PullRepoToApp
        let mut untracked = ext_t1.clone();
        untracked.id = "KOTO-009".to_string();
        untracked.title = "Pulled from branch".to_string();
        fs::write(
            task_file_path(&tasks_dir, "KOTO-009"),
            canonical_task_json(&untracked).unwrap(),
        )
        .unwrap();
        let status_untracked = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(
            status_untracked.divergences[0].sync_state,
            SyncState::UntrackedOnDisk
        );
        let pulled = engine
            .resolve_project_sync(&proj.uid, ProjectSyncDirection::PullRepoToApp)
            .unwrap();
        assert_eq!(pulled.pulled_count, 1);
        assert_eq!(pulled.remaining_divergences, 0);

        // 5. DivergedAppNewer (DB mutated while disk stays at baseline) + DivergedConflict
        let row = engine
            .db()
            .find_task_by_id_or_alias(&t1.task.id, Some(&proj.uid))
            .unwrap()
            .unwrap();
        let mut db_only = row.task.clone();
        db_only.title = "DB edited offline".to_string();
        let db_json = canonical_task_json(&db_only).unwrap();
        let db_hash = crate::files::hash_bytes(db_json.as_bytes());
        engine
            .db()
            .upsert_task(&UpsertTaskParams {
                internal_uid: &row.internal_uid,
                project_uid: &proj.uid,
                status_group: row.status_group,
                task: &db_only,
                payload_json: &db_json,
                db_hash: &db_hash,
                last_synced_hash: row.last_synced_hash.as_deref(),
                last_synced_branch: row.last_synced_branch.as_deref(),
                disk_hash: row.disk_hash.as_deref(),
                disk_path: row.disk_path.as_deref(),
                sync_state: row.sync_state,
            })
            .unwrap();
        let app_newer = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(
            app_newer.divergences[0].sync_state,
            SyncState::DivergedAppNewer
        );

        // Now also mutate disk -> DivergedConflict, resolved via KeepApp
        let mut disk_conflict = ext_t1.clone();
        disk_conflict.title = "Disk edited simultaneously".to_string();
        fs::write(&t1_path, canonical_task_json(&disk_conflict).unwrap()).unwrap();
        let conflict = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(
            conflict.divergences[0].sync_state,
            SyncState::DivergedConflict
        );
        let resolved = engine
            .resolve_task_sync(&proj.uid, &t1.task.id, TaskSyncResolution::KeepApp)
            .unwrap();
        assert!(resolved.divergences.is_empty());
        assert_eq!(
            read_task_file(&t1_path).unwrap().0.title,
            "DB edited offline"
        );

        // 6. Deleted in app reappearing on disk -> DivergedDeletedInApp, resolved via PushAppToRepo
        engine.delete_task("KOTO-009", Some(&proj.uid)).unwrap();
        fs::write(
            task_file_path(&tasks_dir, "KOTO-009"),
            canonical_task_json(&untracked).unwrap(),
        )
        .unwrap();
        let deleted_reappeared = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(
            deleted_reappeared.divergences[0].sync_state,
            SyncState::DivergedDeletedInApp
        );
        let pushed_delete = engine
            .resolve_project_sync(&proj.uid, ProjectSyncDirection::PushAppToRepo)
            .unwrap();
        assert_eq!(pushed_delete.deleted_files_count, 1);
        assert!(!task_file_path(&tasks_dir, "KOTO-009").exists());

        // 7. Malformed external JSON surfaces parse_warnings without crashing
        fs::write(tasks_dir.join("BROKEN-001.json"), "{ invalid json").unwrap();
        let warn_status = engine.scan_project_sync(&proj.uid).unwrap();
        assert_eq!(warn_status.parse_warnings.len(), 1);
        let _ = engine.update_task(
            &t1.task.id,
            Some(&proj.uid),
            UpdateTaskInput {
                priority: Some(9),
                ..Default::default()
            },
        );
    }
}

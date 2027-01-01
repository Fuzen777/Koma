//! UUID `.koma` project trackers, automatic `.git/info/exclude` registration, multi-machine
//! Smart Relink discovery, one-time legacy `.tasks/` upgrade import, and confirmed legacy cleanup.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::backup::{load_machine_config, save_machine_config};
use crate::checks::read_legacy_checks_from_disk;
use crate::db::{StoredProject, UpsertTaskParams};
use crate::engine::{Engine, canonicalize_root, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::{
    TASKS_DIR_NAME, atomic_write_string, canonical_task_json, hash_task, list_task_files,
    read_project_config, read_task_file, scan_watched_roots,
};
use crate::id::normalize_lookup_key;
use crate::model::{FILE_ICON_PREFIX, ProjectSummary, StatusGroup, SyncState};
use crate::project_icons::{PROJECT_ICONS_DIR_NAME, owned_project_icons_dir};
use crate::releases::read_legacy_releases_from_disk;
use crate::task_files::{
    DATA_MANAGED_DIR_NAME, TASK_FILES_DIR_NAME, legacy_task_files_dir, owned_task_files_dir,
    strip_owned_task_file_suffix, task_files_folder,
};

pub const KOMA_TRACKER_FILE: &str = ".koma";
pub const LEGACY_TASKS_IMPORT_MIGRATION_VERSION: i64 = 4;

const SMART_RELINK_MAX_DEPTH: usize = 5;
const SMART_RELINK_MAX_ENTRIES: usize = 40_000;
const SKIPPED_SCAN_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "dist-app",
    "build",
    "out",
    "bin",
    "obj",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
    "vendor",
    ".tasks",
    ".koma-data",
];

/// Minimal UUID project tracker persisted at `<project_root>/.koma`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KomaProjectTracker {
    pub uid: String,
}

/// How Smart Relink matched a missing project to a candidate folder on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SmartRelinkMatchKind {
    TrackerUuid,
    FolderName,
    ProjectName,
    Prefix,
}

/// One project evaluated by Smart Relink alongside its best detected folder and alternatives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SmartRelinkCandidate {
    pub project_uid: String,
    pub project_name: String,
    pub project_prefix: String,
    pub previous_path: String,
    pub path_exists: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub matched_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub match_kind: Option<SmartRelinkMatchKind>,
    #[serde(default)]
    pub alternatives: Vec<String>,
}

/// Single `(project_uid, new_path)` assignment submitted to `apply_smart_relink`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ApplySmartRelinkItem {
    pub project_uid: String,
    pub new_path: String,
}

/// Outcome of applying a batch of Smart Relink folder assignments.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ApplySmartRelinkResult {
    pub relinked_count: u32,
    pub projects: Vec<ProjectSummary>,
}

/// One tracked project that still has a legacy `.tasks/` folder on disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LegacyTasksProjectEntry {
    pub project_uid: String,
    pub project_name: String,
    pub tasks_path: String,
}

/// Inspection of remaining legacy `.tasks/` folders across tracked projects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LegacyTasksSummary {
    pub project_count: u32,
    pub projects: Vec<LegacyTasksProjectEntry>,
}

/// Summary returned after deleting legacy `.tasks/` folders across tracked projects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RemoveLegacyTasksResult {
    pub removed_count: u32,
    pub removed_paths: Vec<String>,
}

pub fn tracker_file_path(project_root: &Path) -> PathBuf {
    project_root.join(KOMA_TRACKER_FILE)
}

pub fn read_project_tracker(project_root: &Path) -> Option<KomaProjectTracker> {
    let raw = fs::read_to_string(tracker_file_path(project_root)).ok()?;
    let parsed: KomaProjectTracker = serde_json::from_str(&raw).ok()?;
    if parsed.uid.trim().is_empty() {
        return None;
    }
    Some(KomaProjectTracker {
        uid: parsed.uid.trim().to_string(),
    })
}

/// Writes `<project_root>/.koma` (`{ "uid": "<uid>" }`) and ensures `/.koma` is listed in
/// `<repo>/.git/info/exclude` so `git status` stays clean in public repositories without touching `.gitignore`.
pub fn write_project_tracker_and_exclude(project_root: &Path, uid: &str) -> KomaResult<()> {
    if !project_root.is_dir() {
        return Ok(());
    }
    let trimmed_uid = uid.trim();
    if trimmed_uid.is_empty() {
        return Ok(());
    }
    let tracker_path = tracker_file_path(project_root);
    let already_matches = read_project_tracker(project_root)
        .is_some_and(|existing| existing.uid.eq_ignore_ascii_case(trimmed_uid));
    if !already_matches {
        let payload = KomaProjectTracker {
            uid: trimmed_uid.to_string(),
        };
        let mut json = serde_json::to_string_pretty(&payload)?;
        json.push('\n');
        atomic_write_string(&tracker_path, &json)?;
    }
    ensure_git_info_exclude(project_root);
    Ok(())
}

fn resolve_git_dir(project_root: &Path) -> Option<PathBuf> {
    let dot_git = project_root.join(".git");
    if dot_git.is_dir() {
        return Some(dot_git);
    }
    if dot_git.is_file() {
        let raw = fs::read_to_string(&dot_git).ok()?;
        let target = raw
            .lines()
            .find_map(|line| line.trim().strip_prefix("gitdir:"))?
            .trim();
        let path = PathBuf::from(target);
        let resolved = if path.is_absolute() {
            path
        } else {
            project_root.join(path)
        };
        if resolved.is_dir() {
            return Some(resolved);
        }
    }
    None
}

pub fn ensure_git_info_exclude(project_root: &Path) {
    let Some(git_dir) = resolve_git_dir(project_root) else {
        return;
    };
    let info_dir = git_dir.join("info");
    if fs::create_dir_all(&info_dir).is_err() {
        return;
    }
    let exclude_path = info_dir.join("exclude");
    let existing = fs::read_to_string(&exclude_path).unwrap_or_default();
    let already_excluded = existing.lines().any(|line| {
        let trimmed = line.trim();
        trimmed == "/.koma" || trimmed == ".koma"
    });
    if already_excluded {
        return;
    }
    let eol = if existing.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push_str(eol);
    }
    updated.push_str("/.koma");
    updated.push_str(eol);
    let _ = atomic_write_string(&exclude_path, &updated);
}

/// Scans `roots` up to `max_depth` directories deep for folders carrying a `.koma` UUID tracker.
pub fn scan_roots_for_trackers(roots: &[PathBuf], max_depth: usize) -> Vec<(String, PathBuf)> {
    let mut seen_dirs = HashSet::new();
    let mut found = Vec::new();
    for root in roots {
        if root.is_dir() {
            scan_trackers_recursive(root, 0, max_depth, &mut seen_dirs, &mut found);
        }
    }
    found
}

fn scan_trackers_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    seen_dirs: &mut HashSet<PathBuf>,
    found: &mut Vec<(String, PathBuf)>,
) {
    let canon = canonicalize_root(dir);
    if !seen_dirs.insert(canon.clone()) {
        return;
    }
    if let Some(tracker) = read_project_tracker(&canon) {
        found.push((tracker.uid, canon.clone()));
    }
    if depth >= max_depth {
        return;
    }
    let Ok(entries) = fs::read_dir(&canon) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || SKIPPED_SCAN_DIRS
                .iter()
                .any(|skip| name.eq_ignore_ascii_case(skip))
        {
            continue;
        }
        scan_trackers_recursive(&entry.path(), depth + 1, max_depth, seen_dirs, found);
    }
}

fn normalize_name_slug(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn copy_dir_if_missing(src: &Path, dst: &Path) -> KomaResult<()> {
    if !src.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_if_missing(&src_path, &dst_path)?;
        } else if !dst_path.exists() {
            fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

impl Engine {
    /// Resolves this PC's effective path for `project`, honoring `<data_dir>/machine.json` overrides.
    pub(crate) fn hydrate_local_project_path(&self, mut project: StoredProject) -> StoredProject {
        if let Some(data_dir) = self.data_dir.as_deref() {
            if project.config.is_template {
                project.path = crate::project_templates::template_folder(data_dir, &project.uid)
                    .to_string_lossy()
                    .to_string();
                return project;
            }
            let machine = load_machine_config(data_dir);
            if let Some(override_path) = machine.local_project_paths.get(&project.uid)
                && !override_path.trim().is_empty()
            {
                project.path = override_path.clone();
            }
        }
        project
    }

    pub(crate) fn save_local_project_path_override(&self, project_uid: &str, path: &str) {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return;
        };
        let mut machine = load_machine_config(data_dir);
        if machine
            .local_project_paths
            .get(project_uid)
            .map(String::as_str)
            != Some(path)
        {
            machine
                .local_project_paths
                .insert(project_uid.to_string(), path.to_string());
            let _ = save_machine_config(data_dir, &machine);
        }
    }

    pub(crate) fn remove_local_project_path_override(&self, project_uid: &str) {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return;
        };
        let mut machine = load_machine_config(data_dir);
        if machine.local_project_paths.remove(project_uid).is_some() {
            let _ = save_machine_config(data_dir, &machine);
        }
    }

    /// Runs the one-time legacy `.tasks/` upgrade import into SQLite and `data_dir` without deleting `.tasks/`.
    pub(crate) fn run_legacy_tasks_upgrade_once(&self) -> KomaResult<()> {
        if self
            .db
            .has_migration(LEGACY_TASKS_IMPORT_MIGRATION_VERSION)?
        {
            return Ok(());
        }

        // Discover any `.tasks/project.json` folders under watched roots or pinned paths not yet in SQLite.
        let settings = self.db.load_settings()?;
        let mut candidate_roots: Vec<PathBuf> = Vec::new();
        let watched: Vec<PathBuf> = settings.watched_roots.iter().map(PathBuf::from).collect();
        for disc in scan_watched_roots(&watched, 4) {
            candidate_roots.push(disc.root_path);
        }
        for pinned in &settings.pinned_projects {
            let p = PathBuf::from(pinned);
            if p.join(TASKS_DIR_NAME).join("project.json").is_file() {
                candidate_roots.push(p);
            }
        }
        for root in candidate_roots {
            if self.check_sandbox(&root).is_ok() {
                let _ = self.import_or_register_legacy_project_folder(&root, false);
            }
        }

        for stored in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(stored);
            if self.check_sandbox(Path::new(&hydrated.path)).is_ok() {
                let _ = self.import_legacy_tasks_for_project(&hydrated);
            }
        }

        self.db
            .record_migration(LEGACY_TASKS_IMPORT_MIGRATION_VERSION)?;
        Ok(())
    }

    /// Imports an unregistered folder that still carries `.tasks/project.json` into SQLite.
    pub(crate) fn import_or_register_legacy_project_folder(
        &self,
        root_path: &Path,
        is_pinned: bool,
    ) -> KomaResult<StoredProject> {
        let canon = canonicalize_root(root_path);
        self.check_sandbox(&canon)?;
        let path_str = canon.to_string_lossy().to_string();

        if let Some(tracker) = read_project_tracker(&canon)
            && let Some(existing) = self.db.find_project(&tracker.uid)?
        {
            let hydrated = self.hydrate_local_project_path(existing);
            let _ = self.import_legacy_tasks_for_project(&hydrated);
            return Ok(hydrated);
        }

        if let Some(existing) = self.db.find_project_by_path(&path_str)? {
            let hydrated = self.hydrate_local_project_path(existing);
            let _ = self.import_legacy_tasks_for_project(&hydrated);
            return Ok(hydrated);
        }

        let tasks_dir = canon.join(TASKS_DIR_NAME);
        let config = read_project_config(&tasks_dir)?;
        let uid = read_project_tracker(&canon)
            .map(|t| t.uid)
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let stored = StoredProject {
            uid: uid.clone(),
            path: path_str,
            name: config.name.clone(),
            prefix: config.prefix.clone(),
            next_id: config.next_id,
            config,
            is_pinned,
            last_branch: None,
            updated_at: now_rfc3339(),
        };
        self.db.upsert_project(&stored)?;
        self.import_legacy_tasks_for_project(&stored)?;
        self.require_project(&uid)
    }

    /// Idempotently imports any legacy `.tasks/` tasks, checks, releases, attachments, and icons
    /// for `project` into SQLite and `data_dir`, then ensures `<project>/.koma` exists.
    pub(crate) fn import_legacy_tasks_for_project(
        &self,
        project: &StoredProject,
    ) -> KomaResult<()> {
        let root = Path::new(&project.path);
        if !root.is_dir() {
            return Ok(());
        }
        let _ = write_project_tracker_and_exclude(root, &project.uid);

        let tasks_dir = root.join(TASKS_DIR_NAME);
        if !tasks_dir.is_dir() {
            return Ok(());
        }

        // 1. Import any task JSON files missing from SQLite, and clear stale divergence states.
        let existing_rows = self.db.list_project_tasks(&project.uid)?;
        let mut known_keys: HashSet<String> = HashSet::new();
        for row in &existing_rows {
            if let Ok(key) = normalize_lookup_key(&row.task.id) {
                known_keys.insert(key);
            }
            for alias in &row.task.aliases {
                if let Ok(key) = normalize_lookup_key(alias) {
                    known_keys.insert(key);
                }
            }
        }
        if let Ok(files) = list_task_files(&tasks_dir) {
            for file in files {
                if let Ok((task, hash)) = read_task_file(&file)
                    && let Ok(key) = normalize_lookup_key(&task.id)
                    && known_keys.insert(key)
                {
                    let json = canonical_task_json(&task)?;
                    let group = project
                        .config
                        .status_group_of(&task.status)
                        .unwrap_or(StatusGroup::Pending);
                    self.db.upsert_task(&UpsertTaskParams {
                        internal_uid: &Uuid::new_v4().to_string(),
                        project_uid: &project.uid,
                        status_group: group,
                        task: &task,
                        payload_json: &json,
                        db_hash: &hash,
                        last_synced_hash: Some(&hash),
                        last_synced_branch: None,
                        disk_hash: None,
                        disk_path: None,
                        sync_state: SyncState::Synced,
                    })?;
                }
            }
        }

        // 2. Import legacy `.tasks/checks/*.json` into `project_checks`.
        let existing_check_ids: HashSet<String> = self
            .db
            .list_project_checks(&project.uid)?
            .into_iter()
            .map(|c| c.id.to_ascii_lowercase())
            .collect();
        for check in read_legacy_checks_from_disk(root) {
            if !existing_check_ids.contains(&check.id.to_ascii_lowercase()) {
                self.db.upsert_project_check(&project.uid, &check)?;
            }
        }

        // 3. Import legacy `.tasks/releases/*.json` into `project_releases`.
        let (legacy_draft, legacy_published) = read_legacy_releases_from_disk(root);
        if let Some(draft) = legacy_draft
            && self.db.get_release_draft(&project.uid)?.is_none()
        {
            self.db.save_release_draft_row(&project.uid, &draft)?;
        }
        for record in legacy_published {
            let norm = crate::changelog::normalize_version(&record.version);
            if self
                .db
                .get_published_release_row(&project.uid, norm)?
                .is_none()
            {
                self.db
                    .upsert_published_release_row(&project.uid, &record)?;
            }
        }

        // 4. Copy legacy `.tasks/files/<ID>/` into `owned_task_files_dir` and rewrite stored paths.
        let legacy_files_root = tasks_dir.join(TASK_FILES_DIR_NAME);
        if legacy_files_root.is_dir()
            && let Ok(entries) = fs::read_dir(&legacy_files_root)
        {
            for entry in entries.flatten() {
                if entry.file_type().is_ok_and(|ft| ft.is_dir()) {
                    let task_id = entry.file_name().to_string_lossy().to_string();
                    let dst = owned_task_files_dir(self.data_dir(), &project.uid, root, &task_id);
                    let _ = copy_dir_if_missing(&entry.path(), &dst);
                }
            }
        }

        for row in self.db.list_project_tasks(&project.uid)? {
            let mut task = row.task.clone();
            let mut changed_paths = false;
            let new_prefix = format!("{}/", task_files_folder(&task.id));
            for file in &mut task.files {
                if let Some(rest) = strip_owned_task_file_suffix(&file.path, &task.id) {
                    let target_virtual = format!("{new_prefix}{rest}");
                    if file.path != target_virtual {
                        let legacy_src = legacy_task_files_dir(root, &task.id).join(rest);
                        let owned_dst =
                            owned_task_files_dir(self.data_dir(), &project.uid, root, &task.id)
                                .join(rest);
                        if legacy_src.is_file() && !owned_dst.exists() {
                            if let Some(parent) = owned_dst.parent() {
                                let _ = fs::create_dir_all(parent);
                            }
                            let _ = fs::copy(&legacy_src, &owned_dst);
                        }
                        file.path = target_virtual;
                        changed_paths = true;
                    }
                }
            }
            if changed_paths || row.sync_state != SyncState::Synced {
                let json = canonical_task_json(&task)?;
                let hash = hash_task(&task)?;
                self.db.upsert_task(&UpsertTaskParams {
                    internal_uid: &row.internal_uid,
                    project_uid: &project.uid,
                    status_group: row.status_group,
                    task: &task,
                    payload_json: &json,
                    db_hash: &hash,
                    last_synced_hash: Some(&hash),
                    last_synced_branch: None,
                    disk_hash: None,
                    disk_path: None,
                    sync_state: SyncState::Synced,
                })?;
            }
        }

        // 5. Copy legacy `.tasks/icons/*` into `owned_project_icons_dir` and rewrite stored icon paths.
        let legacy_icons_dir = tasks_dir.join(PROJECT_ICONS_DIR_NAME);
        if legacy_icons_dir.is_dir() {
            let owned_icons = owned_project_icons_dir(self.data_dir(), &project.uid, root);
            let _ = copy_dir_if_missing(&legacy_icons_dir, &owned_icons);
        }
        let mut updated_cfg = project.config.clone();
        let mut cfg_changed = false;
        let rewrite_icon = |icon_opt: &mut Option<String>| -> bool {
            let Some(raw) = icon_opt.as_deref() else {
                return false;
            };
            let Some(rel) = raw.strip_prefix(FILE_ICON_PREFIX) else {
                return false;
            };
            let norm = rel.replace('\\', "/");
            let legacy_prefix = format!("{TASKS_DIR_NAME}/{PROJECT_ICONS_DIR_NAME}/");
            if norm.len() > legacy_prefix.len()
                && norm[..legacy_prefix.len()].eq_ignore_ascii_case(&legacy_prefix)
            {
                let file_name = &norm[legacy_prefix.len()..];
                *icon_opt = Some(format!(
                    "{FILE_ICON_PREFIX}{DATA_MANAGED_DIR_NAME}/{PROJECT_ICONS_DIR_NAME}/{file_name}"
                ));
                return true;
            }
            false
        };
        if rewrite_icon(&mut updated_cfg.icon) {
            cfg_changed = true;
        }
        for sub in &mut updated_cfg.subprojects {
            if rewrite_icon(&mut sub.icon) {
                cfg_changed = true;
            }
        }
        if cfg_changed {
            let mut updated_proj = project.clone();
            updated_proj.config = updated_cfg;
            updated_proj.updated_at = now_rfc3339();
            self.db.upsert_project(&updated_proj)?;
        }

        Ok(())
    }

    /// Lists all tracked projects that still have a legacy `.tasks/` folder on disk.
    pub fn inspect_legacy_tasks_folders(&self) -> KomaResult<LegacyTasksSummary> {
        let mut entries = Vec::new();
        for stored in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(stored);
            let tasks_dir = Path::new(&hydrated.path).join(TASKS_DIR_NAME);
            if tasks_dir.is_dir() {
                entries.push(LegacyTasksProjectEntry {
                    project_uid: hydrated.uid,
                    project_name: hydrated.name,
                    tasks_path: tasks_dir.to_string_lossy().to_string(),
                });
            }
        }
        Ok(LegacyTasksSummary {
            project_count: entries.len() as u32,
            projects: entries,
        })
    }

    /// Imports any remaining items from legacy `.tasks/` folders across tracked projects and deletes
    /// those `.tasks/` folders from disk.
    pub fn remove_legacy_tasks_folders(&self) -> KomaResult<RemoveLegacyTasksResult> {
        let _guard = self.lock_io()?;
        let mut removed_paths = Vec::new();
        for stored in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(stored);
            let root = Path::new(&hydrated.path);
            if self.check_sandbox(root).is_err() {
                continue;
            }
            let tasks_dir = root.join(TASKS_DIR_NAME);
            if !tasks_dir.is_dir() {
                continue;
            }
            self.import_legacy_tasks_for_project(&hydrated)?;
            fs::remove_dir_all(&tasks_dir)?;
            removed_paths.push(tasks_dir.to_string_lossy().to_string());
        }
        Ok(RemoveLegacyTasksResult {
            removed_count: removed_paths.len() as u32,
            removed_paths,
        })
    }

    /// Relinks a single tracked project to `new_path` on this PC, writing its `.koma` UUID tracker
    /// and updating `machine.json` (plus `koma.db` when uncontested).
    pub fn relink_project_path(
        &self,
        project_uid: &str,
        new_path: &Path,
    ) -> KomaResult<ProjectSummary> {
        self.check_sandbox(new_path)?;
        if !new_path.is_dir() {
            return Err(KomaError::NotFound(format!(
                "Project folder does not exist: {}",
                new_path.display()
            )));
        }
        let canon = canonicalize_root(new_path);
        let canon_str = canon.to_string_lossy().to_string();

        {
            let _guard = self.lock_io()?;
            let stored = self.require_project(project_uid)?;
            if let Some(existing_tracker) = read_project_tracker(&canon)
                && !existing_tracker.uid.eq_ignore_ascii_case(&stored.uid)
                && let Some(other) = self.db.find_project(&existing_tracker.uid)?
            {
                return Err(KomaError::Conflict(format!(
                    "Folder '{}' already carries the .koma tracker for project '{}' ({})",
                    canon.display(),
                    other.name,
                    other.prefix
                )));
            }

            self.save_local_project_path_override(&stored.uid, &canon_str);
            let _ = self.db.update_project_path(&stored.uid, &canon_str);
            write_project_tracker_and_exclude(&canon, &stored.uid)?;

            let mut updated = self.require_project(&stored.uid)?;
            updated.path = canon_str;
            let _ = self.import_legacy_tasks_for_project(&updated);
        }

        let refreshed = self.require_project(project_uid)?;
        self.build_project_summary(&refreshed)
    }

    /// Scans `scan_root` (or configured `watched_roots` when `None`) to match missing (or all)
    /// projects by `.koma` UUID tracker first, then last-known folder basename, project name, or prefix.
    pub fn preview_smart_relink(
        &self,
        scan_root: Option<&Path>,
        only_missing: bool,
    ) -> KomaResult<Vec<SmartRelinkCandidate>> {
        let roots: Vec<PathBuf> = match scan_root {
            Some(explicit) => {
                self.check_sandbox(explicit)?;
                if !explicit.is_dir() {
                    return Err(KomaError::NotFound(format!(
                        "Scan folder does not exist: {}",
                        explicit.display()
                    )));
                }
                vec![canonicalize_root(explicit)]
            }
            None => {
                let settings = self.db.load_settings()?;
                settings
                    .watched_roots
                    .into_iter()
                    .map(PathBuf::from)
                    .filter(|p| p.is_dir() && self.check_sandbox(p).is_ok())
                    .map(|p| canonicalize_root(&p))
                    .collect()
            }
        };

        #[derive(Clone)]
        struct IndexedFolder {
            path: PathBuf,
            path_str: String,
            path_key: String,
            basename_lower: String,
            parent_lower: Option<String>,
            slug: String,
            tracker_uid: Option<String>,
        }

        let mut folders: Vec<IndexedFolder> = Vec::new();
        let mut seen = HashSet::new();
        let mut visited = 0_usize;

        fn walk(
            dir: &Path,
            depth: usize,
            visited: &mut usize,
            seen: &mut HashSet<String>,
            out: &mut Vec<IndexedFolder>,
        ) {
            if *visited >= SMART_RELINK_MAX_ENTRIES {
                return;
            }
            let canon = canonicalize_root(dir);
            let path_str = canon.to_string_lossy().to_string();
            let path_key = crate::watcher::normalize_path_key(&canon);
            if !seen.insert(path_key.clone()) {
                return;
            }
            *visited += 1;
            let basename = canon
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            let parent_lower = canon
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .map(|s| s.to_ascii_lowercase());
            let tracker_uid = read_project_tracker(&canon).map(|t| t.uid.to_ascii_lowercase());
            out.push(IndexedFolder {
                path: canon.clone(),
                path_str,
                path_key,
                basename_lower: basename.to_ascii_lowercase(),
                parent_lower,
                slug: normalize_name_slug(&basename),
                tracker_uid,
            });

            if depth >= SMART_RELINK_MAX_DEPTH {
                return;
            }
            let Ok(entries) = fs::read_dir(&canon) else {
                return;
            };
            for entry in entries.flatten() {
                if *visited >= SMART_RELINK_MAX_ENTRIES {
                    return;
                }
                let Ok(ft) = entry.file_type() else {
                    continue;
                };
                if !ft.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.')
                    || SKIPPED_SCAN_DIRS
                        .iter()
                        .any(|skip| name.eq_ignore_ascii_case(skip))
                {
                    continue;
                }
                walk(&entry.path(), depth + 1, visited, seen, out);
            }
        }

        for root in &roots {
            walk(root, 0, &mut visited, &mut seen, &mut folders);
        }

        let all_projects: Vec<StoredProject> = self
            .db
            .list_projects()?
            .into_iter()
            .map(|p| self.hydrate_local_project_path(p))
            .collect();

        // Paths already occupied by projects whose folders exist on disk right now.
        let mut claimed_keys: HashSet<String> = all_projects
            .iter()
            .filter(|p| Path::new(&p.path).is_dir())
            .map(|p| crate::watcher::normalize_path_key(Path::new(&p.path)))
            .collect();

        let by_tracker: HashMap<String, usize> = folders
            .iter()
            .enumerate()
            .filter_map(|(idx, f)| f.tracker_uid.as_ref().map(|uid| (uid.clone(), idx)))
            .collect();

        let mut results = Vec::new();
        for proj in &all_projects {
            let exists = Path::new(&proj.path).is_dir();
            if only_missing && exists {
                continue;
            }
            let uid_lower = proj.uid.to_ascii_lowercase();

            // Tier 1: Exact `.koma` UUID tracker match.
            if let Some(&idx) = by_tracker.get(&uid_lower) {
                let hit = &folders[idx];
                claimed_keys.insert(hit.path_key.clone());
                results.push(SmartRelinkCandidate {
                    project_uid: proj.uid.clone(),
                    project_name: proj.name.clone(),
                    project_prefix: proj.prefix.clone(),
                    previous_path: proj.path.clone(),
                    path_exists: exists,
                    matched_path: Some(hit.path_str.clone()),
                    match_kind: Some(SmartRelinkMatchKind::TrackerUuid),
                    alternatives: Vec::new(),
                });
                continue;
            }

            let prev_path = Path::new(&proj.path);
            let prev_base = prev_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            let prev_parent = prev_path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .map(|s| s.to_ascii_lowercase());
            let name_slug = normalize_name_slug(&proj.name);
            let prefix_lower = proj.prefix.to_ascii_lowercase();

            let available = |f: &&IndexedFolder| {
                !claimed_keys.contains(&f.path_key)
                    && f.tracker_uid
                        .as_deref()
                        .is_none_or(|u| u == uid_lower.as_str())
            };

            // Tier 2: Last-known folder basename match (preferring same parent category name).
            let mut folder_hits: Vec<&IndexedFolder> = if prev_base.is_empty() {
                Vec::new()
            } else {
                folders
                    .iter()
                    .filter(available)
                    .filter(|f| f.basename_lower == prev_base)
                    .collect()
            };
            folder_hits.sort_by_key(|f| {
                let same_parent = prev_parent.is_some() && f.parent_lower == prev_parent;
                (
                    !same_parent,
                    f.path.components().count(),
                    f.path_str.clone(),
                )
            });

            if let Some(best) = folder_hits.first() {
                let alts: Vec<String> = folder_hits
                    .iter()
                    .skip(1)
                    .take(5)
                    .map(|f| f.path_str.clone())
                    .collect();
                claimed_keys.insert(best.path_key.clone());
                results.push(SmartRelinkCandidate {
                    project_uid: proj.uid.clone(),
                    project_name: proj.name.clone(),
                    project_prefix: proj.prefix.clone(),
                    previous_path: proj.path.clone(),
                    path_exists: exists,
                    matched_path: Some(best.path_str.clone()),
                    match_kind: Some(SmartRelinkMatchKind::FolderName),
                    alternatives: alts,
                });
                continue;
            }

            // Tier 3: Normalized project display name match.
            let mut name_hits: Vec<&IndexedFolder> = if name_slug.is_empty() {
                Vec::new()
            } else {
                folders
                    .iter()
                    .filter(available)
                    .filter(|f| !f.slug.is_empty() && f.slug == name_slug)
                    .collect()
            };
            name_hits.sort_by_key(|f| (f.path.components().count(), f.path_str.clone()));
            if let Some(best) = name_hits.first() {
                let alts: Vec<String> = name_hits
                    .iter()
                    .skip(1)
                    .take(5)
                    .map(|f| f.path_str.clone())
                    .collect();
                claimed_keys.insert(best.path_key.clone());
                results.push(SmartRelinkCandidate {
                    project_uid: proj.uid.clone(),
                    project_name: proj.name.clone(),
                    project_prefix: proj.prefix.clone(),
                    previous_path: proj.path.clone(),
                    path_exists: exists,
                    matched_path: Some(best.path_str.clone()),
                    match_kind: Some(SmartRelinkMatchKind::ProjectName),
                    alternatives: alts,
                });
                continue;
            }

            // Tier 4: Exact prefix folder basename match.
            let mut prefix_hits: Vec<&IndexedFolder> = folders
                .iter()
                .filter(available)
                .filter(|f| !prefix_lower.is_empty() && f.basename_lower == prefix_lower)
                .collect();
            prefix_hits.sort_by_key(|f| (f.path.components().count(), f.path_str.clone()));
            if let Some(best) = prefix_hits.first() {
                let alts: Vec<String> = prefix_hits
                    .iter()
                    .skip(1)
                    .take(5)
                    .map(|f| f.path_str.clone())
                    .collect();
                claimed_keys.insert(best.path_key.clone());
                results.push(SmartRelinkCandidate {
                    project_uid: proj.uid.clone(),
                    project_name: proj.name.clone(),
                    project_prefix: proj.prefix.clone(),
                    previous_path: proj.path.clone(),
                    path_exists: exists,
                    matched_path: Some(best.path_str.clone()),
                    match_kind: Some(SmartRelinkMatchKind::Prefix),
                    alternatives: alts,
                });
                continue;
            }

            results.push(SmartRelinkCandidate {
                project_uid: proj.uid.clone(),
                project_name: proj.name.clone(),
                project_prefix: proj.prefix.clone(),
                previous_path: proj.path.clone(),
                path_exists: exists,
                matched_path: None,
                match_kind: None,
                alternatives: Vec::new(),
            });
        }

        Ok(results)
    }

    /// Relinks every selected project in `items` and returns the updated project summaries.
    pub fn apply_smart_relink(
        &self,
        items: Vec<ApplySmartRelinkItem>,
    ) -> KomaResult<ApplySmartRelinkResult> {
        let mut relinked_count = 0_u32;
        for item in items {
            let trimmed = item.new_path.trim();
            if trimmed.is_empty() {
                continue;
            }
            self.relink_project_path(&item.project_uid, Path::new(trimmed))?;
            relinked_count += 1;
        }
        let projects = self.list_projects_summary()?;
        Ok(ApplySmartRelinkResult {
            relinked_count,
            projects,
        })
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::files::{write_project_config, write_task_file};
    use crate::model::{CURRENT_SCHEMA_VERSION, DEFAULT_PRIORITY, ProjectConfig, Task, TaskFile};

    #[test]
    fn writes_uuid_tracker_and_git_info_exclude_idempotently() {
        let temp = TempDir::new().unwrap();
        let repo = temp.path().join("MyRepo");
        fs::create_dir_all(repo.join(".git")).unwrap();

        write_project_tracker_and_exclude(&repo, "uid-1234").unwrap();
        write_project_tracker_and_exclude(&repo, "uid-1234").unwrap();

        let tracker = read_project_tracker(&repo).expect("tracker written");
        assert_eq!(tracker.uid, "uid-1234");
        let exclude = fs::read_to_string(repo.join(".git").join("info").join("exclude")).unwrap();
        assert_eq!(exclude.lines().filter(|l| l.trim() == "/.koma").count(), 1);

        // Git worktree `.git` file pointing at a gitdir also gets `info/exclude`.
        let wt = temp.path().join("WorktreeRepo");
        let wt_gitdir = temp.path().join("gitdirs").join("wt1");
        fs::create_dir_all(&wt).unwrap();
        fs::create_dir_all(&wt_gitdir).unwrap();
        fs::write(
            wt.join(".git"),
            format!("gitdir: {}\n", wt_gitdir.display()),
        )
        .unwrap();
        write_project_tracker_and_exclude(&wt, "uid-wt").unwrap();
        assert!(
            fs::read_to_string(wt_gitdir.join("info").join("exclude"))
                .unwrap()
                .contains("/.koma")
        );
    }

    #[test]
    fn upgrades_legacy_dot_tasks_folder_without_deleting_until_confirmed() {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("data");
        let proj_root = temp.path().join("Apps").join("LegacyApp");
        let tasks_dir = proj_root.join(".tasks");
        fs::create_dir_all(&tasks_dir).unwrap();

        // Populate legacy `.tasks/` project config, task JSON, check JSON, release JSON, attachment, and icon.
        let mut cfg = ProjectConfig::default_for("LegacyApp", "LEG").unwrap();
        cfg.next_id = 5;
        cfg.icon = Some("file:.tasks/icons/project-aabb.png".to_string());
        write_project_config(&tasks_dir, &cfg).unwrap();

        fs::create_dir_all(tasks_dir.join("icons")).unwrap();
        let png = crate::project_icons::encode_rgba_png(1, 1, &[10, 20, 30, 255]).unwrap();
        fs::write(tasks_dir.join("icons").join("project-aabb.png"), &png).unwrap();

        fs::create_dir_all(tasks_dir.join("files").join("LEG-001")).unwrap();
        fs::write(
            tasks_dir.join("files").join("LEG-001").join("spec.md"),
            "# Legacy Spec\n",
        )
        .unwrap();

        let legacy_task = Task {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: "LEG-001".to_string(),
            title: "Imported legacy task".to_string(),
            description: "Body".to_string(),
            task_type: "feature".to_string(),
            status: "pending".to_string(),
            priority: DEFAULT_PRIORITY,
            order: 1000.0,
            files: vec![TaskFile {
                path: ".tasks/files/LEG-001/spec.md".to_string(),
                title: Some("Spec".to_string()),
                comment_id: None,
            }],
            created_at: "2026-12-01T10:00:00Z".to_string(),
            updated_at: "2026-12-01T10:00:00Z".to_string(),
            ..Default::default()
        };
        write_task_file(&tasks_dir, &legacy_task).unwrap();

        fs::create_dir_all(tasks_dir.join("checks")).unwrap();
        fs::write(
            tasks_dir.join("checks").join("smoke-check.json"),
            r#"{"schema_version":1,"id":"smoke-check","title":"Smoke Check","steps":"Run","expected":"Passes","tasks":["LEG-001"],"runs":[],"created_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-01T10:00:00Z"}"#,
        )
        .unwrap();

        fs::create_dir_all(tasks_dir.join("releases")).unwrap();
        fs::write(
            tasks_dir.join("releases").join("draft.json"),
            serde_json::json!({
                "schema_version": 1,
                "version": "0.2.0",
                "kind": "minor",
                "status": "draft",
                "markdown": "### Features\n\n- **Legacy** - Imported.",
                "source_task_ids": ["LEG-001"],
                "created_at": "2026-12-01T10:00:00Z",
                "updated_at": "2026-12-01T10:00:00Z"
            })
            .to_string(),
        )
        .unwrap();

        // Seed watched_roots in DB before running upgrade (simulating upgrading an existing install).
        let db_path = data_dir.join("koma.db");
        {
            let db = crate::db::Database::open(&db_path).unwrap();
            let mut settings = db.load_settings().unwrap();
            settings
                .watched_roots
                .push(temp.path().join("Apps").to_string_lossy().to_string());
            db.save_settings(&settings).unwrap();
        }

        let engine = Engine::open(&db_path).unwrap();
        let projects = engine.list_projects_summary().unwrap();
        assert_eq!(projects.len(), 1);
        let proj = &projects[0];
        assert_eq!(proj.prefix, "LEG");
        assert!(proj_root.join(".koma").is_file());
        // Legacy `.tasks/` is still untouched on disk after automatic import!
        assert!(tasks_dir.is_dir());

        let detail = engine.get_task_detail("LEG-001", Some(&proj.uid)).unwrap();
        assert_eq!(detail.record.task.title, "Imported legacy task");
        assert_eq!(
            detail.record.task.files[0].path,
            ".koma-data/files/LEG-001/spec.md"
        );
        assert!(detail.files[0].exists);
        assert!(
            data_dir
                .join("files")
                .join(&proj.uid)
                .join("LEG-001")
                .join("spec.md")
                .is_file()
        );
        assert_eq!(
            proj.config.icon.as_deref(),
            Some("file:.koma-data/icons/project-aabb.png")
        );
        assert!(
            engine
                .resolve_project_file_icon(&proj.uid, proj.config.icon.as_deref().unwrap())
                .unwrap()
                .exists
        );
        assert_eq!(engine.list_checks(&proj.uid).unwrap().len(), 1);
        assert!(
            engine
                .release_workspace(&proj.uid, None, None)
                .unwrap()
                .draft
                .is_some()
        );

        // Confirmed cleanup inspects and deletes `.tasks/`, while SQLite & data_dir keep working!
        let summary = engine.inspect_legacy_tasks_folders().unwrap();
        assert_eq!(summary.project_count, 1);
        let removed = engine.remove_legacy_tasks_folders().unwrap();
        assert_eq!(removed.removed_count, 1);
        assert!(!tasks_dir.exists());
        assert_eq!(
            engine.inspect_legacy_tasks_folders().unwrap().project_count,
            0
        );
        assert!(
            engine
                .get_task_detail("LEG-001", Some(&proj.uid))
                .unwrap()
                .files[0]
                .exists
        );
    }

    #[test]
    fn smart_relink_matches_uuid_tracker_then_folder_name_and_project_name() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("data").join("koma.db");
        let old_root = temp.path().join("MachineA");
        let new_root = temp.path().join("MachineB");
        fs::create_dir_all(&new_root).unwrap();

        let engine = Engine::open(&db_path).unwrap();
        let p_uuid = engine
            .init_project(&old_root.join("Apps").join("Alpha"), "Alpha", "ALP")
            .unwrap();
        let p_folder = engine
            .init_project(&old_root.join("Apps").join("BetaFolder"), "Beta App", "BET")
            .unwrap();
        let p_name = engine
            .init_project(
                &old_root.join("Apps").join("OldGamma"),
                "Gamma Studio",
                "GAM",
            )
            .unwrap();

        // Relocate projects under MachineB:
        // 1. Alpha renamed to CompletelyRenamed but still carries its `.koma` UUID tracker!
        let new_alpha = new_root.join("Apps").join("CompletelyRenamed");
        fs::create_dir_all(new_alpha.parent().unwrap()).unwrap();
        fs::rename(old_root.join("Apps").join("Alpha"), &new_alpha).unwrap();

        // 2. BetaFolder recreated without `.koma` (fallback to folder basename).
        fs::remove_dir_all(old_root.join("Apps").join("BetaFolder")).unwrap();
        let new_beta = new_root.join("Apps").join("BetaFolder");
        fs::create_dir_all(&new_beta).unwrap();

        // 3. OldGamma removed and recreated as `gamma-studio` without `.koma` (fallback to normalized project name).
        fs::remove_dir_all(old_root.join("Apps").join("OldGamma")).unwrap();
        let new_gamma = new_root.join("Tools").join("gamma-studio");
        fs::create_dir_all(&new_gamma).unwrap();

        // All 3 now report `path_exists == false` before Smart Relink.
        for summary in engine.list_projects_summary().unwrap() {
            assert!(
                !summary.path_exists,
                "expected missing path for {}",
                summary.name
            );
        }

        let candidates = engine.preview_smart_relink(Some(&new_root), true).unwrap();
        assert_eq!(candidates.len(), 3);

        let find_cand = |uid: &str| {
            candidates
                .iter()
                .find(|c| c.project_uid == uid)
                .expect("candidate")
        };
        assert_eq!(
            find_cand(&p_uuid.uid).match_kind,
            Some(SmartRelinkMatchKind::TrackerUuid)
        );
        assert_eq!(
            find_cand(&p_folder.uid).match_kind,
            Some(SmartRelinkMatchKind::FolderName)
        );
        assert_eq!(
            find_cand(&p_name.uid).match_kind,
            Some(SmartRelinkMatchKind::ProjectName)
        );

        let items: Vec<ApplySmartRelinkItem> = candidates
            .iter()
            .map(|c| ApplySmartRelinkItem {
                project_uid: c.project_uid.clone(),
                new_path: c.matched_path.clone().unwrap(),
            })
            .collect();
        let applied = engine.apply_smart_relink(items).unwrap();
        assert_eq!(applied.relinked_count, 3);
        assert!(applied.projects.iter().all(|p| p.path_exists));
        assert!(new_beta.join(".koma").is_file());
        assert!(new_gamma.join(".koma").is_file());
    }
}

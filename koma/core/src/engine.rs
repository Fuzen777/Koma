//! Unified domain engine driving project discovery, CRUD, templates, ready queries, and moves.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use uuid::Uuid;

use crate::agents_md::{
    AgentsMdNotes, AgentsMdPreview, AgentsMdStatus, preview_agents_md, restore_agents_md,
    write_agents_md,
};
use crate::builtin_defaults::{
    RETIRED_LABELS, RETIRED_STATUSES, upgrade_project_config, upgrade_settings,
};
use crate::checks::CreateCheckInput;
use crate::config::{DevSandbox, IS_DEV_BUILD};
use crate::db::{Database, StoredProject, StoredTask, UpsertTaskParams};
use crate::error::{KomaError, KomaResult};
use crate::files::{
    TASKS_DIR_NAME, canonical_task_json, hash_bytes, project_config_path, scan_watched_roots,
};
use crate::git::read_current_branch;
use crate::id::{extract_mentions, normalize_lookup_key, rewrite_mentions};
use crate::inheritance::{
    InheritanceDifference, InheritanceState, ReviewChoice, apply_review, inheritance_state,
    regenerate_snapshot, review_differences,
};
use crate::model::{
    AddCommentInput, AppSettings, Comment, CreateTaskInput, DEFAULT_PRIORITY, DeferralNoteInput,
    DeleteSubprojectInput, DeleteSubprojectResult, DeleteSubprojectTasks, MoveTaskInput,
    MoveTaskResult, PARKED_STATUS_ID, ProjectConfig, ProjectSummary, ReorderTaskInput,
    SUBPROJECT_NONE, StatusGroup, SubprojectCounts, SubprojectDef, SubprojectDeletePreview,
    SubprojectTaskHandling, SyncState, Task, TaskDetail, TaskFilter, TaskPreview, TaskRecord,
    Template, UpdateProjectInput, UpdateProjectResult, UpdateTaskInput, is_ongoing,
    normalize_reasoning_effort, subproject_id_from_name, validate_priority,
};
use crate::order::{append_order, between_order, prepend_order, rebalance_orders};
use crate::project_icons::{CachedIconEntry, cleanup_unused_imported_icons};
use crate::template_structure;

/// How many earlier global-configuration fingerprints this PC remembers.
const MAX_GLOBAL_FINGERPRINT_HISTORY: usize = 50;

const WATCHED_SCAN_MAX_DEPTH: usize = 4;

/// Single source of coordination over Koma's SQLite store (`koma.db`) and `data_dir` assets.
pub struct Engine {
    pub(crate) db: Arc<Database>,
    /// Folder holding `koma.db`, where Koma keeps its own files (attachments, icons, backups).
    /// None in memory.
    pub(crate) data_dir: Option<PathBuf>,
    pub(crate) io_lock: Mutex<()>,
    pub(crate) icon_cache: Mutex<HashMap<PathBuf, CachedIconEntry>>,
    pub(crate) startup_backup_note: Mutex<crate::backup::StartupBackupSyncNote>,
    /// Set in Koma Dev only.
    sandbox: Option<DevSandbox>,
}

impl Engine {
    /// Opens an `Engine` backed by a persistent `koma.db` file.
    pub fn open(db_path: &Path) -> KomaResult<Self> {
        Self::open_with(db_path, None)
    }

    /// Opens the engine the app and the command line use: Koma Dev's only sees projects in its own folder.
    pub fn open_for_this_build(db_path: &Path) -> KomaResult<Self> {
        let sandbox = IS_DEV_BUILD
            .then(|| db_path.parent().map(DevSandbox::of))
            .flatten();
        Self::open_with(db_path, sandbox)
    }

    fn open_with(db_path: &Path, sandbox: Option<DevSandbox>) -> KomaResult<Self> {
        let engine = Self {
            db: Arc::new(Database::open(db_path)?),
            data_dir: db_path.parent().map(Path::to_path_buf),
            io_lock: Mutex::new(()),
            icon_cache: Mutex::new(HashMap::new()),
            startup_backup_note: Mutex::new(crate::backup::StartupBackupSyncNote::default()),
            sandbox,
        };
        let note = engine.apply_startup_backup_sync();
        if let Ok(mut guard) = engine.startup_backup_note.lock() {
            *guard = note;
        }
        // Before upgrades below, drop projects outside Koma Dev's sandbox.
        engine.forget_projects_outside_sandbox()?;
        if let Err(error) = engine.run_legacy_tasks_upgrade_once() {
            eprintln!("warning: could not import legacy .tasks/ folders: {error}");
        }
        // A failed upgrade never stops Koma from opening; it is tried again next time.
        if let Err(error) = engine.upgrade_builtin_defaults() {
            eprintln!("warning: could not upgrade Koma's built-in defaults: {error}");
        }
        Ok(engine)
    }

    /// Flushes SQLite WAL changes into `koma.db` before exit, update swap, or data move.
    pub fn checkpoint(&self) {
        self.db.checkpoint();
    }

    /// Brings an older configuration up to Koma's current built-in defaults, once per change of
    /// them (KOMA-057, KOMA-091): the global configuration and templates, every tracked project,
    /// and tasks in a retired status or with a retired label. See `builtin_defaults`.
    pub fn upgrade_builtin_defaults(&self) -> KomaResult<()> {
        let mut settings = self.db.load_settings()?;
        if !upgrade_settings(&mut settings) {
            return Ok(());
        }
        for stored in self.db.list_projects_and_templates()? {
            let mut config = stored.config.clone();
            if upgrade_project_config(&mut config) {
                self.update_project_config(&stored.uid, config)?;
            }
        }
        // Tasks in a retired parked status move to Parked, keeping the reason as a label.
        for (old_status, reason) in RETIRED_STATUSES {
            let parked = self.list_tasks_and_template_tasks(&TaskFilter {
                status: Some((*old_status).to_string()),
                include_archived: Some(true),
                ..Default::default()
            })?;
            for record in parked {
                self.update_task(
                    &record.task.id,
                    Some(&record.project_uid),
                    UpdateTaskInput {
                        status: Some(PARKED_STATUS_ID.to_string()),
                        add_labels: Some(vec![(*reason).to_string()]),
                        ..Default::default()
                    },
                )?;
            }
        }
        for (old_label, new_label) in RETIRED_LABELS {
            let labelled = self.list_tasks_and_template_tasks(&TaskFilter {
                label: Some((*old_label).to_string()),
                include_archived: Some(true),
                ..Default::default()
            })?;
            for record in labelled {
                self.update_task(
                    &record.task.id,
                    Some(&record.project_uid),
                    UpdateTaskInput {
                        add_labels: Some(vec![(*new_label).to_string()]),
                        remove_labels: Some(vec![(*old_label).to_string()]),
                        ..Default::default()
                    },
                )?;
            }
        }
        self.save_settings(&settings)
    }

    /// Opens an isolated in-memory `Engine` for unit and integration tests.
    pub fn open_in_memory() -> KomaResult<Self> {
        Ok(Self {
            db: Arc::new(Database::open_in_memory()?),
            data_dir: None,
            io_lock: Mutex::new(()),
            icon_cache: Mutex::new(HashMap::new()),
            startup_backup_note: Mutex::new(crate::backup::StartupBackupSyncNote::default()),
            sandbox: None,
        })
    }

    /// Makes Koma Dev's project folder, watches it, and drops whatever an older database knew elsewhere.
    pub(crate) fn forget_projects_outside_sandbox(&self) -> KomaResult<()> {
        let Some(sandbox) = &self.sandbox else {
            return Ok(());
        };
        let own = &sandbox.folders[0];
        fs::create_dir_all(own)?;
        let own = canonicalize_root(own).to_string_lossy().to_string();
        let mut settings = self.db.load_settings()?;
        let allowed = |path: &String| self.check_sandbox(Path::new(path)).is_ok();
        settings.watched_roots.retain(allowed);
        settings.pinned_projects.retain(allowed);
        if !settings.watched_roots.contains(&own) {
            settings.watched_roots.push(own);
        }
        self.db.save_settings(&settings)?;
        for project in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(project);
            if self.check_sandbox(Path::new(&hydrated.path)).is_err() {
                self.remove_local_project_path_override(&hydrated.uid);
                self.db.delete_project(&hydrated.uid)?;
            }
        }
        Ok(())
    }

    /// Refuses a folder Koma Dev may not open. The daily app opens any.
    pub(crate) fn check_sandbox(&self, path: &Path) -> KomaResult<()> {
        let Some(sandbox) = &self.sandbox else {
            return Ok(());
        };
        // A folder that isn't there yet is judged by where it would be made.
        let existing = path.ancestors().find(|folder| folder.exists());
        let climbs = path
            .components()
            .any(|part| part == std::path::Component::ParentDir);
        let key = |folder: &Path| {
            let folder = canonicalize_root(folder).to_string_lossy().to_lowercase();
            format!("{}\\", folder.trim_end_matches('\\'))
        };
        let is_inside = existing.is_some_and(|existing| {
            let place = key(existing);
            sandbox
                .folders
                .iter()
                .any(|folder| place.starts_with(&key(folder)))
        });
        if is_inside && !climbs {
            return Ok(());
        }
        Err(KomaError::Validation(format!(
            "Koma Dev only opens projects in {}, not {}",
            sandbox.folders[0].display(),
            path.display()
        )))
    }

    /// Refuses something that would reach outside Koma Dev: an agent's setup, or GitHub.
    pub(crate) fn refuse_in_dev(&self, what: &str) -> KomaResult<()> {
        if self.sandbox.is_some() {
            return Err(KomaError::Validation(format!("Koma Dev {what}")));
        }
        Ok(())
    }

    fn refuse_agent_files_in_dev(&self) -> KomaResult<()> {
        if self.sandbox.as_ref().is_some_and(|sandbox| sandbox.is_test) {
            return Ok(());
        }
        self.refuse_in_dev("never changes AGENTS.md or CLAUDE.md files")
    }

    /// Skills live in the user's own folder, unless a test names another.
    fn refuse_skills_in_dev(&self) -> KomaResult<()> {
        if std::env::var_os("KOMA_SKILL_HOME").is_some_and(|home| !home.is_empty()) {
            return Ok(());
        }
        self.refuse_in_dev("never changes your agents' skills")
    }

    pub fn db(&self) -> &Arc<Database> {
        &self.db
    }

    pub fn data_dir(&self) -> Option<&Path> {
        self.data_dir.as_deref()
    }

    pub(crate) fn lock_io(&self) -> KomaResult<std::sync::MutexGuard<'_, ()>> {
        self.io_lock
            .lock()
            .map_err(|_| KomaError::Conflict("Engine I/O mutex poisoned".to_string()))
    }

    /// Reads global app settings from SQLite.
    pub fn get_settings(&self) -> KomaResult<AppSettings> {
        self.db.load_settings()
    }

    /// Saves global app settings into SQLite.
    /// A changed global configuration is passed on to every project that follows it.
    pub fn save_settings(&self, settings: &AppSettings) -> KomaResult<()> {
        for template in &settings.global_templates {
            if let Some(priority) = template.default_priority {
                validate_priority(priority)?;
            }
        }
        let previous = self.db.load_settings()?;
        let mut next = settings.clone();
        next.global_agent_notes = next
            .global_agent_notes
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        next.skill_addenda = crate::skills::normalize_addenda(&next.skill_addenda);
        let active_global_lines: HashSet<&str> = next
            .global_agent_notes
            .as_deref()
            .unwrap_or("")
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect();
        let mut retired = Vec::new();
        for line in previous
            .global_agent_notes
            .as_deref()
            .unwrap_or("")
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !active_global_lines.contains(line))
            .map(str::to_string)
            .chain(next.retired_global_agent_notes.iter().cloned())
            .chain(previous.retired_global_agent_notes.iter().cloned())
        {
            if !line.trim().is_empty() && !retired.contains(&line) {
                retired.push(line);
            }
        }
        retired.truncate(200);
        next.retired_global_agent_notes = retired;

        crate::synced_tasks::keep_stored_templates(&previous, &mut next);

        if previous.global_taxonomy == next.global_taxonomy {
            return self.db.save_settings(&next);
        }
        next.global_taxonomy.validate()?;
        let old_fingerprint = previous.global_taxonomy.fingerprint();
        next.global_fingerprint_history
            .retain(|fp| fp != &old_fingerprint);
        next.global_fingerprint_history.insert(0, old_fingerprint);
        next.global_fingerprint_history
            .truncate(MAX_GLOBAL_FINGERPRINT_HISTORY);
        self.db.save_settings(&next)?;
        self.refresh_following_projects()
    }

    /// Refreshes the generated taxonomy snapshot of every following project in SQLite.
    fn refresh_following_projects(&self) -> KomaResult<()> {
        let settings = self.db.load_settings()?;
        for stored in self.db.list_projects_and_templates()? {
            let state = inheritance_state(
                &stored.config,
                &settings.global_taxonomy,
                &settings.global_fingerprint_history,
            );
            if state != InheritanceState::InSync {
                continue;
            }
            let mut config = stored.config.clone();
            regenerate_snapshot(&mut config, &settings.global_taxonomy);
            if config != stored.config {
                self.update_project_config(&stored.uid, config)?;
            }
        }
        Ok(())
    }

    /// How the project's current lists differ from the global configuration, for its review.
    pub fn inheritance_review(&self, project_uid: &str) -> KomaResult<Vec<InheritanceDifference>> {
        let project = self.require_project(project_uid)?;
        let settings = self.db.load_settings()?;
        Ok(review_differences(
            &project.config,
            &settings.global_taxonomy,
        ))
    }

    /// Makes the project follow the global configuration, keeping or dropping each difference as
    /// chosen, and updates the project configuration in SQLite.
    pub fn apply_inheritance_review(
        &self,
        project_uid: &str,
        choices: &BTreeMap<String, ReviewChoice>,
    ) -> KomaResult<ProjectSummary> {
        let project = self.require_project(project_uid)?;
        let settings = self.db.load_settings()?;
        let config = apply_review(&project.config, &settings.global_taxonomy, choices);
        self.update_project_config(project_uid, config)
    }

    /// Registers a new project in SQLite and writes `<root_path>/.koma` + `.git/info/exclude`.
    pub fn init_project(
        &self,
        root_path: &Path,
        name: &str,
        prefix: &str,
    ) -> KomaResult<ProjectSummary> {
        self.init_project_with(root_path, ProjectConfig::default_for(name, prefix)?, true)
    }

    /// Registers a new project that starts from `config`. Without `import_legacy`, a folder that
    /// already has Koma tasks is refused instead of imported.
    pub(crate) fn init_project_with(
        &self,
        root_path: &Path,
        config: ProjectConfig,
        import_legacy: bool,
    ) -> KomaResult<ProjectSummary> {
        self.check_sandbox(root_path)?;
        self.refuse_template_prefix(&config.prefix)?;
        let _guard = self.lock_io()?;
        fs::create_dir_all(root_path)?;
        let canonical_root = canonicalize_root(root_path);
        let canon_key = crate::watcher::normalize_path_key(&canonical_root);

        if let Some(tracker) = crate::tracker::read_project_tracker(&canonical_root)
            && let Some(existing) = self.db.find_project(&tracker.uid)?
        {
            return Err(KomaError::Conflict(format!(
                "Project '{}' ({}) is already tracked at {}",
                existing.name,
                existing.prefix,
                canonical_root.display()
            )));
        }
        for existing in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(existing);
            if crate::watcher::normalize_path_key(Path::new(&hydrated.path)) == canon_key {
                return Err(KomaError::Conflict(format!(
                    "Project '{}' ({}) is already tracked at {}",
                    hydrated.name,
                    hydrated.prefix,
                    canonical_root.display()
                )));
            }
        }

        // If the selected folder still has an unimported legacy `.tasks/project.json`, import it
        // seamlessly while honoring any custom name/prefix override if the legacy config fails.
        let tasks_dir = canonical_root.join(TASKS_DIR_NAME);
        if project_config_path(&tasks_dir).is_file() {
            if !import_legacy {
                return Err(KomaError::Conflict(
                    "This folder already has Koma tasks, so it can't start from a template. Add it without one, then use Add Template Tasks on it."
                        .to_string(),
                ));
            }
            if let Ok(imported) =
                self.import_or_register_legacy_project_folder(&canonical_root, false)
            {
                return self.build_project_summary(&imported);
            }
        }

        let uid = crate::tracker::read_project_tracker(&canonical_root)
            .map(|t| t.uid)
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        crate::tracker::write_project_tracker_and_exclude(&canonical_root, &uid)?;

        let branch = read_current_branch(&canonical_root);
        let now = now_rfc3339();
        let stored = StoredProject {
            uid: uid.clone(),
            path: canonical_root.to_string_lossy().to_string(),
            name: config.name.clone(),
            prefix: config.prefix.clone(),
            next_id: config.next_id,
            config,
            is_pinned: false,
            last_branch: branch,
            updated_at: now,
        };
        self.db.upsert_project(&stored)?;
        self.build_project_summary(&stored)
    }

    /// Registers or refreshes a project folder carrying `.koma` or a legacy `.tasks/project.json`.
    pub fn register_or_refresh_project(
        &self,
        root_path: &Path,
        is_pinned: bool,
    ) -> KomaResult<ProjectSummary> {
        self.check_sandbox(root_path)?;
        let canonical_root = canonicalize_root(root_path);
        let canon_str = canonical_root.to_string_lossy().to_string();
        let canon_key = crate::watcher::normalize_path_key(&canonical_root);

        if let Some(tracker) = crate::tracker::read_project_tracker(&canonical_root)
            && let Some(mut existing) = self.db.find_project(&tracker.uid)?
        {
            let _guard = self.lock_io()?;
            self.save_local_project_path_override(&existing.uid, &canon_str);
            let _ = self.db.update_project_path(&existing.uid, &canon_str);
            if is_pinned && !existing.is_pinned {
                existing.is_pinned = true;
                existing.updated_at = now_rfc3339();
                self.db.upsert_project(&existing)?;
            }
            let hydrated = self.require_project(&existing.uid)?;
            let _ = self.import_legacy_tasks_for_project(&hydrated);
            return self.build_project_summary(&self.require_project(&existing.uid)?);
        }

        for mut existing in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(existing.clone());
            if crate::watcher::normalize_path_key(Path::new(&hydrated.path)) == canon_key {
                let _guard = self.lock_io()?;
                let _ = crate::tracker::write_project_tracker_and_exclude(
                    &canonical_root,
                    &existing.uid,
                );
                if is_pinned && !existing.is_pinned {
                    existing.is_pinned = true;
                    existing.updated_at = now_rfc3339();
                    self.db.upsert_project(&existing)?;
                }
                let refreshed = self.require_project(&existing.uid)?;
                let _ = self.import_legacy_tasks_for_project(&refreshed);
                return self.build_project_summary(&self.require_project(&existing.uid)?);
            }
        }

        let tasks_dir = canonical_root.join(TASKS_DIR_NAME);
        if project_config_path(&tasks_dir).is_file() {
            let _guard = self.lock_io()?;
            let imported =
                self.import_or_register_legacy_project_folder(&canonical_root, is_pinned)?;
            return self.build_project_summary(&imported);
        }

        Err(KomaError::ProjectNotFound(format!(
            "No tracked Koma project found under {}",
            canonical_root.display()
        )))
    }

    /// Adds a watched parent directory to `AppSettings` and scans for `.koma` trackers and legacy `.tasks/`.
    pub fn add_watched_root(&self, root_path: &Path) -> KomaResult<Vec<ProjectSummary>> {
        self.check_sandbox(root_path)?;
        if !root_path.is_dir() {
            return Err(KomaError::NotFound(format!(
                "Watched folder does not exist: {}",
                root_path.display()
            )));
        }
        let canon = canonicalize_root(root_path).to_string_lossy().to_string();
        let mut settings = self.db.load_settings()?;
        if !settings
            .watched_roots
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(&canon))
        {
            settings.watched_roots.push(canon);
            self.db.save_settings(&settings)?;
        }
        self.scan_watched_roots_and_register()
    }

    /// Registers or relinks a project directory (or initializes a new project from the folder name
    /// when untracked) and pins it in `AppSettings`.
    pub fn pin_project(&self, root_path: &Path) -> KomaResult<ProjectSummary> {
        self.check_sandbox(root_path)?;
        let summary = match self.register_or_refresh_project(root_path, true) {
            Ok(found) => found,
            Err(KomaError::ProjectNotFound(_)) if root_path.is_dir() => {
                let canonical_root = canonicalize_root(root_path);
                let name = canonical_root
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Project")
                    .to_string();
                let mut prefix: String = name
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .take(4)
                    .map(|c| c.to_ascii_uppercase())
                    .collect();
                if prefix.len() < 2 {
                    prefix = "PRJ".to_string();
                }
                let created = self.init_project(&canonical_root, &name, &prefix)?;
                if let Some(mut stored) = self.db.find_project(&created.uid)? {
                    stored.is_pinned = true;
                    stored.updated_at = now_rfc3339();
                    self.db.upsert_project(&stored)?;
                }
                self.build_project_summary(&self.require_project(&created.uid)?)?
            }
            Err(other) => return Err(other),
        };
        let mut settings = self.db.load_settings()?;
        if !settings
            .pinned_projects
            .iter()
            .any(|p| p.eq_ignore_ascii_case(&summary.path))
        {
            settings.pinned_projects.push(summary.path.clone());
            self.db.save_settings(&settings)?;
        }
        Ok(summary)
    }

    /// Unregisters a project from SQLite.
    pub fn remove_project(&self, project_uid: &str) -> KomaResult<bool> {
        let project = self.db.find_project(project_uid)?;
        if let Some(proj) = project {
            let hydrated = self.hydrate_local_project_path(proj);
            let mut settings = self.db.load_settings()?;
            settings
                .pinned_projects
                .retain(|p| !p.eq_ignore_ascii_case(&hydrated.path));
            settings
                .sidebar_collapsed_projects
                .retain(|uid| uid != &hydrated.uid);
            self.db.save_settings(&settings)?;
            self.remove_local_project_path_override(&hydrated.uid);
            return self.db.delete_project(&hydrated.uid);
        }
        Ok(false)
    }

    /// Scans all watched roots and pinned projects: auto-relinks moved projects via `.koma` UUID
    /// trackers, imports any newly discovered legacy `.tasks/` folders, and returns summaries.
    pub fn scan_watched_roots_and_register(&self) -> KomaResult<Vec<ProjectSummary>> {
        let settings = self.db.load_settings()?;
        let roots: Vec<PathBuf> = settings.watched_roots.iter().map(PathBuf::from).collect();

        // 1. Auto-relink any tracked project whose `.koma` UUID tracker appears under watched roots.
        for (tracker_uid, found_dir) in
            crate::tracker::scan_roots_for_trackers(&roots, WATCHED_SCAN_MAX_DEPTH)
        {
            if self.check_sandbox(&found_dir).is_err() {
                continue;
            }
            if let Ok(Some(existing)) = self.db.find_project(&tracker_uid) {
                let hydrated = self.hydrate_local_project_path(existing);
                let current_exists = Path::new(&hydrated.path).is_dir();
                let same_dir = crate::watcher::normalize_path_key(Path::new(&hydrated.path))
                    == crate::watcher::normalize_path_key(&found_dir);
                if !current_exists || !same_dir {
                    let found_str = found_dir.to_string_lossy().to_string();
                    self.save_local_project_path_override(&hydrated.uid, &found_str);
                    let _ = self.db.update_project_path(&hydrated.uid, &found_str);
                }
            }
        }

        // 2. Discover and import any legacy `.tasks/project.json` folders not yet in SQLite.
        for discovered in scan_watched_roots(&roots, WATCHED_SCAN_MAX_DEPTH) {
            if self.check_sandbox(&discovered.root_path).is_ok() {
                let _ = self.import_or_register_legacy_project_folder(&discovered.root_path, false);
            }
        }
        for pinned in &settings.pinned_projects {
            let path = PathBuf::from(pinned);
            if path.join(TASKS_DIR_NAME).join("project.json").is_file()
                && self.check_sandbox(&path).is_ok()
            {
                let _ = self.import_or_register_legacy_project_folder(&path, true);
            }
        }

        // 3. Ensure every reachable tracked project folder carries its `.koma` tracker & exclude entry.
        for stored in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(stored);
            let root = Path::new(&hydrated.path);
            if root.is_dir() && self.check_sandbox(root).is_ok() {
                let _ = crate::tracker::write_project_tracker_and_exclude(root, &hydrated.uid);
            }
        }

        self.list_projects_summary()
    }

    /// The project's root folder, for opening it in File Explorer.
    pub fn project_folder(&self, project_uid: &str) -> KomaResult<PathBuf> {
        Ok(PathBuf::from(self.require_project(project_uid)?.path))
    }

    /// Where Koma keeps its copy of a project's `AGENTS.md` from before its last write.
    fn agents_md_backup_path(&self, project_uid: &str) -> Option<PathBuf> {
        self.data_dir.as_ref().map(|dir| {
            dir.join("agents-md-backups")
                .join(format!("{project_uid}.md"))
        })
    }

    fn with_backup(&self, project_uid: &str, mut preview: AgentsMdPreview) -> AgentsMdPreview {
        preview.backup_path = self
            .agents_md_backup_path(project_uid)
            .filter(|path| path.is_file())
            .map(|path| path.to_string_lossy().to_string());
        preview
    }

    fn agents_md_notes_for(
        &self,
        config: &ProjectConfig,
    ) -> KomaResult<(Option<String>, Vec<String>)> {
        let settings = self.db.load_settings()?;
        let mut known_global_lines = Vec::new();
        for line in settings
            .global_agent_notes
            .as_deref()
            .unwrap_or("")
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(str::to_string)
            .chain(settings.retired_global_agent_notes.iter().cloned())
        {
            if !known_global_lines.contains(&line) {
                known_global_lines.push(line);
            }
        }
        let global = if config.skip_global_agent_notes {
            None
        } else {
            settings.global_agent_notes
        };
        Ok((global, known_global_lines))
    }

    /// Shows what adding Koma's section, with the global addendum and project's agent notes, to its `AGENTS.md` would do.
    pub fn preview_agents_md(&self, project_uid: &str) -> KomaResult<AgentsMdPreview> {
        let project = self.require_project(project_uid)?;
        let (global, known_global_lines) = self.agents_md_notes_for(&project.config)?;
        let preview = preview_agents_md(
            Path::new(&project.path),
            AgentsMdNotes {
                global: global.as_deref(),
                project: project.config.agent_notes.as_deref(),
                known_global_lines: &known_global_lines,
            },
        )?;
        Ok(self.with_backup(project_uid, preview))
    }

    /// Checks every tracked, unarchived project's `AGENTS.md`. A project that can't be read
    /// reports its error instead of failing the whole check.
    pub fn preview_all_agents_md(&self) -> KomaResult<Vec<AgentsMdStatus>> {
        Ok(self
            .list_projects_summary()?
            .into_iter()
            .filter(|project| !project.is_archived)
            .map(|project| {
                let result = self.preview_agents_md(&project.uid);
                AgentsMdStatus {
                    project_uid: project.uid,
                    project_name: project.name,
                    error: result.as_ref().err().map(ToString::to_string),
                    preview: result.ok(),
                }
            })
            .collect())
    }

    /// Refreshes every out-of-date Koma section. Lines found in a section that aren't Koma's own
    /// move into the project's agent notes first, so nothing is lost; each file is backed up.
    pub fn update_all_agents_md(&self) -> KomaResult<Vec<AgentsMdStatus>> {
        let statuses = self.preview_all_agents_md()?;
        Ok(statuses
            .into_iter()
            .map(|status| {
                if !status
                    .preview
                    .as_ref()
                    .is_some_and(|p| p.action.is_outdated())
                {
                    return status;
                }
                let result = self.refresh_agents_md(&status.project_uid);
                AgentsMdStatus {
                    error: result.as_ref().err().map(ToString::to_string),
                    preview: result.ok().or(status.preview),
                    ..status
                }
            })
            .collect())
    }

    /// Adds or refreshes one project's Koma section without losing anything: lines in the old
    /// section that aren't Koma's own are appended to the project's agent notes first. The file
    /// is backed up before it changes.
    pub fn refresh_agents_md(&self, project_uid: &str) -> KomaResult<AgentsMdPreview> {
        let preview = self.preview_agents_md(project_uid)?;
        let notes = (!preview.custom_lines.is_empty()).then(|| {
            let existing = self
                .require_project(project_uid)
                .ok()
                .and_then(|project| project.config.agent_notes)
                .unwrap_or_default();
            existing
                .lines()
                .filter(|line| !line.trim().is_empty())
                .map(str::to_string)
                .chain(preview.custom_lines.iter().cloned())
                .collect::<Vec<_>>()
                .join("\n")
        });
        self.write_agents_md(project_uid, notes)
    }

    /// Puts Koma's backup back as the project's `AGENTS.md`.
    pub fn restore_agents_md_backup(&self, project_uid: &str) -> KomaResult<AgentsMdPreview> {
        self.refuse_agent_files_in_dev()?;
        let project = self.require_project(project_uid)?;
        let backup = self
            .agents_md_backup_path(project_uid)
            .filter(|path| path.is_file())
            .ok_or_else(|| {
                KomaError::NotFound(format!("No AGENTS.md backup for '{}'", project.name))
            })?;
        restore_agents_md(Path::new(&project.path), &backup)?;
        self.preview_agents_md(project_uid)
    }

    /// Adds an `@AGENTS.md` import to the project's CLAUDE.md, so Claude Code reads Koma's section.
    pub fn link_claude_md(&self, project_uid: &str) -> KomaResult<AgentsMdPreview> {
        self.refuse_agent_files_in_dev()?;
        let project = self.require_project(project_uid)?;
        crate::agents_md::link_claude_md(Path::new(&project.path))?;
        self.preview_agents_md(project_uid)
    }

    /// The backup's path, for opening it.
    pub fn agents_md_backup_file(&self, project_uid: &str) -> KomaResult<PathBuf> {
        self.require_project(project_uid)?;
        self.agents_md_backup_path(project_uid)
            .filter(|path| path.is_file())
            .ok_or_else(|| KomaError::NotFound("No AGENTS.md backup yet".to_string()))
    }

    fn skill_home_dir(&self) -> KomaResult<PathBuf> {
        std::env::var_os("KOMA_SKILL_HOME")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .or_else(dirs::home_dir)
            .ok_or_else(|| KomaError::NotFound("Could not locate user home directory".to_string()))
    }

    fn skill_backup_root(&self) -> Option<PathBuf> {
        self.data_dir
            .as_ref()
            .map(|dir| dir.join("backups").join("skills"))
    }

    /// Inspects Koma's bundled skills (or one filtered skill) across managed global skill directories.
    pub fn bundled_skill_status(
        &self,
        skill_filter: Option<crate::skills::BundledSkillId>,
    ) -> KomaResult<crate::skills::BundledSkillOverview> {
        let home = self.skill_home_dir()?;
        let backups = self.skill_backup_root();
        let addenda = self.db.load_settings()?.skill_addenda;
        Ok(crate::skills::inspect_bundled_skills(
            &home,
            backups.as_deref(),
            &addenda,
            skill_filter,
        ))
    }

    /// Installs or updates one bundled skill (`Some(id)`) or the entire suite (`None`) for one target directory.
    pub fn install_bundled_skill(
        &self,
        target: crate::skills::SkillTargetId,
        skill_id: Option<crate::skills::BundledSkillId>,
    ) -> KomaResult<crate::skills::SkillTargetStatus> {
        self.refuse_skills_in_dev()?;
        let home = self.skill_home_dir()?;
        let backups = self.skill_backup_root();
        let addenda = self.db.load_settings()?.skill_addenda;
        crate::skills::install_bundled_skill(&home, backups.as_deref(), &addenda, target, skill_id)
    }

    /// Updates all already-installed outdated skill copies (never auto-installs missing ones).
    pub fn update_outdated_skills(
        &self,
        skill_filter: Option<crate::skills::BundledSkillId>,
    ) -> KomaResult<crate::skills::BundledSkillOverview> {
        self.refuse_skills_in_dev()?;
        let home = self.skill_home_dir()?;
        let backups = self.skill_backup_root();
        let addenda = self.db.load_settings()?.skill_addenda;
        Ok(crate::skills::update_outdated_skills(
            &home,
            backups.as_deref(),
            &addenda,
            skill_filter,
        ))
    }

    /// Restores one target's skill `SKILL.md` from Koma's saved backup.
    pub fn restore_skill_backup(
        &self,
        target: crate::skills::SkillTargetId,
        skill_id: crate::skills::BundledSkillId,
    ) -> KomaResult<crate::skills::SkillTargetStatus> {
        self.refuse_skills_in_dev()?;
        let home = self.skill_home_dir()?;
        let backups = self.skill_backup_root();
        let addenda = self.db.load_settings()?.skill_addenda;
        crate::skills::restore_skill_backup(&home, backups.as_deref(), &addenda, target, skill_id)
    }

    /// Returns the saved backup file path for one `(skill, target)`, for opening it.
    pub fn skill_backup_file(
        &self,
        target: crate::skills::SkillTargetId,
        skill_id: crate::skills::BundledSkillId,
    ) -> KomaResult<PathBuf> {
        let backups = self.skill_backup_root();
        crate::skills::skill_backup_file(backups.as_deref(), target, skill_id)
    }

    /// Adds or refreshes Koma's section in the project's `AGENTS.md` (created when missing). When
    /// `agent_notes` is given, it first becomes the project's agent notes (empty clears them), so
    /// lines found in the replaced section can be kept.
    pub fn write_agents_md(
        &self,
        project_uid: &str,
        agent_notes: Option<String>,
    ) -> KomaResult<AgentsMdPreview> {
        self.refuse_agent_files_in_dev()?;
        let mut project = self.require_project(project_uid)?;
        if let Some(notes) = agent_notes {
            let mut config = project.config.clone();
            let trimmed = notes.trim();
            config.agent_notes = (!trimmed.is_empty()).then(|| trimmed.to_string());
            self.update_project_config(project_uid, config)?;
            project = self.require_project(project_uid)?;
        }
        let backup = self.agents_md_backup_path(project_uid);
        let (global, known_global_lines) = self.agents_md_notes_for(&project.config)?;
        let preview = write_agents_md(
            Path::new(&project.path),
            AgentsMdNotes {
                global: global.as_deref(),
                project: project.config.agent_notes.as_deref(),
                known_global_lines: &known_global_lines,
            },
            backup.as_deref(),
        )?;
        Ok(self.with_backup(project_uid, preview))
    }

    /// Archives or restores a project. Archiving only hides it in the app and in "all projects"
    /// listings; its `.tasks/` folder is left untouched.
    pub fn set_project_archived(
        &self,
        project_uid: &str,
        archived: bool,
    ) -> KomaResult<ProjectSummary> {
        let project = self
            .db
            .find_project(project_uid)?
            .ok_or_else(|| KomaError::ProjectNotFound(project_uid.to_string()))?;
        let mut settings = self.db.load_settings()?;
        settings
            .archived_projects
            .retain(|uid| !uid.eq_ignore_ascii_case(&project.uid));
        if archived {
            settings.archived_projects.push(project.uid.clone());
        }
        self.db.save_settings(&settings)?;
        self.build_project_summary(&project)
    }

    fn archived_project_uids(&self) -> KomaResult<HashSet<String>> {
        Ok(self
            .db
            .load_settings()?
            .archived_projects
            .into_iter()
            .collect())
    }

    /// Lists all registered projects with open, review, triage, active, and divergence counts.
    pub fn list_projects_summary(&self) -> KomaResult<Vec<ProjectSummary>> {
        let projects = self.db.list_projects()?;
        let mut summaries = Vec::with_capacity(projects.len());
        for project in &projects {
            summaries.push(self.build_project_summary(project)?);
        }
        Ok(summaries)
    }

    /// Updates a project's configuration in SQLite and refreshes task status groups.
    pub fn update_project_config(
        &self,
        project_uid: &str,
        mut new_config: ProjectConfig,
    ) -> KomaResult<ProjectSummary> {
        let _guard = self.lock_io()?;
        regenerate_snapshot(&mut new_config, &self.db.load_settings()?.global_taxonomy);
        new_config.validate()?;

        let mut stored = self.require_project(project_uid)?;
        let previous_config = stored.config.clone();
        new_config.is_template = previous_config.is_template;
        if !new_config.is_template && new_config.prefix != previous_config.prefix {
            self.refuse_template_prefix(&new_config.prefix)?;
        }
        // Preserve monotonic next_id >= highest already issued.
        if new_config.next_id < stored.next_id {
            new_config.next_id = stored.next_id;
        }

        stored.name = new_config.name.clone();
        stored.prefix = new_config.prefix.clone();
        stored.next_id = new_config.next_id;
        stored.config = new_config.clone();
        stored.updated_at = now_rfc3339();
        self.db.upsert_project(&stored)?;
        cleanup_unused_imported_icons(
            self.data_dir(),
            &stored.uid,
            Path::new(&stored.path),
            &new_config,
        );

        // Tasks in a removed subproject are left without one.
        for row in self.db.list_project_tasks(&stored.uid)? {
            let Some(sub_id) = &row.task.subproject else {
                continue;
            };
            if previous_config.subproject(sub_id).is_some()
                && !new_config
                    .subprojects
                    .iter()
                    .any(|s| s.id.eq_ignore_ascii_case(sub_id))
            {
                let mut task = row.task.clone();
                task.subproject = None;
                task.updated_at = now_rfc3339();
                self.persist_task_mutation(&stored, &row, &task, row.status_group)?;
            }
        }

        // Refresh mirrored status_group for tasks if status mappings changed.
        for row in self.db.list_project_tasks(&stored.uid)? {
            let new_group = new_config
                .status_group_of(&row.task.status)
                .unwrap_or(row.status_group);
            if new_group != row.status_group {
                let json = canonical_task_json(&row.task)?;
                self.db.upsert_task(&UpsertTaskParams {
                    internal_uid: &row.internal_uid,
                    project_uid: &stored.uid,
                    status_group: new_group,
                    task: &row.task,
                    payload_json: &json,
                    db_hash: &row.db_hash,
                    last_synced_hash: row.last_synced_hash.as_deref(),
                    last_synced_branch: row.last_synced_branch.as_deref(),
                    disk_hash: row.disk_hash.as_deref(),
                    disk_path: row.disk_path.as_deref(),
                    sync_state: row.sync_state,
                })?;
            }
        }
        self.refresh_synced_tasks_in(&stored)?;

        self.build_project_summary(&stored)
    }

    /// Applies an atomic batch patch to a project (currently `subprojects`: add, update, remove).
    /// Validates every change before writing `.tasks/project.json`, task files, or SQLite.
    pub fn update_project(
        &self,
        project_uid: &str,
        input: UpdateProjectInput,
    ) -> KomaResult<UpdateProjectResult> {
        let _guard = self.lock_io()?;
        let mut stored = self.require_project(project_uid)?;
        let mut next_config = stored.config.clone();
        let project_tasks = self.db.list_project_tasks(&stored.uid)?;

        let mut added = Vec::new();
        let mut updated = Vec::new();
        let mut removed = Vec::new();
        let mut reassignments: Vec<(String, Option<String>)> = Vec::new();
        let mut templates_updated = 0_usize;

        let find_subproject_index = |subs: &[SubprojectDef], needle: &str| -> Option<usize> {
            let trimmed = needle.trim();
            subs.iter()
                .position(|s| s.id.eq_ignore_ascii_case(trimmed))
                .or_else(|| {
                    subs.iter()
                        .position(|s| s.name.eq_ignore_ascii_case(trimmed))
                })
        };

        let normalize_opt_text = |value: Option<String>| -> Option<String> {
            value
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };

        if let Some(patch) = input.subprojects {
            // 1. Adds.
            for entry in patch.add {
                let name = entry.name.trim().to_string();
                if name.is_empty() {
                    return Err(KomaError::Validation(
                        "Subproject name cannot be empty".to_string(),
                    ));
                }
                let id = match entry.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    Some(raw_id) => {
                        if raw_id.eq_ignore_ascii_case(SUBPROJECT_NONE) {
                            return Err(KomaError::Validation(format!(
                                "'{SUBPROJECT_NONE}' is reserved and cannot be a subproject id"
                            )));
                        }
                        if next_config
                            .subprojects
                            .iter()
                            .any(|s| s.id.eq_ignore_ascii_case(raw_id))
                        {
                            return Err(KomaError::Validation(format!(
                                "Duplicate subproject id: {raw_id}"
                            )));
                        }
                        raw_id.to_string()
                    }
                    None => subproject_id_from_name(&name, &next_config.subprojects),
                };
                next_config.subprojects.push(SubprojectDef {
                    id: id.clone(),
                    name,
                    folder: normalize_opt_text(entry.folder),
                    description: normalize_opt_text(entry.description),
                    icon: normalize_opt_text(entry.icon),
                    archived: false,
                });
                added.push(id);
            }

            // 2. Updates (subproject ID stays immutable).
            for entry in patch.update {
                let target = entry.id.trim();
                let Some(idx) = find_subproject_index(&next_config.subprojects, target) else {
                    return Err(KomaError::Validation(format!(
                        "Subproject '{target}' not found"
                    )));
                };
                let sub = &mut next_config.subprojects[idx];
                if let Some(raw_name) = entry.name {
                    let trimmed = raw_name.trim().to_string();
                    if trimmed.is_empty() {
                        return Err(KomaError::Validation(format!(
                            "Subproject '{}' name cannot be empty",
                            sub.id
                        )));
                    }
                    sub.name = trimmed;
                }
                if let Some(folder) = entry.folder {
                    sub.folder = normalize_opt_text(folder);
                }
                if let Some(description) = entry.description {
                    sub.description = normalize_opt_text(description);
                }
                if let Some(icon) = entry.icon {
                    sub.icon = normalize_opt_text(icon);
                }
                if let Some(archived) = entry.archived {
                    sub.archived = archived;
                }
                updated.push(sub.id.clone());
            }

            // 3. Removals (validated completely before building final list).
            let mut removed_indices = HashSet::new();
            let mut pending_removals = Vec::with_capacity(patch.remove.len());
            for entry in patch.remove {
                if entry.on_tasks.is_some() && entry.move_to.is_some() {
                    return Err(KomaError::Validation(format!(
                        "Pass at most one of on_tasks or move_to when removing subproject '{}'",
                        entry.id
                    )));
                }
                let target = entry.id.trim();
                let Some(idx) = find_subproject_index(&next_config.subprojects, target) else {
                    return Err(KomaError::Validation(format!(
                        "Subproject '{target}' not found"
                    )));
                };
                if !removed_indices.insert(idx) {
                    return Err(KomaError::Validation(format!(
                        "Subproject '{}' is listed for removal more than once",
                        next_config.subprojects[idx].id
                    )));
                }
                pending_removals.push((
                    next_config.subprojects[idx].id.clone(),
                    entry.on_tasks,
                    entry.move_to,
                ));
            }

            let remaining_subs: Vec<SubprojectDef> = next_config
                .subprojects
                .iter()
                .enumerate()
                .filter(|(idx, _)| !removed_indices.contains(idx))
                .map(|(_, sub)| sub.clone())
                .collect();

            for (old_id, on_tasks, move_to) in pending_removals {
                let matching_count = project_tasks
                    .iter()
                    .filter(|row| {
                        row.task
                            .subproject
                            .as_deref()
                            .is_some_and(|s| s.eq_ignore_ascii_case(&old_id))
                    })
                    .count();

                let destination = if let Some(raw_dest) = move_to {
                    let dest_trimmed = raw_dest.trim();
                    if dest_trimmed.is_empty() {
                        return Err(KomaError::Validation(format!(
                            "move_to cannot be empty when removing subproject '{old_id}'"
                        )));
                    }
                    let Some(dest_idx) = find_subproject_index(&remaining_subs, dest_trimmed)
                    else {
                        return Err(KomaError::Validation(format!(
                            "Destination subproject '{dest_trimmed}' not found (or also being removed)"
                        )));
                    };
                    Some(remaining_subs[dest_idx].id.clone())
                } else if on_tasks == Some(SubprojectTaskHandling::Clear) || matching_count == 0 {
                    None
                } else {
                    return Err(KomaError::Validation(format!(
                        "Subproject '{old_id}' still has {matching_count} task(s). Pass on_tasks='clear' or move_to='<subproject>' to remove it."
                    )));
                };

                removed.push(old_id.clone());
                reassignments.push((old_id, destination));
            }

            next_config.subprojects = remaining_subs;

            // 4. Update matching template default_subproject references.
            for template in &mut next_config.templates {
                if let Some(default_sub) = template.default_subproject.as_deref()
                    && let Some((_, replacement)) = reassignments
                        .iter()
                        .find(|(old_id, _)| old_id.eq_ignore_ascii_case(default_sub))
                {
                    template.default_subproject = replacement.clone();
                    templates_updated += 1;
                }
            }
        }

        // Validate completely before touching disk or SQLite.
        regenerate_snapshot(&mut next_config, &self.db.load_settings()?.global_taxonomy);
        next_config.validate()?;

        let mut tasks_updated = 0_usize;
        let has_changes = !added.is_empty()
            || !updated.is_empty()
            || !removed.is_empty()
            || templates_updated > 0;
        if has_changes {
            stored.config = next_config.clone();
            stored.updated_at = now_rfc3339();
            self.db.upsert_project(&stored)?;
            cleanup_unused_imported_icons(
                self.data_dir(),
                &stored.uid,
                Path::new(&stored.path),
                &next_config,
            );

            if !reassignments.is_empty() {
                let now = now_rfc3339();
                for row in &project_tasks {
                    let Some(current_sub) = row.task.subproject.as_deref() else {
                        continue;
                    };
                    if let Some((_, replacement)) = reassignments
                        .iter()
                        .find(|(old_id, _)| old_id.eq_ignore_ascii_case(current_sub))
                    {
                        let mut task = row.task.clone();
                        task.subproject = replacement.clone();
                        task.updated_at = now.clone();
                        self.persist_task_mutation(&stored, row, &task, row.status_group)?;
                        tasks_updated += 1;
                    }
                }
            }
        }

        Ok(UpdateProjectResult {
            project_uid: stored.uid,
            project_name: stored.name,
            project_prefix: stored.prefix,
            subprojects: next_config.subprojects,
            added,
            updated,
            removed,
            tasks_updated,
            templates_updated,
        })
    }

    /// Counts tasks and `.tasks/files/<ID>/` folders affected by deleting a subproject.
    pub fn preview_delete_subproject(
        &self,
        project_uid: &str,
        subproject_id: &str,
    ) -> KomaResult<SubprojectDeletePreview> {
        let stored = self.require_project(project_uid)?;
        let needle = subproject_id.trim();
        let sub = stored
            .config
            .subprojects
            .iter()
            .find(|s| s.id.eq_ignore_ascii_case(needle))
            .or_else(|| {
                stored
                    .config
                    .subprojects
                    .iter()
                    .find(|s| s.name.eq_ignore_ascii_case(needle))
            })
            .ok_or_else(|| KomaError::NotFound(format!("Subproject '{needle}' not found")))?;

        let project_root = Path::new(&stored.path);
        let project_tasks = self.db.list_project_tasks(&stored.uid)?;
        let mut total_tasks = 0_u32;
        let mut open_tasks = 0_u32;
        let mut parked_tasks = 0_u32;
        let mut done_tasks = 0_u32;
        let mut non_done_files_count = 0_u32;
        let mut done_files_count = 0_u32;

        for row in project_tasks {
            if !row
                .task
                .subproject
                .as_deref()
                .is_some_and(|s| s.eq_ignore_ascii_case(&sub.id))
            {
                continue;
            }
            total_tasks += 1;
            let has_files_dir = crate::task_files::owned_task_files_dir(
                self.data_dir(),
                &stored.uid,
                project_root,
                &row.task.id,
            )
            .is_dir()
                || crate::task_files::legacy_task_files_dir(project_root, &row.task.id).is_dir();
            match row.status_group {
                StatusGroup::Done => {
                    done_tasks += 1;
                    if has_files_dir {
                        done_files_count += 1;
                    }
                }
                StatusGroup::Parked => {
                    parked_tasks += 1;
                    if has_files_dir {
                        non_done_files_count += 1;
                    }
                }
                StatusGroup::Triage
                | StatusGroup::Pending
                | StatusGroup::Active
                | StatusGroup::Review => {
                    open_tasks += 1;
                    if has_files_dir {
                        non_done_files_count += 1;
                    }
                }
            }
        }

        Ok(SubprojectDeletePreview {
            subproject_id: sub.id.clone(),
            total_tasks,
            open_tasks,
            parked_tasks,
            done_tasks,
            non_done_files_count,
            done_files_count,
        })
    }

    /// Deletes a subproject (UI & CLI only), clearing, moving, or deleting its tasks while
    /// never touching the subproject's source folder on disk.
    pub fn delete_subproject(
        &self,
        project_uid: &str,
        input: DeleteSubprojectInput,
    ) -> KomaResult<DeleteSubprojectResult> {
        let _guard = self.lock_io()?;
        let mut stored = self.require_project(project_uid)?;
        let mut next_config = stored.config.clone();
        let needle = input.subproject_id.trim();
        let Some(target_idx) = next_config
            .subprojects
            .iter()
            .position(|s| s.id.eq_ignore_ascii_case(needle))
            .or_else(|| {
                next_config
                    .subprojects
                    .iter()
                    .position(|s| s.name.eq_ignore_ascii_case(needle))
            })
        else {
            return Err(KomaError::NotFound(format!(
                "Subproject '{needle}' not found"
            )));
        };
        let removed_subproject_id = next_config.subprojects[target_idx].id.clone();

        let remaining_subs: Vec<SubprojectDef> = next_config
            .subprojects
            .iter()
            .enumerate()
            .filter(|(idx, _)| *idx != target_idx)
            .map(|(_, sub)| sub.clone())
            .collect();

        let template_replacement = match &input.tasks {
            DeleteSubprojectTasks::Clear => None,
            DeleteSubprojectTasks::Move { target } => {
                let dest_trimmed = target.trim();
                if dest_trimmed.is_empty() {
                    return Err(KomaError::Validation(format!(
                        "Destination subproject cannot be empty when deleting '{removed_subproject_id}'"
                    )));
                }
                let Some(dest) = remaining_subs
                    .iter()
                    .find(|s| s.id.eq_ignore_ascii_case(dest_trimmed))
                    .or_else(|| {
                        remaining_subs
                            .iter()
                            .find(|s| s.name.eq_ignore_ascii_case(dest_trimmed))
                    })
                else {
                    return Err(KomaError::Validation(format!(
                        "Destination subproject '{dest_trimmed}' not found"
                    )));
                };
                Some(dest.id.clone())
            }
            DeleteSubprojectTasks::Delete { .. } => None,
        };

        next_config.subprojects = remaining_subs;
        let mut templates_updated = 0_u32;
        for template in &mut next_config.templates {
            if let Some(default_sub) = template.default_subproject.as_deref()
                && default_sub.eq_ignore_ascii_case(&removed_subproject_id)
            {
                template.default_subproject = template_replacement.clone();
                templates_updated += 1;
            }
        }

        // Validate completely before touching disk or SQLite.
        regenerate_snapshot(&mut next_config, &self.db.load_settings()?.global_taxonomy);
        next_config.validate()?;

        let project_tasks = self.db.list_project_tasks(&stored.uid)?;

        stored.config = next_config.clone();
        stored.updated_at = now_rfc3339();
        self.db.upsert_project(&stored)?;
        cleanup_unused_imported_icons(
            self.data_dir(),
            &stored.uid,
            Path::new(&stored.path),
            &next_config,
        );

        let mut tasks_reassigned = 0_u32;
        let mut tasks_deleted = 0_u32;
        let mut task_files_deleted = 0_u32;
        let now = now_rfc3339();

        for row in &project_tasks {
            if !row
                .task
                .subproject
                .as_deref()
                .is_some_and(|s| s.eq_ignore_ascii_case(&removed_subproject_id))
            {
                continue;
            }
            match &input.tasks {
                DeleteSubprojectTasks::Clear => {
                    let mut task = row.task.clone();
                    task.subproject = None;
                    task.updated_at = now.clone();
                    self.persist_task_mutation(&stored, row, &task, row.status_group)?;
                    tasks_reassigned += 1;
                }
                DeleteSubprojectTasks::Move { .. } => {
                    let mut task = row.task.clone();
                    task.subproject = template_replacement.clone();
                    task.updated_at = now.clone();
                    self.persist_task_mutation(&stored, row, &task, row.status_group)?;
                    tasks_reassigned += 1;
                }
                DeleteSubprojectTasks::Delete {
                    include_done,
                    delete_files,
                } => {
                    if row.status_group == StatusGroup::Done && !*include_done {
                        let mut task = row.task.clone();
                        task.subproject = None;
                        task.updated_at = now.clone();
                        self.persist_task_mutation(&stored, row, &task, row.status_group)?;
                        tasks_reassigned += 1;
                    } else {
                        let removed_dir = self.delete_task_locked(&stored, row, *delete_files)?;
                        tasks_deleted += 1;
                        if removed_dir {
                            task_files_deleted += 1;
                        }
                    }
                }
            }
        }

        let project = self.build_project_summary(&stored)?;
        Ok(DeleteSubprojectResult {
            project,
            removed_subproject_id,
            tasks_reassigned,
            tasks_deleted,
            task_files_deleted,
            templates_updated,
        })
    }

    /// Resolves a project by explicit selector, upward `.koma` UUID tracker scan (auto-relinking moved
    /// project roots), legacy `.tasks/project.json` import, or longest registered local path prefix.
    pub fn resolve_project_for_cwd(
        &self,
        cwd: &Path,
        explicit_selector: Option<&str>,
    ) -> KomaResult<StoredProject> {
        if let Some(selector) = explicit_selector {
            let stored = self
                .db
                .find_project(selector)?
                .filter(|project| !project.config.is_template)
                .ok_or_else(|| {
                    KomaError::ProjectNotFound(format!("No project matching '{selector}'"))
                })?;
            return Ok(self.hydrate_local_project_path(stored));
        }

        for ancestor in cwd.ancestors() {
            if let Some(tracker) = crate::tracker::read_project_tracker(ancestor)
                && let Some(stored) = self.db.find_project(&tracker.uid)?
                && self.check_sandbox(ancestor).is_ok()
            {
                let canon = canonicalize_root(ancestor);
                let canon_str = canon.to_string_lossy().to_string();
                let hydrated = self.hydrate_local_project_path(stored);
                if crate::watcher::normalize_path_key(Path::new(&hydrated.path))
                    != crate::watcher::normalize_path_key(&canon)
                {
                    self.save_local_project_path_override(&hydrated.uid, &canon_str);
                    let _ = self.db.update_project_path(&hydrated.uid, &canon_str);
                }
                return self.require_project(&hydrated.uid);
            }

            let tasks_dir = ancestor.join(TASKS_DIR_NAME);
            if project_config_path(&tasks_dir).is_file() && self.check_sandbox(ancestor).is_ok() {
                return self.import_or_register_legacy_project_folder(ancestor, false);
            }
        }

        let norm_cwd = crate::watcher::normalize_path_key(cwd);
        let mut best: Option<(usize, StoredProject)> = None;
        for proj in self.db.list_projects()? {
            let hydrated = self.hydrate_local_project_path(proj);
            let norm_proj = crate::watcher::normalize_path_key(Path::new(&hydrated.path));
            if norm_cwd.starts_with(&norm_proj) {
                let len = norm_proj.len();
                if best.as_ref().is_none_or(|(best_len, _)| len > *best_len) {
                    best = Some((len, hydrated));
                }
            }
        }

        best.map(|(_, p)| p).ok_or_else(|| {
            KomaError::ProjectNotFound(format!(
                "No tracked Koma project found for directory {}",
                cwd.display()
            ))
        })
    }

    /// Lists templates in the user's order: global templates first, with a project template of
    /// the same ID taking the global one's place, then the project's own templates.
    pub fn list_templates(&self, project_uid: Option<&str>) -> KomaResult<Vec<Template>> {
        let settings = self.db.load_settings()?;
        let project_templates = match project_uid {
            Some(uid) => self.require_project(uid)?.config.templates,
            None => Vec::new(),
        };
        let mut overrides: HashMap<String, Template> = project_templates
            .iter()
            .map(|tmpl| (tmpl.id.to_ascii_lowercase(), tmpl.clone()))
            .collect();
        let mut out: Vec<Template> = settings
            .global_templates
            .into_iter()
            .map(|tmpl| {
                overrides
                    .remove(&tmpl.id.to_ascii_lowercase())
                    .unwrap_or(tmpl)
            })
            .collect();
        out.extend(
            project_templates
                .into_iter()
                .filter(|tmpl| overrides.contains_key(&tmpl.id.to_ascii_lowercase())),
        );
        Ok(out)
    }

    /// Inserts or updates a global template in `AppSettings`.
    pub fn upsert_global_template(&self, template: Template) -> KomaResult<Vec<Template>> {
        if let Some(prio) = template.default_priority {
            validate_priority(prio)?;
        }
        let mut settings = self.db.load_settings()?;
        if let Some(existing) = settings
            .global_templates
            .iter_mut()
            .find(|t| t.id.eq_ignore_ascii_case(&template.id))
        {
            *existing = template;
        } else {
            settings.global_templates.push(template);
        }
        self.db.save_settings(&settings)?;
        Ok(settings.global_templates)
    }

    /// Deletes a global template by ID.
    pub fn delete_global_template(&self, template_id: &str) -> KomaResult<bool> {
        let mut settings = self.db.load_settings()?;
        let before = settings.global_templates.len();
        settings
            .global_templates
            .retain(|t| !t.id.eq_ignore_ascii_case(template_id));
        if settings.global_templates.len() != before {
            if settings
                .follow_up_template
                .as_deref()
                .is_some_and(|f| f.eq_ignore_ascii_case(template_id))
            {
                settings.follow_up_template = None;
            }
            self.db.save_settings(&settings)?;
            return Ok(true);
        }
        Ok(false)
    }

    /// Inserts or updates a project-specific template inside `.tasks/project.json`.
    pub fn upsert_project_template(
        &self,
        project_uid: &str,
        template: Template,
    ) -> KomaResult<ProjectSummary> {
        if let Some(prio) = template.default_priority {
            validate_priority(prio)?;
        }
        let mut config = self.require_project(project_uid)?.config;
        if let Some(existing) = config
            .templates
            .iter_mut()
            .find(|t| t.id.eq_ignore_ascii_case(&template.id))
        {
            *existing = template;
        } else {
            config.templates.push(template);
        }
        self.update_project_config(project_uid, config)
    }

    /// Deletes a project-specific template from `.tasks/project.json`.
    pub fn delete_project_template(
        &self,
        project_uid: &str,
        template_id: &str,
    ) -> KomaResult<ProjectSummary> {
        let mut config = self.require_project(project_uid)?.config;
        config
            .templates
            .retain(|t| !t.id.eq_ignore_ascii_case(template_id));
        if config
            .default_template
            .as_deref()
            .is_some_and(|d| d.eq_ignore_ascii_case(template_id))
        {
            config.default_template = None;
        }
        if config
            .follow_up_template
            .as_deref()
            .is_some_and(|f| f.eq_ignore_ascii_case(template_id))
        {
            config.follow_up_template = None;
        }
        self.update_project_config(project_uid, config)
    }

    /// Creates a task, applies template defaults, allocates `ID-###` inside a cross-process
    /// `BEGIN IMMEDIATE` transaction, and persists atomically to SQLite.
    pub fn create_task(&self, input: CreateTaskInput) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let project = self.require_project(&input.project_uid)?;
        let config = project.config.clone();

        let settings = self.db.load_settings()?;
        let explicit_template = input
            .template_id
            .as_deref()
            .map(str::trim)
            .filter(|id| !id.is_empty());
        let explicit_type = input
            .task_type
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(|raw| resolve_type_id(&config, raw))
            .transpose()?;

        let template = if let Some(template_id) = explicit_template {
            self.resolve_template(&config, Some(template_id))?
        } else if let Some(ref resolved_type) = explicit_type {
            match resolve_template_for_type(&config, &settings, resolved_type) {
                Some(tmpl) => Some(tmpl),
                None => {
                    let fallback_id = config
                        .default_template
                        .as_deref()
                        .or(settings.default_template.as_deref());
                    self.resolve_template(&config, fallback_id)?
                        .filter(|tmpl| !template_conflicts_with_type(tmpl, resolved_type))
                }
            }
        } else {
            let fallback_id = config
                .default_template
                .as_deref()
                .or(settings.default_template.as_deref());
            self.resolve_template(&config, fallback_id)?
        };

        let mut title = input.title.trim().to_string();
        if let Some(tmpl) = &template
            && let Some(prefix) = &tmpl.title_prefix
            && !prefix.is_empty()
            && !title.starts_with(prefix)
        {
            title = format!("{prefix}{title}");
        }
        if title.is_empty() {
            return Err(KomaError::Validation(
                "Task title cannot be empty".to_string(),
            ));
        }

        let mut description = input.description.unwrap_or_else(|| {
            template
                .as_ref()
                .map(|t| t.body.clone())
                .unwrap_or_default()
        });
        if template
            .as_ref()
            .is_some_and(|t| t.discard_untouched_body && description.trim() == t.body.trim())
        {
            description.clear();
        }
        if let Some(tmpl) = &template {
            description = template_structure::drop_empty_sections(tmpl, &description);
        }
        let template_ref = template.as_ref().map(|t| t.id.clone());
        let template_checks = template
            .as_ref()
            .map(|t| t.checks.clone())
            .unwrap_or_default();

        let (fallback_status, fallback_type) = crate::model::new_task_defaults(&config, &settings);
        let raw_type = explicit_type
            .or_else(|| template.as_ref().and_then(|t| t.default_type.clone()))
            .unwrap_or(fallback_type);
        let task_type = resolve_type_id(&config, &raw_type)?;

        let raw_status = input
            .status
            .or_else(|| template.as_ref().and_then(|t| t.default_status.clone()))
            .unwrap_or(fallback_status);
        let (status, status_group) = resolve_status_def(&config, &raw_status)?;

        let priority = input
            .priority
            .or_else(|| template.as_ref().and_then(|t| t.default_priority))
            .unwrap_or(DEFAULT_PRIORITY);
        validate_priority(priority)?;

        let subproject = match input
            .subproject
            .or_else(|| template.as_ref().and_then(|t| t.default_subproject.clone()))
        {
            Some(raw) if !raw.trim().is_empty() => Some(resolve_subproject_id(&config, &raw)?),
            _ => None,
        };

        let labels = normalize_labels(
            input
                .labels
                .unwrap_or_else(|| template.map(|t| t.default_labels).unwrap_or_default()),
        );

        let (_next_num, task_id) = self.db.allocate_next_task_number(&project.uid)?;
        let max_order = self.db.max_column_order(&project.uid, &status)?;
        let order = append_order(max_order);
        let now = now_rfc3339();
        let closed_at = (status_group == StatusGroup::Done).then(|| now.clone());
        let created_done_version = (status_group == StatusGroup::Done)
            .then(|| crate::changelog::project_version(Path::new(&project.path), &config))
            .flatten();

        let task = Task {
            schema_version: crate::model::CURRENT_SCHEMA_VERSION,
            id: task_id.clone(),
            aliases: Vec::new(),
            title,
            description,
            task_type,
            status,
            priority,
            labels,
            order,
            parent: input.parent.filter(|p| !p.trim().is_empty()),
            blocked_by: input.blocked_by.unwrap_or_default(),
            related: input.related.unwrap_or_default(),
            comments: Vec::new(),
            effort: input.effort,
            template: template_ref,
            subproject,
            synced: None,
            notes: None,
            from_template: None,
            files: Vec::new(),
            github: None,
            github_comments: Vec::new(),
            not_duplicates: Vec::new(),
            created_version: crate::changelog::project_version(Path::new(&project.path), &config),
            done_version: created_done_version,
            review_since: (status_group == StatusGroup::Review).then(|| now.clone()),
            changelog_entry: input
                .changelog_entry
                .map(|entry| entry.trim().to_string())
                .filter(|entry| !entry.is_empty()),
            changelog_icon: match input.changelog_icon {
                Some(raw) => crate::model::normalize_changelog_icon(&raw)?,
                None => None,
            },
            include_in_changelog: input.include_in_changelog.unwrap_or(true),
            created_at: now.clone(),
            updated_at: now.clone(),
            closed_at,
        };
        task.validate()?;

        let branch = read_current_branch(Path::new(&project.path));
        if branch != project.last_branch {
            let _ = self
                .db
                .update_project_branch(&project.uid, branch.as_deref());
        }

        let internal_uid = Uuid::new_v4().to_string();
        let json = canonical_task_json(&task)?;
        let hash = hash_bytes(json.as_bytes());
        self.db.upsert_task(&UpsertTaskParams {
            internal_uid: &internal_uid,
            project_uid: &project.uid,
            status_group,
            task: &task,
            payload_json: &json,
            db_hash: &hash,
            last_synced_hash: Some(&hash),
            last_synced_branch: branch.as_deref(),
            disk_hash: None,
            disk_path: None,
            sync_state: SyncState::Synced,
        })?;

        for check_template_id in &template_checks {
            // A template may name one that this project can't use, or that is gone.
            if self
                .find_check_template(&project.uid, check_template_id)?
                .is_some()
            {
                self.create_check(
                    &project.uid,
                    CreateCheckInput {
                        template: Some(check_template_id.clone()),
                        tasks: Some(vec![task.id.clone()]),
                        ..Default::default()
                    },
                )?;
            }
        }

        self.get_task(&task.id, Some(&project.uid))
    }

    /// Looks up a task by ID or historical alias, optionally scoped to `project_uid`.
    pub fn get_task(&self, id_or_alias: &str, project_uid: Option<&str>) -> KomaResult<TaskRecord> {
        self.db
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .map(StoredTask::into_record)
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))
    }

    /// Returns task details plus resolved `@ID-###` mention previews and blocker previews.
    pub fn get_task_detail(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<TaskDetail> {
        let record = self.get_task(id_or_alias, project_uid)?;

        let mut mention_ids = extract_mentions(&record.task.description);
        let notes = record.task.notes.iter();
        for text in notes.chain(record.task.comments.iter().map(|comment| &comment.body)) {
            for mentioned in extract_mentions(text) {
                if !mention_ids
                    .iter()
                    .any(|m| m.eq_ignore_ascii_case(&mentioned))
                {
                    mention_ids.push(mentioned);
                }
            }
        }

        let mut mentions = Vec::new();
        for mention_id in mention_ids {
            if let Ok(Some(target)) = self.find_linked_task(&mention_id, &record.project_uid) {
                mentions.push(self.build_preview(&target)?);
            }
        }

        let mut blockers = Vec::new();
        for blocker_id in &record.task.blocked_by {
            if let Ok(Some(target)) = self.find_linked_task(blocker_id, &record.project_uid) {
                blockers.push(self.build_preview(&target)?);
            }
        }

        let subproject = match &record.task.subproject {
            Some(sub_id) => self
                .require_project(&record.project_uid)
                .ok()
                .and_then(|project| project.config.subproject(sub_id).cloned()),
            None => None,
        };

        let files = self.resolve_task_files(&record)?;
        let checks = self.task_checks(&record)?;
        let record = if files
            .iter()
            .zip(&record.task.files)
            .any(|(resolved, stored)| resolved.path != stored.path)
        {
            self.get_task(&record.task.id, Some(&record.project_uid))?
        } else {
            record
        };

        Ok(TaskDetail {
            record,
            mentions,
            blockers,
            subproject,
            checks,
            files,
        })
    }

    /// Tasks matching `filter` in every project and every project template.
    fn list_tasks_and_template_tasks(&self, filter: &TaskFilter) -> KomaResult<Vec<TaskRecord>> {
        let mut found = self.list_tasks(filter.clone())?;
        for template in self.db.list_template_projects()? {
            found.extend(self.list_tasks(TaskFilter {
                project_uid: Some(template.uid),
                ..filter.clone()
            })?);
        }
        Ok(found)
    }

    /// Queries tasks matching `filter` using SQLite and FTS5.
    /// Without a project filter, archived projects are left out.
    pub fn list_tasks(&self, mut filter: TaskFilter) -> KomaResult<Vec<TaskRecord>> {
        if let Some(ref uid) = filter.project_uid
            && let Some(project) = self.db.find_project(uid)?
        {
            if let Some(ref status) = filter.status
                && let Ok((id, _)) = resolve_status_def(&project.config, status)
            {
                filter.status = Some(id);
            }
            if let Some(ref task_type) = filter.task_type
                && let Ok(id) = resolve_type_id(&project.config, task_type)
            {
                filter.task_type = Some(id);
            }
        }
        let archived = if filter.project_uid.is_none() {
            self.archived_project_uids()?
        } else {
            HashSet::new()
        };
        if archived.is_empty() {
            let rows = self.db.query_tasks(&filter)?;
            return Ok(rows.into_iter().map(StoredTask::into_record).collect());
        }
        let limit = filter.limit;
        let unlimited = TaskFilter {
            limit: None,
            ..filter
        };
        let mut records: Vec<TaskRecord> = self
            .db
            .query_tasks(&unlimited)?
            .into_iter()
            .filter(|row| !archived.contains(&row.project_uid))
            .map(StoredTask::into_record)
            .collect();
        if let Some(max) = limit {
            records.truncate(max as usize);
        }
        Ok(records)
    }

    /// Returns unblocked tasks in `triage` or `pending` semantic groups sorted by highest priority first.
    /// Concerns and ongoing tasks are left out.
    pub fn ready_tasks(
        &self,
        project_uid: Option<&str>,
        limit: Option<u32>,
    ) -> KomaResult<Vec<TaskRecord>> {
        self.ready_tasks_with_effort(project_uid, None, limit)
    }

    /// Like `ready_tasks`, keeping only the given effort sizes (`none` for unestimated tasks).
    pub fn ready_tasks_with_effort(
        &self,
        project_uid: Option<&str>,
        effort: Option<Vec<String>>,
        limit: Option<u32>,
    ) -> KomaResult<Vec<TaskRecord>> {
        let filter = TaskFilter {
            project_uid: project_uid.map(ToString::to_string),
            include_archived: Some(false),
            effort,
            ..Default::default()
        };
        let candidates = self.db.query_tasks(&filter)?;
        let archived = if project_uid.is_none() {
            self.archived_project_uids()?
        } else {
            HashSet::new()
        };
        let mut ready = Vec::new();

        for row in candidates {
            if archived.contains(&row.project_uid) {
                continue;
            }
            if !matches!(row.status_group, StatusGroup::Triage | StatusGroup::Pending) {
                continue;
            }
            if row
                .task
                .task_type
                .eq_ignore_ascii_case(crate::model::CONCERN_TYPE_ID)
            {
                continue;
            }
            if is_ongoing(&row.task) {
                continue;
            }
            if !self.has_unresolved_blocker(&row)? {
                ready.push(row.into_record());
            }
        }

        if let Some(max) = limit {
            ready.truncate(max as usize);
        }
        Ok(ready)
    }

    /// Applies partial field updates to a task and persists atomically to `.tasks/` and SQLite.
    pub fn update_task(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        input: UpdateTaskInput,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let row = self
            .db
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
        let project = self.require_project(&row.project_uid)?;

        let mut task = row.task.clone();
        let mut status_group = row.status_group;
        let now = now_rfc3339();

        if let Some(title) = input.title {
            task.title = title.trim().to_string();
        }
        let mut type_changed = false;
        if let Some(task_type) = input.task_type {
            let resolved_type = resolve_type_id(&project.config, &task_type)?;
            if !resolved_type.eq_ignore_ascii_case(&task.task_type) {
                task.task_type = resolved_type;
                type_changed = true;
            }
        }
        if type_changed {
            let settings = self.db.load_settings()?;
            task.template = resolve_template_for_type(&project.config, &settings, &task.task_type)
                .map(|t| t.id);
        } else if let Some(stored) =
            self.resolve_template(&project.config, task.template.as_deref())?
            && template_conflicts_with_type(&stored, &task.task_type)
        {
            let settings = self.db.load_settings()?;
            task.template = resolve_template_for_type(&project.config, &settings, &task.task_type)
                .map(|t| t.id);
        }
        if let Some(description) = input.description {
            task.description =
                match self.resolve_template(&project.config, task.template.as_deref())? {
                    Some(tmpl) => template_structure::drop_empty_sections(&tmpl, &description),
                    None => description,
                };
        }
        if let Some(status) = input.status {
            let (resolved_id, resolved_group) = resolve_status_def(&project.config, &status)?;
            task.status = resolved_id;
            status_group = resolved_group;
            stamp_review_entry(&mut task, row.status_group, resolved_group, &now);
            match (
                row.status_group == StatusGroup::Done,
                resolved_group == StatusGroup::Done,
            ) {
                (false, true) => {
                    task.closed_at = Some(now.clone());
                    task.done_version = crate::changelog::project_version(
                        Path::new(&project.path),
                        &project.config,
                    );
                }
                (true, false) => {
                    task.closed_at = None;
                    task.done_version = None;
                }
                _ => {}
            }
        }
        if let Some(entry) = input.changelog_entry {
            task.changelog_entry = entry
                .map(|e| e.trim().to_string())
                .filter(|e| !e.is_empty());
        }
        if let Some(icon_opt) = input.changelog_icon {
            task.changelog_icon = match icon_opt {
                Some(raw) => crate::model::normalize_changelog_icon(&raw)?,
                None => None,
            };
        }
        if let Some(include_in_changelog) = input.include_in_changelog {
            task.include_in_changelog = include_in_changelog;
        }
        if let Some(priority) = input.priority {
            validate_priority(priority)?;
            task.priority = priority;
        }
        let has_label_edits = input.add_labels.is_some() || input.remove_labels.is_some();
        if input.labels.is_some() && has_label_edits {
            return Err(KomaError::Validation(
                "Pass either labels or add_labels/remove_labels, not both".to_string(),
            ));
        }
        if let Some(labels) = input.labels {
            task.labels = normalize_labels(labels);
        }
        if has_label_edits {
            task.labels = apply_label_edits(
                &task.labels,
                input.add_labels.unwrap_or_default(),
                input.remove_labels.unwrap_or_default(),
            );
        }
        if let Some(parent_opt) = input.parent {
            task.parent = parent_opt.filter(|p| !p.trim().is_empty());
        }
        if let Some(related) = input.related {
            task.related = related;
        }
        if let Some(blocked_by) = input.blocked_by {
            task.blocked_by = blocked_by;
        }
        if let Some(effort) = input.effort {
            task.effort = effort;
        }
        if let Some(subproject) = input.subproject {
            task.subproject = match subproject {
                Some(raw) if !raw.trim().is_empty() => {
                    Some(resolve_subproject_id(&project.config, &raw)?)
                }
                _ => None,
            };
        }
        if let Some(notes) = input.notes {
            let notes = crate::synced_tasks::clean_notes(notes);
            if notes.is_some() && task.synced.is_none() {
                return Err(KomaError::Validation(format!(
                    "{} isn't a synced task, so it has no notes of its own: use its description",
                    task.id
                )));
            }
            task.notes = notes;
        }
        self.check_shared_fields(&project.config, &row.task, &task)?;
        task.updated_at = now;
        task.validate()?;

        self.persist_task_mutation(&project, &row, &task, status_group)?;
        self.get_task(&task.id, Some(&project.uid))
    }

    /// Reorders or moves a card into `target_status` using fractional ranks, modifying only 1 file unless rebalancing is required.
    pub fn reorder_task(&self, input: ReorderTaskInput) -> KomaResult<Vec<TaskRecord>> {
        let _guard = self.lock_io()?;
        let project = self.require_project(&input.project_uid)?;
        let (target_status, target_group) =
            resolve_status_def(&project.config, &input.target_status)?;

        let row = self
            .db
            .find_task_by_id_or_alias(&input.task_id, Some(&project.uid))?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{}' not found", input.task_id)))?;

        let computed_order = match (input.prev_order, input.next_order) {
            (Some(prev), Some(next)) => between_order(prev, next),
            (None, Some(next)) => prepend_order(next),
            (Some(prev), None) => Some(append_order(Some(prev))),
            (None, None) => {
                let max = self.db.max_column_order(&project.uid, &target_status)?;
                Some(append_order(max))
            }
        };

        let now = now_rfc3339();
        if let Some(new_order) = computed_order {
            let mut task = row.task.clone();
            task.status = target_status.clone();
            task.order = new_order;
            stamp_review_entry(&mut task, row.status_group, target_group, &now);
            match (
                row.status_group == StatusGroup::Done,
                target_group == StatusGroup::Done,
            ) {
                (false, true) => {
                    task.closed_at = Some(now.clone());
                    task.done_version = crate::changelog::project_version(
                        Path::new(&project.path),
                        &project.config,
                    );
                }
                (true, false) => {
                    task.closed_at = None;
                    task.done_version = None;
                }
                _ => {}
            }
            task.updated_at = now;
            self.persist_task_mutation(&project, &row, &task, target_group)?;
        } else {
            // Fractional gap exhausted (< 1e-6): rebalance target column deterministically.
            let mut column_rows = self.db.list_column_tasks(&project.uid, &target_status)?;
            column_rows.retain(|r| r.internal_uid != row.internal_uid);

            let insert_idx = if let Some(prev) = input.prev_order {
                column_rows
                    .iter()
                    .position(|r| r.task.order > prev)
                    .unwrap_or(column_rows.len())
            } else {
                0
            };

            let mut moved_row = row.clone();
            moved_row.task.status = target_status.clone();
            stamp_review_entry(
                &mut moved_row.task,
                moved_row.status_group,
                target_group,
                &now,
            );
            match (
                moved_row.status_group == StatusGroup::Done,
                target_group == StatusGroup::Done,
            ) {
                (false, true) => {
                    moved_row.task.closed_at = Some(now.clone());
                    moved_row.task.done_version = crate::changelog::project_version(
                        Path::new(&project.path),
                        &project.config,
                    );
                }
                (true, false) => {
                    moved_row.task.closed_at = None;
                    moved_row.task.done_version = None;
                }
                _ => {}
            }
            moved_row.status_group = target_group;
            column_rows.insert(insert_idx, moved_row);

            let fresh_orders = rebalance_orders(column_rows.len());
            for (item, new_order) in column_rows.into_iter().zip(fresh_orders) {
                let mut updated = item.task.clone();
                updated.order = new_order;
                updated.updated_at = now.clone();
                self.persist_task_mutation(&project, &item, &updated, target_group)?;
            }
        }

        let updated_col = self.db.list_column_tasks(&project.uid, &target_status)?;
        Ok(updated_col
            .into_iter()
            .map(StoredTask::into_record)
            .collect())
    }

    /// Appends a Linear-style comment to a task without altering its description.
    /// Records why a parked task was deferred and what would bring it back, as a structured comment
    /// (see [`deferral_comment_body`]). The task must be in a parked status.
    pub fn add_deferral_note(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        input: DeferralNoteInput,
    ) -> KomaResult<TaskRecord> {
        let body = deferral_comment_body(input.why_deferred.as_deref(), input.trigger.as_deref())
            .ok_or_else(|| {
            KomaError::Validation("Give why_deferred, trigger, or both".to_string())
        })?;
        let record = self.get_task(id_or_alias, project_uid)?;
        if record.status_group != StatusGroup::Parked {
            return Err(KomaError::Validation(format!(
                "Task '{}' is not parked; why_deferred and trigger apply when parking a task",
                record.task.id
            )));
        }
        self.add_comment(
            &record.task.id,
            Some(&record.project_uid),
            AddCommentInput {
                author: input.author,
                author_type: input.author_type,
                body,
                files: Vec::new(),
                reasoning_effort: input.reasoning_effort,
            },
        )
    }

    pub fn add_comment(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        input: AddCommentInput,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let body = input.body.trim().to_string();
        if body.is_empty() {
            return Err(KomaError::Validation(
                "Comment body cannot be empty".to_string(),
            ));
        }
        let author = if input.author.trim().is_empty() {
            match input.author_type {
                crate::model::AuthorType::Human => "human".to_string(),
                crate::model::AuthorType::Agent => "agent".to_string(),
            }
        } else {
            input.author.trim().to_string()
        };
        let reasoning_effort = match input.author_type {
            crate::model::AuthorType::Human => None,
            crate::model::AuthorType::Agent => {
                normalize_reasoning_effort(input.reasoning_effort.as_deref())?
            }
        };

        let row = self
            .db
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
        let project = self.require_project(&row.project_uid)?;

        let now = now_rfc3339();
        let mut task = row.task.clone();
        let comment_id = Uuid::new_v4().to_string();
        task.comments.push(Comment {
            id: comment_id.clone(),
            author,
            author_type: input.author_type,
            body,
            created_at: now.clone(),
            updated_at: now.clone(),
            github_comment_id: None,
            reasoning_effort,
            check_return: None,
        });
        if !input.files.is_empty() {
            crate::task_files::apply_task_file_inputs(
                self.data_dir(),
                &project,
                &mut task,
                input.files,
                Some(&comment_id),
            )?;
        }
        task.updated_at = now;

        self.persist_task_mutation(&project, &row, &task, row.status_group)?;
        self.get_task(&task.id, Some(&project.uid))
    }

    /// Deletes a task from SQLite and optionally removes its owned attachment folder.
    /// Caller must hold `self.lock_io()`.
    pub(crate) fn delete_task_locked(
        &self,
        project: &StoredProject,
        row: &StoredTask,
        delete_files: bool,
    ) -> KomaResult<bool> {
        self.db.delete_task(&row.internal_uid, None)?;

        let mut removed_dir = false;
        if delete_files {
            let owned = crate::task_files::owned_task_files_dir(
                self.data_dir(),
                &project.uid,
                Path::new(&project.path),
                &row.task.id,
            );
            if owned.is_dir() {
                fs::remove_dir_all(&owned)?;
                removed_dir = true;
            }
            let legacy =
                crate::task_files::legacy_task_files_dir(Path::new(&project.path), &row.task.id);
            if legacy.is_dir() {
                fs::remove_dir_all(&legacy)?;
                removed_dir = true;
            }
        }
        Ok(removed_dir)
    }

    /// Deletes a task from SQLite.
    pub fn delete_task(&self, id_or_alias: &str, project_uid: Option<&str>) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let row = self
            .db
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
        let project = self.require_project(&row.project_uid)?;
        self.delete_task_locked(&project, &row, false)?;
        Ok(())
    }

    /// Moves a task across projects: allocates new ID atomically, records alias, maps status/type,
    /// relocates owned attachments, and optionally rewrites `@` mentions.
    pub fn move_task(&self, input: MoveTaskInput) -> KomaResult<MoveTaskResult> {
        let _guard = self.lock_io()?;
        let row = self
            .db
            .find_task_by_id_or_alias(&input.task_id, None)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{}' not found", input.task_id)))?;
        let source_project = self.require_project(&row.project_uid)?;
        let target_project = self.require_project(&input.target_project_uid)?;
        if target_project.config.is_template {
            return Err(KomaError::Validation(
                "A task can't be moved into a project template".to_string(),
            ));
        }

        if source_project.uid == target_project.uid {
            return Err(KomaError::Validation(
                "Source and target project are the same".to_string(),
            ));
        }

        let target_config = target_project.config.clone();
        let old_id = row.task.id.clone();
        // Refused before an ID is taken or a file is moved.
        self.prepare_synced_move(&target_project, &mut row.task.clone())?;
        let (_new_num, new_id) = self.db.allocate_next_task_number(&target_project.uid)?;

        let mut moved = row.task.clone();
        if !moved
            .aliases
            .iter()
            .any(|a| normalize_lookup_key(a).ok() == normalize_lookup_key(&old_id).ok())
        {
            moved.aliases.push(old_id.clone());
        }
        moved.id = new_id.clone();
        // Subprojects belong to one project, so a moved task leaves its subproject behind.
        moved.subproject = None;
        let file_warnings = crate::task_files::move_task_files(
            self.data_dir(),
            &mut moved.files,
            &source_project,
            &target_project,
            &old_id,
            &new_id,
        )?;

        let (mapped_status, mapped_group) =
            map_status_for_target(&target_config, &row.task.status, row.status_group);
        moved.status = mapped_status;

        let mut warnings = file_warnings;
        if target_config.has_type(&row.task.task_type) {
            moved.task_type = resolve_type_id(&target_config, &row.task.task_type)?;
        } else {
            let fallback_type = target_config.types[0].id.clone();
            let old_type_label = row.task.task_type.to_ascii_lowercase();
            if !moved
                .labels
                .iter()
                .any(|l| l.eq_ignore_ascii_case(&old_type_label))
            {
                moved.labels.push(old_type_label);
            }
            warnings.push(format!(
                "Type '{}' is not defined in {}; mapped to '{}' and kept old type as label.",
                row.task.task_type, target_project.name, fallback_type
            ));
            moved.task_type = fallback_type;
        }
        self.prepare_synced_move(&target_project, &mut moved)?;

        let target_max_order = self
            .db
            .max_column_order(&target_project.uid, &moved.status)?;
        moved.order = append_order(target_max_order);
        let now = now_rfc3339();
        moved.updated_at = now.clone();
        if mapped_group == StatusGroup::Done && moved.closed_at.is_none() {
            moved.closed_at = Some(now);
            moved.done_version =
                crate::changelog::project_version(Path::new(&target_project.path), &target_config);
        } else if mapped_group != StatusGroup::Done {
            moved.closed_at = None;
            moved.done_version = None;
        }
        moved.validate()?;

        let target_branch = read_current_branch(Path::new(&target_project.path));
        if target_branch != target_project.last_branch {
            let _ = self
                .db
                .update_project_branch(&target_project.uid, target_branch.as_deref());
        }

        let new_json = canonical_task_json(&moved)?;
        let new_hash = hash_bytes(new_json.as_bytes());
        self.db.upsert_task(&UpsertTaskParams {
            internal_uid: &row.internal_uid,
            project_uid: &target_project.uid,
            status_group: mapped_group,
            task: &moved,
            payload_json: &new_json,
            db_hash: &new_hash,
            last_synced_hash: Some(&new_hash),
            last_synced_branch: target_branch.as_deref(),
            disk_hash: None,
            disk_path: None,
            sync_state: SyncState::Synced,
        })?;

        let mut rewritten_task_ids = Vec::new();
        if input.rewrite_mentions {
            rewritten_task_ids = self.rewrite_open_mentions(&old_id, &new_id)?;
        }

        let final_task = self.get_task(&new_id, Some(&target_project.uid))?.task;

        Ok(MoveTaskResult {
            old_id,
            new_id,
            task: final_task,
            rewritten_task_ids,
            warnings,
        })
    }

    /// Looks up a registered project's display name by UID, returning `None` if absent.
    pub fn project_name(&self, project_uid: &str) -> Option<String> {
        self.db
            .find_project(project_uid)
            .ok()
            .flatten()
            .map(|project| project.name)
    }

    /// Creates and persists an ephemeral work-cycle notification signal in `<data_dir>/signals/`.
    pub fn emit_notify_signal(
        &self,
        project_uid: &str,
        input: crate::signals::NotifyInput,
    ) -> KomaResult<crate::signals::NotifySignal> {
        let project = self.require_project(project_uid)?;
        let (subproject_id, subproject_name) = match input
            .subproject
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(sel) => {
                let Some(sub) = project.config.subproject(sel) else {
                    let valid: Vec<&str> = project
                        .config
                        .subprojects
                        .iter()
                        .map(|s| s.id.as_str())
                        .collect();
                    let hint = if valid.is_empty() {
                        "this project has no subprojects".to_string()
                    } else {
                        format!("valid subprojects: {}", valid.join(", "))
                    };
                    return Err(KomaError::Validation(format!(
                        "Unknown subproject '{sel}' in project '{}' ({hint})",
                        project.name
                    )));
                };
                (Some(sub.id.clone()), Some(sub.name.clone()))
            }
            None => (None, None),
        };
        let summary = input
            .summary
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let signal = crate::signals::NotifySignal {
            id: Uuid::new_v4().to_string(),
            kind: input.kind,
            project_uid: project.uid,
            project_name: project.name,
            project_prefix: project.prefix,
            subproject_id,
            subproject_name,
            done_count: input.done_count,
            review_count: input.review_count,
            deferred_count: input.deferred_count,
            remaining_count: input.remaining_count,
            stop_reason: input.stop_reason,
            summary,
            created_at: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        };
        if let Some(dir) = self.data_dir.as_deref() {
            crate::signals::write_signal(dir, &signal)?;
        }
        Ok(signal)
    }

    /// Reads and removes any queued signal files from `<data_dir>/signals/`.
    pub fn drain_notify_signals(&self) -> KomaResult<Vec<crate::signals::NotifySignal>> {
        match self.data_dir.as_deref() {
            Some(dir) => crate::signals::drain_signals(dir),
            None => Ok(Vec::new()),
        }
    }

    pub(crate) fn require_project(&self, project_uid: &str) -> KomaResult<StoredProject> {
        let stored = self.db.find_project(project_uid)?.ok_or_else(|| {
            KomaError::ProjectNotFound(format!("Project '{project_uid}' is not registered"))
        })?;
        Ok(self.hydrate_local_project_path(stored))
    }

    /// The template a task was created from, when it still exists (project templates win over global ones).
    /// Ignores a stored template whose `default_type` conflicts with the task's actual type.
    pub fn task_template(&self, record: &TaskRecord) -> KomaResult<Option<Template>> {
        let project = self.require_project(&record.project_uid)?;
        let Some(stored) =
            self.resolve_template(&project.config, record.task.template.as_deref())?
        else {
            return Ok(None);
        };
        if template_conflicts_with_type(&stored, &record.task.task_type) {
            let settings = self.db.load_settings()?;
            return Ok(resolve_template_for_type(
                &project.config,
                &settings,
                &record.task.task_type,
            ));
        }
        Ok(Some(stored))
    }

    /// How a task's description strays from its structured template (empty when it follows it or has none).
    /// Agents get these as warnings; the task is saved either way.
    pub fn structure_warnings(&self, record: &TaskRecord) -> KomaResult<Vec<String>> {
        // A shared description can't be changed from the task, so there is nothing to act on.
        if self
            .synced_template_of(&record.task)?
            .is_some_and(|synced| synced.shares(crate::synced_tasks::SharedField::Description))
        {
            return Ok(Vec::new());
        }
        Ok(self
            .task_template(record)?
            .map(|template| {
                template_structure::structure_warnings(&template, &record.task.description)
            })
            .unwrap_or_default())
    }

    /// The task template that goes with a type, for a task whose type changed.
    pub(crate) fn template_id_for_type(
        &self,
        config: &ProjectConfig,
        type_id: &str,
    ) -> KomaResult<Option<String>> {
        let settings = self.db.load_settings()?;
        Ok(resolve_template_for_type(config, &settings, type_id).map(|template| template.id))
    }

    pub(crate) fn resolve_template(
        &self,
        config: &ProjectConfig,
        template_id: Option<&str>,
    ) -> KomaResult<Option<Template>> {
        let Some(id) = template_id.filter(|s| !s.trim().is_empty()) else {
            return Ok(None);
        };
        if let Some(proj_tmpl) = config
            .templates
            .iter()
            .find(|t| t.id.eq_ignore_ascii_case(id))
        {
            return Ok(Some(proj_tmpl.clone()));
        }
        let settings = self.db.load_settings()?;
        Ok(settings
            .global_templates
            .into_iter()
            .find(|t| t.id.eq_ignore_ascii_case(id)))
    }

    pub(crate) fn persist_task_mutation(
        &self,
        project: &StoredProject,
        existing_row: &StoredTask,
        updated_task: &Task,
        status_group: StatusGroup,
    ) -> KomaResult<()> {
        let json = canonical_task_json(updated_task)?;
        let hash = hash_bytes(json.as_bytes());
        let branch = read_current_branch(Path::new(&project.path));

        self.db.upsert_task(&UpsertTaskParams {
            internal_uid: &existing_row.internal_uid,
            project_uid: &project.uid,
            status_group,
            task: updated_task,
            payload_json: &json,
            db_hash: &hash,
            last_synced_hash: Some(&hash),
            last_synced_branch: branch.as_deref(),
            disk_hash: None,
            disk_path: None,
            sync_state: SyncState::Synced,
        })?;
        Ok(())
    }

    fn rewrite_open_mentions(&self, old_id: &str, new_id: &str) -> KomaResult<Vec<String>> {
        self.rewrite_synced_mentions(old_id, new_id)?;
        let mut rewritten = Vec::new();
        for row in self.db.list_all_tasks()? {
            if row.status_group == StatusGroup::Done {
                continue;
            }
            let mut task = row.task.clone();
            let mut any_changed = false;

            let (new_desc, desc_changed) = rewrite_mentions(&task.description, old_id, new_id)?;
            if desc_changed {
                task.description = new_desc;
                any_changed = true;
            }
            if let Some(notes) = &task.notes {
                let (new_notes, notes_changed) = rewrite_mentions(notes, old_id, new_id)?;
                if notes_changed {
                    task.notes = Some(new_notes);
                    any_changed = true;
                }
            }
            for comment in &mut task.comments {
                let (new_body, body_changed) = rewrite_mentions(&comment.body, old_id, new_id)?;
                if body_changed {
                    comment.body = new_body;
                    any_changed = true;
                }
            }
            if any_changed {
                task.updated_at = now_rfc3339();
                let proj = self.require_project(&row.project_uid)?;
                self.persist_task_mutation(&proj, &row, &task, row.status_group)?;
                rewritten.push(task.id);
            }
        }
        Ok(rewritten)
    }

    /// The task that one in `project_uid` links to or mentions: in any project or, from a project
    /// template, in that template first.
    fn find_linked_task(&self, id: &str, project_uid: &str) -> KomaResult<Option<StoredTask>> {
        match self.db.find_task_by_id_or_alias(id, None)? {
            Some(found) => Ok(Some(found)),
            None => self.db.find_task_by_id_or_alias(id, Some(project_uid)),
        }
    }

    fn has_unresolved_blocker(&self, row: &StoredTask) -> KomaResult<bool> {
        for blocker_id in &row.task.blocked_by {
            if let Some(blocker) = self.find_linked_task(blocker_id, &row.project_uid)?
                && !matches!(
                    blocker.status_group,
                    StatusGroup::Done | StatusGroup::Parked
                )
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Hover-card summary of a stored task.
    pub(crate) fn preview_of(&self, row: &StoredTask) -> KomaResult<TaskPreview> {
        self.build_preview(row)
    }

    fn build_preview(&self, row: &StoredTask) -> KomaResult<TaskPreview> {
        let is_blocked = self.has_unresolved_blocker(row)?;
        let excerpt: String = row
            .task
            .description
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .take(3)
            .collect::<Vec<_>>()
            .join(" ");
        Ok(TaskPreview {
            id: row.task.id.clone(),
            project_uid: row.project_uid.clone(),
            project_name: row.project_name.clone(),
            title: row.task.title.clone(),
            task_type: row.task.task_type.clone(),
            status: row.task.status.clone(),
            status_group: row.status_group,
            priority: row.task.priority,
            labels: row.task.labels.clone(),
            is_blocked,
            description_excerpt: excerpt.chars().take(200).collect(),
        })
    }

    pub(crate) fn build_project_summary(
        &self,
        project: &StoredProject,
    ) -> KomaResult<ProjectSummary> {
        let hydrated = self.hydrate_local_project_path(project.clone());
        let path_exists = Path::new(&hydrated.path).is_dir();
        let settings = self.db.load_settings()?;
        let rows = self.db.list_project_tasks(&hydrated.uid)?;
        let mut open_count = 0_u32;
        let mut review_count = 0_u32;
        let mut triage_count = 0_u32;
        let mut pending_count = 0_u32;
        let mut active_count = 0_u32;
        let mut agent_ready_count = 0_u32;
        let mut agent_unready_count = 0_u32;
        let mut open_last_activity: Option<String> = None;
        let mut triage_last_activity: Option<String> = None;
        let mut pending_last_activity: Option<String> = None;
        let mut active_last_activity: Option<String> = None;
        let mut review_last_activity: Option<String> = None;
        let record_latest_timestamp = |slot: &mut Option<String>, candidate: &str| {
            let parse = |v: &str| chrono::DateTime::parse_from_rfc3339(v).ok();
            let replace = match slot.as_deref() {
                None => true,
                Some(current) => parse(candidate) > parse(current),
            };
            if replace {
                *slot = Some(candidate.to_string());
            }
        };
        let mut subproject_counts: Vec<SubprojectCounts> = project
            .config
            .subprojects
            .iter()
            .map(|sub| SubprojectCounts {
                subproject: sub.id.clone(),
                triage: 0,
                pending: 0,
                active: 0,
                review: 0,
                agent_ready: 0,
                agent_unready: 0,
                last_activity: None,
            })
            .collect();

        for row in &rows {
            let mut subproject = row.task.subproject.as_deref().and_then(|id| {
                subproject_counts
                    .iter_mut()
                    .find(|counts| counts.subproject.eq_ignore_ascii_case(id))
            });
            if let Some(counts) = subproject.as_mut() {
                record_latest_timestamp(&mut counts.last_activity, &row.task.updated_at);
            }
            let is_concern = row
                .task
                .task_type
                .eq_ignore_ascii_case(crate::model::CONCERN_TYPE_ID);
            // An ongoing task is never finished, so it isn't work left to do.
            if !is_concern && !is_ongoing(&row.task) {
                let is_actionable =
                    matches!(row.status_group, StatusGroup::Triage | StatusGroup::Pending)
                        && !self.has_unresolved_blocker(row)?;
                let is_agent_ready = is_actionable
                    && row
                        .task
                        .labels
                        .iter()
                        .any(|l| l.eq_ignore_ascii_case(crate::model::LABEL_AGENT_READY));
                if is_actionable {
                    if is_agent_ready {
                        agent_ready_count += 1;
                    } else {
                        agent_unready_count += 1;
                    }
                }
                if let Some(counts) = subproject {
                    match row.status_group {
                        StatusGroup::Triage => counts.triage += 1,
                        StatusGroup::Pending => counts.pending += 1,
                        StatusGroup::Active => counts.active += 1,
                        StatusGroup::Review => counts.review += 1,
                        StatusGroup::Done | StatusGroup::Parked => {}
                    }
                    if is_actionable {
                        if is_agent_ready {
                            counts.agent_ready += 1;
                        } else {
                            counts.agent_unready += 1;
                        }
                    }
                }
                match row.status_group {
                    StatusGroup::Triage => {
                        open_count += 1;
                        triage_count += 1;
                        record_latest_timestamp(&mut open_last_activity, &row.task.updated_at);
                        record_latest_timestamp(&mut triage_last_activity, &row.task.updated_at);
                    }
                    StatusGroup::Pending => {
                        open_count += 1;
                        pending_count += 1;
                        record_latest_timestamp(&mut open_last_activity, &row.task.updated_at);
                        record_latest_timestamp(&mut pending_last_activity, &row.task.updated_at);
                    }
                    StatusGroup::Active => {
                        open_count += 1;
                        active_count += 1;
                        record_latest_timestamp(&mut open_last_activity, &row.task.updated_at);
                        record_latest_timestamp(&mut active_last_activity, &row.task.updated_at);
                    }
                    StatusGroup::Review => {
                        open_count += 1;
                        review_count += 1;
                        record_latest_timestamp(&mut open_last_activity, &row.task.updated_at);
                        record_latest_timestamp(&mut review_last_activity, &row.task.updated_at);
                    }
                    StatusGroup::Done | StatusGroup::Parked => {}
                }
            }
        }

        Ok(ProjectSummary {
            uid: hydrated.uid.clone(),
            path: hydrated.path.clone(),
            path_exists,
            name: hydrated.name.clone(),
            prefix: hydrated.prefix.clone(),
            next_id: hydrated.next_id,
            is_pinned: hydrated.is_pinned,
            is_archived: settings
                .archived_projects
                .iter()
                .any(|uid| uid.eq_ignore_ascii_case(&hydrated.uid)),
            inheritance: inheritance_state(
                &hydrated.config,
                &settings.global_taxonomy,
                &settings.global_fingerprint_history,
            ),
            last_branch: hydrated.last_branch.clone(),
            config: hydrated.config.clone(),
            open_count,
            review_count,
            triage_count,
            pending_count,
            active_count,
            agent_ready_count,
            agent_unready_count,
            subproject_counts,
            last_activity: rows
                .iter()
                .map(|row| row.task.updated_at.clone())
                .max_by(|a, b| {
                    let parse = |v: &str| chrono::DateTime::parse_from_rfc3339(v).ok();
                    parse(a).cmp(&parse(b))
                }),
            open_last_activity,
            triage_last_activity,
            pending_last_activity,
            active_last_activity,
            review_last_activity,
        })
    }
}

/// Normalizes a status or type token for forgiving lookup by lowercasing and collapsing
/// whitespace, hyphens, and underscores into single spaces (`in_progress` == `In Progress`).
fn normalize_taxonomy_token(value: &str) -> String {
    value
        .split(|c: char| c.is_whitespace() || c == '-' || c == '_')
        .filter(|part| !part.is_empty())
        .map(str::to_ascii_lowercase)
        .collect::<Vec<_>>()
        .join(" ")
}

fn resolve_taxonomy_item<'a, T>(
    items: &'a [T],
    input: &str,
    id_of: fn(&T) -> &str,
    label_of: fn(&T) -> &str,
) -> Option<&'a T> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(found) = items
        .iter()
        .find(|item| id_of(item).eq_ignore_ascii_case(trimmed))
    {
        return Some(found);
    }
    if let Some(found) = items
        .iter()
        .find(|item| label_of(item).eq_ignore_ascii_case(trimmed))
    {
        return Some(found);
    }
    let normalized = normalize_taxonomy_token(trimmed);
    if normalized.is_empty() {
        return None;
    }
    items
        .iter()
        .find(|item| normalize_taxonomy_token(id_of(item)) == normalized)
        .or_else(|| {
            items
                .iter()
                .find(|item| normalize_taxonomy_token(label_of(item)) == normalized)
        })
}

fn format_valid_taxonomy_options<T>(
    items: &[T],
    id_of: fn(&T) -> &str,
    label_of: fn(&T) -> &str,
) -> String {
    items
        .iter()
        .map(|item| {
            let id = id_of(item);
            let label = label_of(item);
            if id.eq_ignore_ascii_case(label) {
                id.to_string()
            } else {
                format!("{id} ({label})")
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

pub(crate) fn resolve_type_id(config: &ProjectConfig, input: &str) -> KomaResult<String> {
    resolve_taxonomy_item(&config.types, input, |t| &t.id, |t| &t.label)
        .map(|t| t.id.clone())
        .ok_or_else(|| {
            KomaError::Validation(format!(
                "Task type '{input}' is not defined in project '{}'. Valid types: {}",
                config.name,
                format_valid_taxonomy_options(&config.types, |t| &t.id, |t| &t.label)
            ))
        })
}

/// Resolves a subproject ID or name to its canonical ID.
pub(crate) fn resolve_subproject_id(config: &ProjectConfig, input: &str) -> KomaResult<String> {
    config
        .subproject(input)
        .map(|s| s.id.clone())
        .ok_or_else(|| {
            KomaError::Validation(format!(
                "Subproject '{}' is not defined in project '{}'",
                input.trim(),
                config.name
            ))
        })
}

pub(crate) fn resolve_status_def(
    config: &ProjectConfig,
    input: &str,
) -> KomaResult<(String, StatusGroup)> {
    resolve_taxonomy_item(&config.statuses, input, |s| &s.id, |s| &s.label)
        .map(|s| (s.id.clone(), s.group))
        .ok_or_else(|| {
            KomaError::Validation(format!(
                "Status '{input}' is not defined in project '{}'. Valid statuses: {}",
                config.name,
                format_valid_taxonomy_options(&config.statuses, |s| &s.id, |s| &s.label)
            ))
        })
}

pub(crate) fn map_status_for_target(
    target: &ProjectConfig,
    source_status_id: &str,
    source_group: StatusGroup,
) -> (String, StatusGroup) {
    if let Some(exact) = target.status_def(source_status_id) {
        return (exact.id.clone(), exact.group);
    }
    if let Some(same_group) = target.statuses.iter().find(|s| s.group == source_group) {
        return (same_group.id.clone(), same_group.group);
    }
    let fallback = target
        .statuses
        .iter()
        .find(|s| s.group == StatusGroup::Pending)
        .unwrap_or(&target.statuses[0]);
    (fallback.id.clone(), fallback.group)
}

/// Adds and removes labels (case-insensitive) while keeping every other label; repeats are harmless.
pub fn apply_label_edits(
    current: &[String],
    additions: Vec<String>,
    removals: Vec<String>,
) -> Vec<String> {
    let removals = normalize_labels(removals);
    let mut next: Vec<String> = current
        .iter()
        .filter(|label| !removals.iter().any(|r| r.eq_ignore_ascii_case(label)))
        .cloned()
        .collect();
    for addition in normalize_labels(additions) {
        if !next.iter().any(|l| l.eq_ignore_ascii_case(&addition)) {
            next.push(addition);
        }
    }
    next
}

pub(crate) fn normalize_labels(labels: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in labels {
        let slug = raw.trim().to_ascii_lowercase();
        if !slug.is_empty() && seen.insert(slug.clone()) {
            out.push(slug);
        }
    }
    out
}

pub(crate) fn canonicalize_root(path: &Path) -> PathBuf {
    let canon = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let raw = canon.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{stripped}"))
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        canon
    }
}

/// First line of a deferral comment; the app reads the latest such comment back on the Parked view.
pub const DEFERRAL_COMMENT_HEADING: &str = "**Deferred**";

/// Builds the structured deferral comment, or `None` when both values are blank.
/// A value's other lines are indented under its list item, so paragraphs and lists stay with it.
/// `koma/src/deferral.ts` reads them back.
pub fn deferral_comment_body(why_deferred: Option<&str>, trigger: Option<&str>) -> Option<String> {
    let mut items = String::new();
    for (label, value) in [("Why Deferred", why_deferred), ("Trigger", trigger)] {
        let text = value.unwrap_or_default().trim();
        if text.is_empty() {
            continue;
        }
        items.push_str(&format!("\n- **{label}:**"));
        for (index, line) in text.lines().map(str::trim_end).enumerate() {
            if index == 0 && !starts_markdown_block(line) {
                items.push(' ');
            } else {
                items.push('\n');
                if !line.is_empty() {
                    items.push_str("  ");
                }
            }
            items.push_str(line);
        }
    }
    (!items.is_empty()).then(|| format!("{DEFERRAL_COMMENT_HEADING}\n{items}"))
}

/// Whether a line opens a list, quote, heading, table or code fence, which only work at its start.
fn starts_markdown_block(line: &str) -> bool {
    let after_digits = line.trim_start_matches(|c: char| c.is_ascii_digit());
    let after_hashes = line.trim_start_matches('#');
    ["- ", "* ", "+ ", ">", "|", "```", "~~~"]
        .iter()
        .any(|marker| line.starts_with(marker))
        || (after_digits.len() < line.len()
            && (after_digits.starts_with(". ") || after_digits.starts_with(") ")))
        || ((1..=6).contains(&(line.len() - after_hashes.len())) && after_hashes.starts_with(' '))
}

/// Records when a task enters the Review group, so manual checks know which runs are recent enough.
/// Records when a task enters Review, and drops Sent Back once it is back in Review or Done.
pub(crate) fn stamp_review_entry(task: &mut Task, from: StatusGroup, to: StatusGroup, now: &str) {
    if to == StatusGroup::Review && from != StatusGroup::Review {
        task.review_since = Some(now.to_string());
    }
    if matches!(to, StatusGroup::Review | StatusGroup::Done) {
        task.labels
            .retain(|label| !label.eq_ignore_ascii_case(crate::model::LABEL_SENT_BACK));
    }
}

pub(crate) fn now_rfc3339() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn template_conflicts_with_type(template: &Template, type_id: &str) -> bool {
    template
        .default_type
        .as_deref()
        .is_some_and(|dt| !dt.eq_ignore_ascii_case(type_id))
}

fn resolve_template_for_type(
    config: &ProjectConfig,
    settings: &AppSettings,
    type_id: &str,
) -> Option<Template> {
    let find_by_default_type = |templates: &[Template]| -> Option<Template> {
        templates
            .iter()
            .find(|t| {
                t.default_type
                    .as_deref()
                    .is_some_and(|dt| dt.eq_ignore_ascii_case(type_id))
            })
            .cloned()
    };
    let find_by_id = |templates: &[Template]| -> Option<Template> {
        templates
            .iter()
            .find(|t| t.id.eq_ignore_ascii_case(type_id))
            .cloned()
    };
    find_by_default_type(&config.templates)
        .or_else(|| find_by_default_type(&settings.global_templates))
        .or_else(|| find_by_id(&config.templates))
        .or_else(|| find_by_id(&settings.global_templates))
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{AuthorType, TypeDef};

    fn make_two_projects(temp: &TempDir) -> (Engine, ProjectSummary, ProjectSummary) {
        let engine = Engine::open(&temp.path().join("koma.db")).unwrap();
        let p1 = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        let p2 = engine
            .init_project(&temp.path().join("Tsundoku"), "Tsundoku", "TSUN")
            .unwrap();
        (engine, p1, p2)
    }

    #[test]
    fn upgrading_built_in_defaults_moves_tasks_off_retired_statuses_and_labels() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        // A project and tasks as Koma made them before KOMA-091.
        let mut config = engine.require_project(&p1.uid).unwrap().config;
        config.statuses.retain(|s| s.id != PARKED_STATUS_ID);
        for (order, (id, label)) in [("later", "Later"), ("in-consideration", "In Consideration")]
            .into_iter()
            .enumerate()
        {
            config.statuses.push(crate::model::StatusDef {
                id: id.to_string(),
                label: label.to_string(),
                group: StatusGroup::Parked,
                visible_on_board: false,
                order: 5 + order as u32,
                color: None,
            });
        }
        engine.update_project_config(&p1.uid, config).unwrap();
        let create = |title: &str, status: &str, labels: &[&str]| {
            engine
                .create_task(CreateTaskInput {
                    project_uid: p1.uid.clone(),
                    title: title.to_string(),
                    status: Some(status.to_string()),
                    labels: Some(labels.iter().map(|l| l.to_string()).collect()),
                    ..Default::default()
                })
                .unwrap()
                .task
                .id
        };
        let later = create("Later", "later", &[]);
        let maybe = create("Maybe", "in-consideration", &["only-if-proven-necessary"]);
        let mut settings = engine.get_settings().unwrap();
        settings.builtin_defaults_version = 1;
        engine.save_settings(&settings).unwrap();

        engine.upgrade_builtin_defaults().unwrap();
        let task = |id: &str| engine.get_task(id, None).unwrap().task;
        assert_eq!(task(&later).status, PARKED_STATUS_ID);
        assert_eq!(task(&later).labels, ["later"]);
        assert_eq!(task(&maybe).status, PARKED_STATUS_ID);
        let mut labels = task(&maybe).labels;
        labels.sort();
        assert_eq!(labels, ["conditional", "maybe"]);
        let statuses: Vec<String> = engine
            .require_project(&p1.uid)
            .unwrap()
            .config
            .statuses
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(statuses.last().map(String::as_str), Some(PARKED_STATUS_ID));
        assert!(
            !statuses
                .iter()
                .any(|s| s == "later" || s == "in-consideration")
        );
    }

    #[test]
    fn a_global_change_reaches_following_projects_and_skips_unreviewed_ones() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, p2) = make_two_projects(&temp);
        let reviewed = engine
            .apply_inheritance_review(&p1.uid, &BTreeMap::new())
            .unwrap();
        assert_eq!(reviewed.inheritance, InheritanceState::InSync);
        assert!(
            engine
                .list_projects_summary()
                .unwrap()
                .iter()
                .any(|s| s.uid == p2.uid && s.inheritance == InheritanceState::Legacy)
        );

        let mut settings = engine.get_settings().unwrap();
        settings.global_taxonomy.types.push(TypeDef {
            id: "spike".to_string(),
            label: "Spike".to_string(),
            color: None,
        });
        engine.save_settings(&settings).unwrap();

        let updated_p1 = engine.require_project(&p1.uid).unwrap().config;
        assert!(updated_p1.types.iter().any(|t| t.id == "spike"));
        assert!(updated_p1.overrides.is_some());
        let untouched = engine.require_project(&p2.uid).unwrap().config;
        assert!(!untouched.types.iter().any(|t| t.id == "spike"));
        let summaries = engine.list_projects_summary().unwrap();
        assert!(
            summaries
                .iter()
                .find(|s| s.uid == p1.uid)
                .is_some_and(|s| s.inheritance == InheritanceState::InSync)
        );
    }

    #[test]
    fn the_global_default_template_applies_only_without_a_project_default() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        engine
            .upsert_global_template(Template {
                id: "spike".to_string(),
                name: "Spike".to_string(),
                title_prefix: Some("[Spike] ".to_string()),
                default_type: None,
                default_status: None,
                default_priority: None,
                default_labels: vec![],
                body: String::new(),
                ..Default::default()
            })
            .unwrap();
        let mut settings = engine.get_settings().unwrap();
        settings.default_template = Some("spike".to_string());
        engine.save_settings(&settings).unwrap();

        let created = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Try it".to_string(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(created.task.title, "[Spike] Try it");
    }

    #[test]
    fn archived_projects_leave_all_project_listings_only() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, p2) = make_two_projects(&temp);
        for project in [&p1, &p2] {
            engine
                .create_task(CreateTaskInput {
                    project_uid: project.uid.clone(),
                    title: "Open work".to_string(),
                    status: Some("pending".to_string()),
                    ..Default::default()
                })
                .unwrap();
        }

        let archived = engine.set_project_archived(&p1.uid, true).unwrap();
        assert!(archived.is_archived);
        let all = engine.list_tasks(TaskFilter::default()).unwrap();
        assert!(all.iter().all(|rec| rec.project_uid == p2.uid));
        assert_eq!(engine.ready_tasks(None, None).unwrap().len(), 1);

        let scoped = TaskFilter {
            project_uid: Some(p1.uid.clone()),
            ..Default::default()
        };
        assert_eq!(engine.list_tasks(scoped).unwrap().len(), 1);
        assert_eq!(engine.ready_tasks(Some(&p1.uid), None).unwrap().len(), 1);
        assert!(engine.get_task("KOTO-001", Some(&p1.uid)).is_ok());
        assert!(Path::new(&p1.path).join(".koma").is_file());

        let restored = engine.set_project_archived(&p1.uid, false).unwrap();
        assert!(!restored.is_archived);
        assert_eq!(engine.list_tasks(TaskFilter::default()).unwrap().len(), 2);
    }

    #[test]
    fn list_templates_follows_global_then_project_order() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        let template = |id: &str, name: &str| Template {
            id: id.to_string(),
            name: name.to_string(),
            title_prefix: None,
            default_type: None,
            default_status: None,
            default_priority: None,
            default_labels: vec![],
            discard_untouched_body: false,
            enforce_structure: false,
            allow_empty_headers: false,
            default_subproject: None,
            checks: Vec::new(),
            body: String::new(),
        };
        engine
            .upsert_global_template(template("zeta", "Zeta"))
            .unwrap();
        engine
            .upsert_global_template(template("alpha", "Alpha"))
            .unwrap();
        engine
            .upsert_project_template(&p1.uid, template("spike", "Spike"))
            .unwrap();
        engine
            .upsert_project_template(&p1.uid, template("ZETA", "Zeta (Project)"))
            .unwrap();

        // Koma's built-in templates come first; added ones follow in the order they were added.
        let builtin_count = crate::builtin_defaults::default_global_templates().len();
        let names = |list: Vec<Template>| {
            list.into_iter()
                .skip(builtin_count)
                .map(|t| t.name)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            names(engine.list_templates(None).unwrap()),
            ["Zeta", "Alpha"]
        );
        assert_eq!(
            names(engine.list_templates(Some(&p1.uid)).unwrap()),
            ["Zeta (Project)", "Alpha", "Spike"]
        );
    }

    #[test]
    fn discard_untouched_body_creates_an_empty_description() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        engine
            .upsert_global_template(Template {
                id: "form".to_string(),
                name: "Form".to_string(),
                title_prefix: None,
                default_type: None,
                default_status: None,
                default_priority: None,
                default_labels: vec![],
                discard_untouched_body: true,
                enforce_structure: false,
                allow_empty_headers: false,
                default_subproject: None,
                checks: Vec::new(),
                body: "## Context\n\n## Goal\n".to_string(),
            })
            .unwrap();
        let create = |description: Option<&str>| {
            engine
                .create_task(CreateTaskInput {
                    project_uid: p1.uid.clone(),
                    title: "Task".to_string(),
                    description: description.map(str::to_string),
                    template_id: Some("form".to_string()),
                    ..Default::default()
                })
                .unwrap()
                .task
                .description
        };
        assert_eq!(create(None), "");
        assert_eq!(create(Some("  ## Context\n\n## Goal\n\n")), "");
        assert_eq!(
            create(Some("## Context\nWhy\n\n## Goal\n")),
            "## Context\nWhy\n\n## Goal\n"
        );
    }

    #[test]
    fn structured_template_drops_empty_sections_and_warns() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        engine
            .upsert_global_template(Template {
                id: "bug".to_string(),
                name: "Bug".to_string(),
                title_prefix: None,
                default_type: None,
                default_status: None,
                default_priority: None,
                default_labels: vec![],
                discard_untouched_body: false,
                enforce_structure: true,
                allow_empty_headers: true,
                default_subproject: None,
                checks: Vec::new(),
                body: "## Steps\n1. \n\n## Expected\n".to_string(),
            })
            .unwrap();
        let created = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Crash".to_string(),
                description: Some("## Steps\n1. Open\n\n## Expected\n\n## Extra\nx".to_string()),
                template_id: Some("bug".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(created.task.template.as_deref(), Some("bug"));
        assert_eq!(
            created.task.description,
            "## Steps\n\n1. Open\n\n## Extra\n\nx\n"
        );
        let warnings = engine.structure_warnings(&created).unwrap();
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("Extra"));

        let updated = engine
            .update_task(
                &created.task.id,
                Some(&p1.uid),
                UpdateTaskInput {
                    description: Some("## Steps\n1. \n\n## Expected\nNo crash".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(updated.task.description, "## Expected\n\nNo crash\n");
        assert!(engine.structure_warnings(&updated).unwrap().is_empty());
    }

    #[test]
    fn deferral_note_requires_a_parked_task_and_a_value() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        let created = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Retry pass".to_string(),
                ..Default::default()
            })
            .unwrap();
        let note = |why: Option<&str>, trigger: Option<&str>| DeferralNoteInput {
            why_deferred: why.map(str::to_string),
            trigger: trigger.map(str::to_string),
            author: "agent".to_string(),
            author_type: AuthorType::Agent,
            reasoning_effort: None,
        };
        assert!(
            engine
                .add_deferral_note(&created.task.id, None, note(Some("Rare"), None))
                .is_err()
        );
        let parked = engine
            .update_task(
                &created.task.id,
                None,
                UpdateTaskInput {
                    status: Some(PARKED_STATUS_ID.to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(parked.status_group, StatusGroup::Parked);
        assert!(
            engine
                .add_deferral_note(&created.task.id, None, note(Some("  "), None))
                .is_err()
        );
        let noted = engine
            .add_deferral_note(
                &created.task.id,
                None,
                note(
                    Some("Transient failures\nare rare"),
                    Some("Logged failures rise"),
                ),
            )
            .unwrap();
        assert_eq!(
            noted.task.comments.last().unwrap().body,
            "**Deferred**\n\n- **Why Deferred:** Transient failures\n  are rare\n- **Trigger:** Logged failures rise"
        );
        assert_eq!(
            deferral_comment_body(Some("- Rare\n\n- Slow"), Some("Then:\n1. ask")).unwrap(),
            "**Deferred**\n\n- **Why Deferred:**\n  - Rare\n\n  - Slow\n- **Trigger:** Then:\n  1. ask"
        );
    }

    #[test]
    fn crud_templates_ready_filtering_and_closed_at_lifecycle() {
        let temp = TempDir::new().unwrap();
        let (engine, mut p1, _) = make_two_projects(&temp);

        // Configure a default project template.
        let bug_template = Template {
            id: "bug-report".to_string(),
            name: "Bug Report".to_string(),
            title_prefix: Some("[Bug] ".to_string()),
            default_type: Some("bug".to_string()),
            default_status: Some("pending".to_string()),
            default_priority: Some(8),
            default_labels: vec!["quick-win".to_string()],
            discard_untouched_body: false,
            enforce_structure: false,
            allow_empty_headers: false,
            default_subproject: None,
            checks: Vec::new(),
            body: "## Steps\n1. ".to_string(),
        };
        p1 = engine
            .upsert_project_template(&p1.uid, bug_template)
            .unwrap();
        let mut cfg = p1.config.clone();
        cfg.default_template = Some("bug-report".to_string());
        engine.update_project_config(&p1.uid, cfg).unwrap();

        let t1 = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Fix refresh race".to_string(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(t1.task.id, "KOTO-001");
        assert_eq!(t1.task.title, "[Bug] Fix refresh race");
        assert_eq!(t1.task.task_type, "bug");
        assert_eq!(t1.task.priority, 8);
        assert!(t1.task.labels.contains(&"quick-win".to_string()));

        // T2 is blocked by T1 and has higher priority, so ready_tasks must still exclude T2.
        let t2 = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Verify UI refresh".to_string(),
                priority: Some(10),
                blocked_by: Some(vec![t1.task.id.clone()]),
                ..Default::default()
            })
            .unwrap();
        let ready = engine.ready_tasks(Some(&p1.uid), None).unwrap();
        assert_eq!(
            ready.iter().map(|r| r.task.id.as_str()).collect::<Vec<_>>(),
            vec!["KOTO-001"]
        );

        // An ongoing task never enters the ready queue, however high its priority.
        let ongoing = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Keep shared components aligned".to_string(),
                priority: Some(10),
                labels: Some(vec![crate::model::LABEL_ONGOING.to_string()]),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(engine.ready_tasks(Some(&p1.uid), None).unwrap().len(), 1);
        engine.delete_task(&ongoing.task.id, Some(&p1.uid)).unwrap();

        // Closing T1 sets closed_at and unblocks T2.
        let t1_done = engine
            .update_task(
                &t1.task.id,
                Some(&p1.uid),
                UpdateTaskInput {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(t1_done.task.closed_at.is_some());

        let ready_after = engine.ready_tasks(Some(&p1.uid), None).unwrap();
        assert_eq!(
            ready_after
                .iter()
                .map(|r| r.task.id.as_str())
                .collect::<Vec<_>>(),
            vec![t2.task.id.as_str()]
        );

        // Reopening T1 clears closed_at.
        let t1_reopened = engine
            .update_task(
                &t1.task.id,
                Some(&p1.uid),
                UpdateTaskInput {
                    status: Some("current".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(t1_reopened.task.closed_at, None);
    }

    #[test]
    fn fractional_reorder_touches_only_moved_task_file() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);

        let a = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "First".to_string(),
                status: Some("pending".to_string()),
                ..Default::default()
            })
            .unwrap();
        let b = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Second".to_string(),
                status: Some("pending".to_string()),
                ..Default::default()
            })
            .unwrap();
        let c = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Third".to_string(),
                status: Some("pending".to_string()),
                ..Default::default()
            })
            .unwrap();

        let before_a = engine.get_task(&a.task.id, Some(&p1.uid)).unwrap().task;
        let before_b = engine.get_task(&b.task.id, Some(&p1.uid)).unwrap().task;

        let reordered = engine
            .reorder_task(ReorderTaskInput {
                project_uid: p1.uid.clone(),
                task_id: c.task.id.clone(),
                target_status: "pending".to_string(),
                prev_order: Some(a.task.order),
                next_order: Some(b.task.order),
            })
            .unwrap();

        assert_eq!(
            reordered
                .iter()
                .map(|r| r.task.id.as_str())
                .collect::<Vec<_>>(),
            vec![a.task.id.as_str(), c.task.id.as_str(), b.task.id.as_str()]
        );
        // Untouched siblings remain unchanged in SQLite.
        assert_eq!(
            engine.get_task(&a.task.id, Some(&p1.uid)).unwrap().task,
            before_a
        );
        assert_eq!(
            engine.get_task(&b.task.id, Some(&p1.uid)).unwrap().task,
            before_b
        );
    }

    #[test]
    fn cross_project_move_preserves_aliases_maps_types_and_rewrites_mentions() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, p2) = make_two_projects(&temp);

        // Give P1 a custom type absent from P2 to verify fallback warning + label preservation.
        let mut p1_cfg = p1.config.clone();
        p1_cfg.types.push(TypeDef {
            id: "audio".to_string(),
            label: "Audio".to_string(),
            color: None,
        });
        engine.update_project_config(&p1.uid, p1_cfg).unwrap();

        let moved_src = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Voice clip normalization".to_string(),
                task_type: Some("audio".to_string()),
                status: Some("current".to_string()),
                ..Default::default()
            })
            .unwrap();

        let ref_task = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "UI integration".to_string(),
                description: Some(format!("Depends on @{}", moved_src.task.id)),
                ..Default::default()
            })
            .unwrap();
        engine
            .add_comment(
                &ref_task.task.id,
                Some(&p1.uid),
                AddCommentInput {
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    body: format!("Follow-up on @{} later.", moved_src.task.id),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();

        let res = engine
            .move_task(MoveTaskInput {
                task_id: moved_src.task.id.clone(),
                target_project_uid: p2.uid.clone(),
                rewrite_mentions: true,
            })
            .unwrap();

        assert_eq!(res.old_id, "KOTO-001");
        assert_eq!(res.new_id, "TSUN-001");
        assert_eq!(res.task.aliases, vec!["KOTO-001"]);
        assert!(res.task.labels.contains(&"audio".to_string()));
        assert!(!res.warnings.is_empty());
        assert_eq!(res.rewritten_task_ids, vec!["KOTO-002"]);

        // Task moved to target project and old ID resolves globally as alias.
        assert!(engine.get_task("KOTO-001", Some(&p1.uid)).is_err());
        assert!(engine.get_task("TSUN-001", Some(&p2.uid)).is_ok());
        assert_eq!(
            engine.get_task("KOTO-001", None).unwrap().task.id,
            "TSUN-001"
        );

        let detail = engine.get_task_detail("KOTO-002", Some(&p1.uid)).unwrap();
        assert!(detail.record.task.description.contains("@TSUN-001"));
        assert!(detail.record.task.comments[0].body.contains("@TSUN-001"));
        assert_eq!(detail.mentions[0].id, "TSUN-001");
    }

    #[test]
    fn subprojects_are_set_filtered_cleared_and_dropped_on_move() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koto = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        let tsun = engine
            .init_project(&temp.path().join("Tsundoku"), "Tsundoku", "TSUN")
            .unwrap();
        let mut config = koto.config.clone();
        config.subprojects = vec![
            crate::model::SubprojectDef {
                id: "android".to_string(),
                name: "Android App".to_string(),
                folder: Some("android".to_string()),
                description: Some("Kotlin client".to_string()),
                icon: None,
                archived: false,
            },
            crate::model::SubprojectDef {
                id: "script".to_string(),
                name: "Companion Script".to_string(),
                folder: None,
                description: None,
                icon: None,
                archived: false,
            },
        ];
        config.templates = vec![Template {
            id: "android-bug".to_string(),
            name: "Android Bug".to_string(),
            default_subproject: Some("android".to_string()),
            checks: Vec::new(),
            ..Default::default()
        }];
        engine
            .update_project_config(&koto.uid, config.clone())
            .unwrap();

        // By name, by template default, and unknown.
        let by_name = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Script crash".to_string(),
                subproject: Some("companion script".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(by_name.task.subproject.as_deref(), Some("script"));
        let from_template = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Back button".to_string(),
                template_id: Some("android-bug".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(from_template.task.subproject.as_deref(), Some("android"));
        assert!(
            engine
                .create_task(CreateTaskInput {
                    project_uid: koto.uid.clone(),
                    title: "Nope".to_string(),
                    subproject: Some("ios".to_string()),
                    ..Default::default()
                })
                .is_err()
        );
        let whole = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Whole project".to_string(),
                ..Default::default()
            })
            .unwrap();

        // Each subproject counts its own open tasks; the whole-project task counts in neither.
        let summary = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == koto.uid)
            .unwrap();
        let open_in = |id: &str| {
            summary
                .subproject_counts
                .iter()
                .find(|c| c.subproject == id)
                .map(|c| c.triage + c.pending + c.active + c.review)
        };
        assert_eq!(summary.subproject_counts.len(), 2);
        assert_eq!(open_in("android"), Some(1));
        assert_eq!(open_in("script"), Some(1));
        assert_eq!(summary.open_count, 3);

        let detail = engine
            .get_task_detail(&from_template.task.id, None)
            .unwrap();
        assert_eq!(
            detail.subproject.and_then(|s| s.folder).as_deref(),
            Some("android")
        );

        let only_none = engine
            .list_tasks(TaskFilter {
                project_uid: Some(koto.uid.clone()),
                subproject: Some("none".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(only_none.len(), 1);
        assert_eq!(only_none[0].task.id, whole.task.id);

        let cleared = engine
            .update_task(
                &by_name.task.id,
                None,
                UpdateTaskInput {
                    subproject: Some(None),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(cleared.task.subproject, None);

        // Removing a subproject in settings leaves its tasks without one.
        config.subprojects.retain(|s| s.id != "android");
        config.templates.clear();
        engine.update_project_config(&koto.uid, config).unwrap();
        assert_eq!(
            engine
                .get_task(&from_template.task.id, None)
                .unwrap()
                .task
                .subproject,
            None
        );

        let reassigned = engine
            .update_task(
                &whole.task.id,
                None,
                UpdateTaskInput {
                    subproject: Some(Some("script".to_string())),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(reassigned.task.subproject.as_deref(), Some("script"));
        let moved = engine
            .move_task(MoveTaskInput {
                task_id: whole.task.id.clone(),
                target_project_uid: tsun.uid.clone(),
                rewrite_mentions: false,
            })
            .unwrap();
        assert_eq!(moved.task.subproject, None);
    }

    #[test]
    fn ready_queue_leaves_concerns_out() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koto = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        for (title, task_type) in [("Work", "task"), ("Library path may vanish", "concern")] {
            engine
                .create_task(CreateTaskInput {
                    project_uid: koto.uid.clone(),
                    title: title.to_string(),
                    task_type: Some(task_type.to_string()),
                    ..Default::default()
                })
                .unwrap();
        }
        let ready = engine.ready_tasks(Some(&koto.uid), None).unwrap();
        assert_eq!(ready.len(), 1);
        assert_eq!(ready[0].task.title, "Work");
    }

    #[test]
    fn status_and_type_resolution_matches_labels_and_separators() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let mut koto = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        koto.config.types.push(TypeDef {
            id: "tech-debt".to_string(),
            label: "Tech Debt".to_string(),
            color: None,
        });
        let koto = engine
            .update_project_config(&koto.uid, koto.config)
            .unwrap();

        let created = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Clean up legacy adapter".to_string(),
                task_type: Some("tech_debt".to_string()),
                status: Some("in_progress".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(created.task.task_type, "tech-debt");
        assert_eq!(created.task.status, "current");
        assert_eq!(created.status_group, StatusGroup::Active);

        for variant in ["current", "In Progress", "in_progress", "in-progress"] {
            let updated = engine
                .update_task(
                    &created.task.id,
                    Some(&koto.uid),
                    UpdateTaskInput {
                        status: Some(variant.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap();
            assert_eq!(updated.task.status, "current");
            assert_eq!(updated.status_group, StatusGroup::Active);

            let filtered = engine
                .list_tasks(TaskFilter {
                    project_uid: Some(koto.uid.clone()),
                    status: Some(variant.to_string()),
                    task_type: Some("Tech Debt".to_string()),
                    ..Default::default()
                })
                .unwrap();
            assert_eq!(filtered.len(), 1);
            assert_eq!(filtered[0].task.id, created.task.id);
        }

        for variant in ["feature", "Feature", "tech_debt", "tech-debt", "Tech Debt"] {
            assert!(resolve_type_id(&koto.config, variant).is_ok());
        }

        let err = resolve_status_def(&koto.config, "bogus").unwrap_err();
        let message = err.to_string();
        assert!(message.contains("Valid statuses:"), "{message}");
        assert!(message.contains("current (In Progress)"), "{message}");
    }

    #[test]
    fn global_agents_md_addendum_updates_projects_and_respects_opt_out_without_leaking_notes() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, p2) = make_two_projects(&temp);
        engine.write_agents_md(&p1.uid, None).unwrap();
        engine
            .write_agents_md(&p2.uid, Some("- P2 note.".to_string()))
            .unwrap();

        let mut settings = engine.get_settings().unwrap();
        settings.global_agent_notes = Some("- Global rule A.\n- Global rule B.".to_string());
        engine.save_settings(&settings).unwrap();

        assert_eq!(
            engine.preview_agents_md(&p1.uid).unwrap().action,
            crate::agents_md::AgentsMdAction::Update
        );
        assert_eq!(
            engine.preview_agents_md(&p2.uid).unwrap().action,
            crate::agents_md::AgentsMdAction::Update
        );

        engine.update_all_agents_md().unwrap();
        let p1_agents = fs::read_to_string(Path::new(&p1.path).join("AGENTS.md")).unwrap();
        assert!(p1_agents.contains("- Global rule A.\n- Global rule B.\n<!-- koma:end -->"));

        // Edit the global addendum: Update All updates cleanly without moving retired global lines into agent_notes.
        let mut settings = engine.get_settings().unwrap();
        settings.global_agent_notes = Some("- Global rule A.".to_string());
        engine.save_settings(&settings).unwrap();
        assert_eq!(
            engine.preview_agents_md(&p1.uid).unwrap().custom_lines,
            Vec::<String>::new()
        );
        engine.update_all_agents_md().unwrap();
        assert_eq!(
            engine.require_project(&p1.uid).unwrap().config.agent_notes,
            None
        );

        // Opting out p2 removes the global addendum without copying it into p2's agent_notes.
        let mut p2_cfg = engine.require_project(&p2.uid).unwrap().config;
        p2_cfg.skip_global_agent_notes = true;
        engine.update_project_config(&p2.uid, p2_cfg).unwrap();
        assert!(
            engine
                .preview_agents_md(&p2.uid)
                .unwrap()
                .custom_lines
                .is_empty()
        );
        engine.update_all_agents_md().unwrap();
        let p2_after = engine.require_project(&p2.uid).unwrap().config;
        assert_eq!(p2_after.agent_notes.as_deref(), Some("- P2 note."));
        let p2_agents = fs::read_to_string(Path::new(&p2.path).join("AGENTS.md")).unwrap();
        assert!(!p2_agents.contains("- Global rule A."));
        assert!(p2_agents.contains("- P2 note."));
    }

    #[test]
    fn explicit_type_picks_matching_template_and_repairs_mismatched_templates() {
        let temp = TempDir::new().unwrap();
        let (engine, p1, _) = make_two_projects(&temp);
        let mut cfg = engine.require_project(&p1.uid).unwrap().config;
        cfg.default_template = Some("feature".to_string());
        engine.update_project_config(&p1.uid, cfg).unwrap();

        // Creating a concern without template_id selects the built-in concern template, not feature.
        let concern = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Watcher delay".to_string(),
                task_type: Some("concern".to_string()),
                description: Some("## Observation\n\nMay miss bursts.".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(concern.task.template.as_deref(), Some("concern"));
        assert!(engine.structure_warnings(&concern).unwrap().is_empty());

        // Custom type with no matching template ignores conflicting default_template ("feature").
        let mut cfg = engine.require_project(&p1.uid).unwrap().config;
        cfg.types.push(TypeDef {
            id: "spike".to_string(),
            label: "Spike".to_string(),
            color: None,
        });
        engine.update_project_config(&p1.uid, cfg).unwrap();
        let spike = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Prototype layout".to_string(),
                task_type: Some("spike".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(spike.task.template, None);

        // A task with a mismatched stored template (concern + template "feature") is ignored on
        // read and repaired on update_task, while changing type updates template to match.
        let corrupted = engine
            .create_task(CreateTaskInput {
                project_uid: p1.uid.clone(),
                title: "Old concern".to_string(),
                task_type: Some("concern".to_string()),
                template_id: Some("feature".to_string()),
                description: Some("## Observation\n\nLegacy.".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert!(engine.structure_warnings(&corrupted).unwrap().is_empty());
        assert_eq!(
            engine.task_template(&corrupted).unwrap().map(|t| t.id),
            Some("concern".to_string())
        );

        let repaired = engine
            .update_task(
                &corrupted.task.id,
                Some(&p1.uid),
                UpdateTaskInput {
                    title: Some("Old concern updated".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(repaired.task.template.as_deref(), Some("concern"));

        let retyped = engine
            .update_task(
                &repaired.task.id,
                Some(&p1.uid),
                UpdateTaskInput {
                    task_type: Some("bug".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(retyped.task.template.as_deref(), Some("bug"));
    }

    #[test]
    fn excludes_concerns_from_summary_and_subproject_counts_but_tracks_activity() {
        let sandbox = TempDir::new().expect("tempdir");
        let proj_dir = sandbox.path().join("SummaryProj");
        let engine = Engine::open_in_memory().expect("engine");
        let proj = engine
            .init_project(&proj_dir, "SummaryProj", "SUM")
            .unwrap();

        let mut config = proj.config.clone();
        config.subprojects.push(crate::model::SubprojectDef {
            id: "ui".to_string(),
            name: "UI".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        });
        engine.update_project_config(&proj.uid, config).unwrap();

        // One regular pending task in the UI subproject.
        engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Normal task".to_string(),
                status: Some("pending".to_string()),
                subproject: Some("ui".to_string()),
                ..Default::default()
            })
            .unwrap();

        // Concerns across triage, pending, active, and review (some with subproject).
        for (status, sub) in [
            ("triage", Some("ui")),
            ("pending", None),
            ("current", Some("ui")),
            ("review", Some("ui")),
        ] {
            engine
                .create_task(CreateTaskInput {
                    project_uid: proj.uid.clone(),
                    title: format!("Concern in {status}"),
                    task_type: Some("concern".to_string()),
                    status: Some(status.to_string()),
                    subproject: sub.map(str::to_string),
                    ..Default::default()
                })
                .unwrap();
        }

        let summary = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == proj.uid)
            .unwrap();
        assert_eq!(summary.open_count, 1);
        assert_eq!(summary.triage_count, 0);
        assert_eq!(summary.active_count, 0);
        assert_eq!(summary.review_count, 0);
        assert!(summary.last_activity.is_some());
        let ui_counts = summary
            .subproject_counts
            .iter()
            .find(|c| c.subproject == "ui")
            .unwrap();
        assert_eq!(ui_counts.triage, 0);
        assert_eq!(ui_counts.pending, 1);
        assert_eq!(ui_counts.active, 0);
        assert_eq!(ui_counts.review, 0);
        assert!(summary.path_exists);
    }

    #[test]
    fn update_project_applies_atomic_subproject_batches_and_template_updates() {
        use crate::model::{
            AddSubprojectInput, RemoveSubprojectInput, SubprojectsPatch, UpdateSubprojectInput,
        };

        let sandbox = TempDir::new().expect("tempdir");
        let proj_dir = sandbox.path().join("BatchProj");
        let engine = Engine::open_in_memory().expect("engine");
        let proj = engine.init_project(&proj_dir, "BatchProj", "BAT").unwrap();

        // Batch add with auto-slug, explicit ID, and reserved "none" rejection.
        assert!(
            engine
                .update_project(
                    &proj.uid,
                    UpdateProjectInput {
                        subprojects: Some(SubprojectsPatch {
                            add: vec![
                                AddSubprojectInput {
                                    name: "Valid Area".to_string(),
                                    ..Default::default()
                                },
                                AddSubprojectInput {
                                    id: Some("none".to_string()),
                                    name: "Reserved".to_string(),
                                    ..Default::default()
                                },
                            ],
                            ..Default::default()
                        }),
                    },
                )
                .is_err()
        );
        // Atomic: nothing written when a batch entry fails validation.
        assert!(
            engine
                .require_project(&proj.uid)
                .unwrap()
                .config
                .subprojects
                .is_empty()
        );

        let added = engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        add: vec![
                            AddSubprojectInput {
                                name: "Audio Engine".to_string(),
                                folder: Some("src/audio".to_string()),
                                description: Some("Playback pipeline".to_string()),
                                ..Default::default()
                            },
                            AddSubprojectInput {
                                id: Some("ui".to_string()),
                                name: "UI".to_string(),
                                ..Default::default()
                            },
                        ],
                        ..Default::default()
                    }),
                },
            )
            .unwrap();
        assert_eq!(added.added, vec!["audio-engine", "ui"]);
        assert_eq!(added.subprojects.len(), 2);

        // Attach a template default_subproject and tasks.
        let mut cfg = engine.require_project(&proj.uid).unwrap().config;
        cfg.templates.push(Template {
            id: "audio-tpl".to_string(),
            name: "Audio".to_string(),
            title_prefix: None,
            default_type: Some("feature".to_string()),
            default_status: Some("pending".to_string()),
            default_priority: None,
            default_labels: Vec::new(),
            body: String::new(),
            discard_untouched_body: false,
            enforce_structure: false,
            allow_empty_headers: false,
            default_subproject: Some("audio-engine".to_string()),
            checks: Vec::new(),
        });
        engine.update_project_config(&proj.uid, cfg).unwrap();

        let task_a = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Audio task".to_string(),
                subproject: Some("audio-engine".to_string()),
                ..Default::default()
            })
            .unwrap();
        let task_ui = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "UI task".to_string(),
                subproject: Some("ui".to_string()),
                ..Default::default()
            })
            .unwrap();

        // Removing a subproject that still has tasks refuses by default.
        assert!(
            engine
                .update_project(
                    &proj.uid,
                    UpdateProjectInput {
                        subprojects: Some(SubprojectsPatch {
                            remove: vec![RemoveSubprojectInput {
                                id: "audio-engine".to_string(),
                                ..Default::default()
                            }],
                            ..Default::default()
                        }),
                    },
                )
                .is_err()
        );

        let batch = engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        add: vec![AddSubprojectInput {
                            id: Some("core-audio".to_string()),
                            name: "Core Audio".to_string(),
                            ..Default::default()
                        }],
                        update: vec![UpdateSubprojectInput {
                            id: "Audio Engine".to_string(),
                            folder: Some(None),
                            description: Some(Some("Updated".to_string())),
                            ..Default::default()
                        }],
                        remove: vec![
                            RemoveSubprojectInput {
                                id: "audio-engine".to_string(),
                                move_to: Some("core-audio".to_string()),
                                ..Default::default()
                            },
                            RemoveSubprojectInput {
                                id: "ui".to_string(),
                                on_tasks: Some(SubprojectTaskHandling::Clear),
                                ..Default::default()
                            },
                        ],
                    }),
                },
            )
            .unwrap();
        assert_eq!(batch.added, vec!["core-audio"]);
        assert_eq!(batch.updated, vec!["audio-engine"]);
        assert_eq!(batch.removed, vec!["audio-engine", "ui"]);
        assert_eq!(batch.tasks_updated, 2);
        assert_eq!(batch.templates_updated, 1);
        assert_eq!(batch.subprojects.len(), 1);
        assert_eq!(batch.subprojects[0].id, "core-audio");

        assert_eq!(
            engine
                .get_task(&task_a.task.id, Some(&proj.uid))
                .unwrap()
                .task
                .subproject
                .as_deref(),
            Some("core-audio")
        );
        assert_eq!(
            engine
                .get_task(&task_ui.task.id, Some(&proj.uid))
                .unwrap()
                .task
                .subproject,
            None
        );
        assert_eq!(
            engine.require_project(&proj.uid).unwrap().config.templates[0]
                .default_subproject
                .as_deref(),
            Some("core-audio")
        );
    }

    #[test]
    fn archiving_and_unarchiving_subproject_preserves_tasks_and_hides_from_prime() {
        use crate::model::{AddSubprojectInput, SubprojectsPatch, UpdateSubprojectInput};
        let sandbox = TempDir::new().expect("tempdir");
        let proj_dir = sandbox.path().join("ArchProj");
        let engine = Engine::open_in_memory().expect("engine");
        let proj = engine.init_project(&proj_dir, "ArchProj", "ARCH").unwrap();

        engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        add: vec![
                            AddSubprojectInput {
                                id: Some("legacy-ui".to_string()),
                                name: "Legacy UI".to_string(),
                                ..Default::default()
                            },
                            AddSubprojectInput {
                                id: Some("core".to_string()),
                                name: "Core".to_string(),
                                ..Default::default()
                            },
                        ],
                        ..Default::default()
                    }),
                },
            )
            .unwrap();

        let task = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Open legacy task".to_string(),
                status: Some("pending".to_string()),
                subproject: Some("legacy-ui".to_string()),
                ..Default::default()
            })
            .unwrap();

        // Archive legacy-ui.
        engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        update: vec![UpdateSubprojectInput {
                            id: "legacy-ui".to_string(),
                            archived: Some(true),
                            ..Default::default()
                        }],
                        ..Default::default()
                    }),
                },
            )
            .unwrap();

        // Stored ProjectConfig persists archived: true.
        let serialized =
            serde_json::to_string(&engine.require_project(&proj.uid).unwrap().config).unwrap();
        assert!(
            serialized.contains("\"archived\": true") || serialized.contains("\"archived\":true")
        );

        // Task keeps its subproject tag and remains visible in parent list, open_count, and ready queue.
        let detail = engine.get_task(&task.task.id, Some(&proj.uid)).unwrap();
        assert_eq!(detail.task.subproject.as_deref(), Some("legacy-ui"));
        let all_open = engine
            .list_tasks(crate::model::TaskFilter {
                project_uid: Some(proj.uid.clone()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(all_open.len(), 1);
        let ready = engine.ready_tasks(Some(&proj.uid), None).unwrap();
        assert_eq!(ready.len(), 1);

        let summary = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == proj.uid)
            .unwrap();
        assert_eq!(summary.open_count, 1);
        assert!(
            summary
                .config
                .subprojects
                .iter()
                .any(|s| s.id == "legacy-ui" && s.archived)
        );

        // build_prime omits archived subprojects from payload and markdown.
        let (prime, prime_md) = crate::prime::build_prime(&engine, &proj_dir, None, false).unwrap();
        let prime_subs = &prime.active_project.unwrap().subprojects;
        assert_eq!(prime_subs.len(), 1);
        assert_eq!(prime_subs[0].id, "core");
        assert!(!prime_md.contains("legacy-ui"));
        assert!(prime_md.contains("core"));

        // Unarchive legacy-ui; archived field is omitted on disk and returns in prime.
        engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        update: vec![UpdateSubprojectInput {
                            id: "legacy-ui".to_string(),
                            archived: Some(false),
                            ..Default::default()
                        }],
                        ..Default::default()
                    }),
                },
            )
            .unwrap();

        let serialized_after =
            serde_json::to_string(&engine.require_project(&proj.uid).unwrap().config).unwrap();
        assert!(!serialized_after.contains("archived"));
        let (prime_after, _) = crate::prime::build_prime(&engine, &proj_dir, None, false).unwrap();
        assert_eq!(prime_after.active_project.unwrap().subprojects.len(), 2);
    }

    #[test]
    fn preview_and_delete_subproject_supports_clear_move_and_delete_policies() {
        use crate::model::{AddSubprojectInput, SubprojectsPatch};
        let sandbox = TempDir::new().expect("tempdir");
        let proj_dir = sandbox.path().join("DelProj");
        let engine = Engine::open_in_memory().expect("engine");
        let proj = engine.init_project(&proj_dir, "DelProj", "DEL").unwrap();

        // Create a real source folder on disk to verify deleting a subproject never removes it.
        let audio_src = proj_dir.join("apps").join("audio");
        fs::create_dir_all(&audio_src).unwrap();
        fs::write(audio_src.join("keep.txt"), "keep").unwrap();

        engine
            .update_project(
                &proj.uid,
                UpdateProjectInput {
                    subprojects: Some(SubprojectsPatch {
                        add: vec![
                            AddSubprojectInput {
                                id: Some("empty".to_string()),
                                name: "Empty".to_string(),
                                ..Default::default()
                            },
                            AddSubprojectInput {
                                id: Some("audio".to_string()),
                                name: "Audio".to_string(),
                                folder: Some("apps/audio".to_string()),
                                ..Default::default()
                            },
                            AddSubprojectInput {
                                id: Some("ui".to_string()),
                                name: "UI".to_string(),
                                ..Default::default()
                            },
                        ],
                        ..Default::default()
                    }),
                },
            )
            .unwrap();

        let empty_preview = engine
            .preview_delete_subproject(&proj.uid, "empty")
            .unwrap();
        assert_eq!(empty_preview.total_tasks, 0);

        // Attach a template pointing to audio.
        let mut cfg = engine.require_project(&proj.uid).unwrap().config;
        cfg.templates.push(Template {
            id: "audio-tpl".to_string(),
            name: "Audio".to_string(),
            title_prefix: None,
            default_type: Some("feature".to_string()),
            default_status: Some("pending".to_string()),
            default_priority: None,
            default_labels: Vec::new(),
            body: String::new(),
            discard_untouched_body: false,
            enforce_structure: false,
            allow_empty_headers: false,
            default_subproject: Some("audio".to_string()),
            checks: Vec::new(),
        });
        engine.update_project_config(&proj.uid, cfg).unwrap();

        let open_task = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Open audio".to_string(),
                subproject: Some("audio".to_string()),
                ..Default::default()
            })
            .unwrap();
        let concern_task = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Audio concern".to_string(),
                task_type: Some("concern".to_string()),
                subproject: Some("audio".to_string()),
                ..Default::default()
            })
            .unwrap();
        let parked_task = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Parked audio".to_string(),
                status: Some("parked".to_string()),
                subproject: Some("audio".to_string()),
                ..Default::default()
            })
            .unwrap();
        let done_task = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Done audio".to_string(),
                status: Some("done".to_string()),
                subproject: Some("audio".to_string()),
                ..Default::default()
            })
            .unwrap();

        engine
            .add_task_file(
                &open_task.task.id,
                Some(&proj.uid),
                crate::model::AddTaskFileInput {
                    new_file: Some("notes.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        engine
            .add_task_file(
                &done_task.task.id,
                Some(&proj.uid),
                crate::model::AddTaskFileInput {
                    new_file: Some("done-notes.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let preview = engine
            .preview_delete_subproject(&proj.uid, "audio")
            .unwrap();
        assert_eq!(preview.total_tasks, 4);
        assert_eq!(preview.open_tasks, 2);
        assert_eq!(preview.parked_tasks, 1);
        assert_eq!(preview.done_tasks, 1);
        assert_eq!(preview.non_done_files_count, 1);
        assert_eq!(preview.done_files_count, 1);

        // Moving to missing or self fails validation without deleting anything.
        assert!(
            engine
                .delete_subproject(
                    &proj.uid,
                    DeleteSubprojectInput {
                        subproject_id: "audio".to_string(),
                        tasks: DeleteSubprojectTasks::Move {
                            target: "audio".to_string(),
                        },
                    },
                )
                .is_err()
        );

        // Delete keeping Done tasks and leaving files folder on disk.
        let del_result = engine
            .delete_subproject(
                &proj.uid,
                DeleteSubprojectInput {
                    subproject_id: "audio".to_string(),
                    tasks: DeleteSubprojectTasks::Delete {
                        include_done: false,
                        delete_files: false,
                    },
                },
            )
            .unwrap();
        assert_eq!(del_result.removed_subproject_id, "audio");
        assert_eq!(del_result.tasks_deleted, 3);
        assert_eq!(del_result.tasks_reassigned, 1);
        assert_eq!(del_result.task_files_deleted, 0);
        assert_eq!(del_result.templates_updated, 1);
        assert!(audio_src.join("keep.txt").is_file());
        assert!(
            crate::task_files::owned_task_files_dir(
                engine.data_dir(),
                &proj.uid,
                &proj_dir,
                &open_task.task.id
            )
            .is_dir()
        );
        assert!(
            engine
                .get_task(&open_task.task.id, Some(&proj.uid))
                .is_err()
        );
        assert!(
            engine
                .get_task(&concern_task.task.id, Some(&proj.uid))
                .is_err()
        );
        assert!(
            engine
                .get_task(&parked_task.task.id, Some(&proj.uid))
                .is_err()
        );
        assert_eq!(
            engine
                .get_task(&done_task.task.id, Some(&proj.uid))
                .unwrap()
                .task
                .subproject,
            None
        );
        assert_eq!(
            engine.require_project(&proj.uid).unwrap().config.templates[0].default_subproject,
            None
        );

        // Verify Move and Clear, plus Delete with include_done + delete_files.
        let ui_done = engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Done UI".to_string(),
                status: Some("done".to_string()),
                subproject: Some("ui".to_string()),
                ..Default::default()
            })
            .unwrap();
        engine
            .add_task_file(
                &ui_done.task.id,
                Some(&proj.uid),
                crate::model::AddTaskFileInput {
                    new_file: Some("ui.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let moved = engine
            .delete_subproject(
                &proj.uid,
                DeleteSubprojectInput {
                    subproject_id: "ui".to_string(),
                    tasks: DeleteSubprojectTasks::Move {
                        target: "empty".to_string(),
                    },
                },
            )
            .unwrap();
        assert_eq!(moved.tasks_reassigned, 1);
        assert_eq!(
            engine
                .get_task(&ui_done.task.id, Some(&proj.uid))
                .unwrap()
                .task
                .subproject
                .as_deref(),
            Some("empty")
        );

        let wiped = engine
            .delete_subproject(
                &proj.uid,
                DeleteSubprojectInput {
                    subproject_id: "empty".to_string(),
                    tasks: DeleteSubprojectTasks::Delete {
                        include_done: true,
                        delete_files: true,
                    },
                },
            )
            .unwrap();
        assert_eq!(wiped.tasks_deleted, 1);
        assert_eq!(wiped.task_files_deleted, 1);
        assert!(
            !crate::task_files::owned_task_files_dir(
                engine.data_dir(),
                &proj.uid,
                &proj_dir,
                &ui_done.task.id
            )
            .is_dir()
        );
    }

    #[test]
    fn agent_ready_and_unready_counts_exclude_blocked_active_and_concerns() {
        let temp = TempDir::new().unwrap();
        let (engine, alpha, beta) = make_two_projects(&temp);

        let mut config = alpha.config.clone();
        config.subprojects.push(SubprojectDef {
            id: "ui".to_string(),
            name: "UI".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        });
        engine.update_project_config(&alpha.uid, config).unwrap();

        let blocker = engine
            .create_task(CreateTaskInput {
                project_uid: beta.uid.clone(),
                title: "Upstream blocker".to_string(),
                status: Some("pending".to_string()),
                ..Default::default()
            })
            .unwrap();

        engine
            .create_task(CreateTaskInput {
                project_uid: alpha.uid.clone(),
                title: "Ready pending".to_string(),
                status: Some("pending".to_string()),
                labels: Some(vec!["Agent-Ready".to_string()]),
                subproject: Some("ui".to_string()),
                ..Default::default()
            })
            .unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: alpha.uid.clone(),
                title: "Unready triage".to_string(),
                status: Some("triage".to_string()),
                subproject: Some("ui".to_string()),
                ..Default::default()
            })
            .unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: alpha.uid.clone(),
                title: "Blocked ready".to_string(),
                status: Some("pending".to_string()),
                labels: Some(vec!["agent-ready".to_string()]),
                blocked_by: Some(vec![blocker.task.id.clone()]),
                ..Default::default()
            })
            .unwrap();
        // Excluded statuses and concern type.
        for (status, task_type) in [
            ("current", "feature"),
            ("review", "feature"),
            ("done", "feature"),
            ("parked", "feature"),
            ("pending", "concern"),
        ] {
            engine
                .create_task(CreateTaskInput {
                    project_uid: alpha.uid.clone(),
                    title: format!("Excluded {status} {task_type}"),
                    status: Some(status.to_string()),
                    task_type: Some(task_type.to_string()),
                    labels: Some(vec!["agent-ready".to_string()]),
                    ..Default::default()
                })
                .unwrap();
        }

        let summary_before = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == alpha.uid)
            .unwrap();
        assert_eq!(summary_before.agent_ready_count, 1);
        assert_eq!(summary_before.agent_unready_count, 1);
        let ui_before = summary_before
            .subproject_counts
            .iter()
            .find(|c| c.subproject == "ui")
            .unwrap();
        assert_eq!(ui_before.agent_ready, 1);
        assert_eq!(ui_before.agent_unready, 1);

        // Completing the cross-project blocker unblocks the task into agent_ready_count.
        engine
            .update_task(
                &blocker.task.id,
                Some(&beta.uid),
                UpdateTaskInput {
                    status: Some("done".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let summary_after = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == alpha.uid)
            .unwrap();
        assert_eq!(summary_after.agent_ready_count, 2);
        assert_eq!(summary_after.agent_unready_count, 1);
    }

    #[test]
    fn project_summary_tracks_pending_count_and_scoped_last_activity() {
        let dir = TempDir::new().unwrap();
        let db = dir.path().join("koma.db");
        let proj_dir = dir.path().join("scoped");
        let engine = Engine::open(&db).unwrap();
        let project = engine.init_project(&proj_dir, "Scoped", "SCP").unwrap();

        let mut config = project.config.clone();
        for id in ["ui", "docs"] {
            config.subprojects.push(crate::model::SubprojectDef {
                id: id.to_string(),
                name: id.to_string(),
                folder: None,
                description: None,
                icon: None,
                archived: false,
            });
        }
        engine.update_project_config(&project.uid, config).unwrap();

        let make = |title: &str, status: &str, task_type: &str, ts: &str| {
            let mut created = engine
                .create_task(CreateTaskInput {
                    project_uid: project.uid.clone(),
                    title: title.to_string(),
                    status: Some(status.to_string()),
                    task_type: Some(task_type.to_string()),
                    subproject: ["pending", "done"]
                        .contains(&status)
                        .then(|| "ui".to_string()),
                    ..Default::default()
                })
                .unwrap();
            let row = engine
                .db
                .list_project_tasks(&project.uid)
                .unwrap()
                .into_iter()
                .find(|r| r.task.id == created.task.id)
                .unwrap();
            created.task.updated_at = ts.to_string();
            let payload_json = serde_json::to_string(&created.task).unwrap();
            engine
                .db
                .upsert_task(&UpsertTaskParams {
                    internal_uid: &row.internal_uid,
                    project_uid: &project.uid,
                    status_group: row.status_group,
                    task: &created.task,
                    payload_json: &payload_json,
                    db_hash: &row.db_hash,
                    last_synced_hash: row.last_synced_hash.as_deref(),
                    last_synced_branch: row.last_synced_branch.as_deref(),
                    disk_hash: row.disk_hash.as_deref(),
                    disk_path: row.disk_path.as_deref(),
                    sync_state: row.sync_state,
                })
                .unwrap();
        };

        make("Triage task", "triage", "task", "2026-01-01T10:00:00Z");
        make("Pending task", "pending", "task", "2026-01-02T10:00:00Z");
        make("Active task", "current", "task", "2026-01-03T10:00:00Z");
        make("Review task", "review", "task", "2026-01-04T10:00:00Z");
        make("Done task", "done", "task", "2026-01-05T10:00:00Z");
        make("Concern task", "triage", "concern", "2026-01-06T10:00:00Z");

        let summary = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == project.uid)
            .unwrap();

        assert_eq!(summary.open_count, 4);
        assert_eq!(summary.triage_count, 1);
        assert_eq!(summary.pending_count, 1);
        assert_eq!(summary.active_count, 1);
        assert_eq!(summary.review_count, 1);
        // Subprojects count every task's activity, Done included, like the project itself.
        assert_eq!(
            summary.subproject_counts[0].last_activity.as_deref(),
            Some("2026-01-05T10:00:00Z")
        );
        assert_eq!(summary.subproject_counts[1].last_activity, None);
        assert_eq!(
            summary.last_activity.as_deref(),
            Some("2026-01-06T10:00:00Z")
        );
        assert_eq!(
            summary.open_last_activity.as_deref(),
            Some("2026-01-04T10:00:00Z")
        );
        assert_eq!(
            summary.triage_last_activity.as_deref(),
            Some("2026-01-01T10:00:00Z")
        );
        assert_eq!(
            summary.pending_last_activity.as_deref(),
            Some("2026-01-02T10:00:00Z")
        );
        assert_eq!(
            summary.active_last_activity.as_deref(),
            Some("2026-01-03T10:00:00Z")
        );
        assert_eq!(
            summary.review_last_activity.as_deref(),
            Some("2026-01-04T10:00:00Z")
        );

        // Ongoing tasks are never finished, so they add nothing to the counts.
        for status in ["pending", "review"] {
            engine
                .create_task(CreateTaskInput {
                    project_uid: project.uid.clone(),
                    title: format!("Ongoing in {status}"),
                    status: Some(status.to_string()),
                    labels: Some(vec![crate::model::LABEL_ONGOING.to_string()]),
                    ..Default::default()
                })
                .unwrap();
        }
        let with_ongoing = engine
            .list_projects_summary()
            .unwrap()
            .into_iter()
            .find(|p| p.uid == project.uid)
            .unwrap();
        assert_eq!(with_ongoing.open_count, 4);
        assert_eq!(with_ongoing.pending_count, 1);
        assert_eq!(with_ongoing.review_count, 1);
    }
}

#[cfg(test)]
mod dev_sandbox_tests {
    use super::*;

    fn sandbox_in(data: &Path) -> DevSandbox {
        DevSandbox {
            folders: vec![data.join("Projects")],
            is_test: false,
        }
    }

    #[test]
    fn dev_only_opens_projects_in_its_own_folder() {
        let data = tempfile::tempdir().unwrap();
        let real = tempfile::tempdir().unwrap();
        let db = data.path().join("koma.db");
        let real_uid = Engine::open(&db)
            .unwrap()
            .init_project(real.path(), "Real", "REAL")
            .unwrap()
            .uid;
        let real_tracker = real.path().join(".koma");
        let before = fs::read(&real_tracker).unwrap();

        let dev = Engine::open_with(&db, Some(sandbox_in(data.path()))).unwrap();
        assert!(dev.db().find_project(&real_uid).unwrap().is_none());
        assert!(dev.register_or_refresh_project(real.path(), false).is_err());
        assert!(dev.pin_project(real.path()).is_err());
        assert!(dev.add_watched_root(real.path()).is_err());
        assert!(
            dev.init_project(&real.path().join("New"), "New", "NEW")
                .is_err()
        );
        let sneaky = data.path().join("Projects").join("..").join("Elsewhere");
        assert!(dev.init_project(&sneaky, "Sneaky", "SNK").is_err());
        let beside = data.path().join("Projects Beside");
        assert!(dev.init_project(&beside, "Beside", "BES").is_err());
        assert_eq!(fs::read(&real_tracker).unwrap(), before);
        assert!(!real.path().join("New").exists());

        let own = data.path().join("Projects").join("Copy");
        let copy = dev.init_project(&own, "Copy", "COPY").unwrap();
        assert_eq!(dev.scan_watched_roots_and_register().unwrap().len(), 1);
        assert!(dev.write_agents_md(&copy.uid, None).is_err());
        assert!(!own.join("AGENTS.md").exists());
        assert!(dev.refuse_in_dev("syncs").is_err());
    }
}

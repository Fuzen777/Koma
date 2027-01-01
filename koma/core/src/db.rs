//! SQLite mirror persistence, WAL setup, schema migrations, and sanitized FTS5 search.

use std::fs;
use std::path::Path;
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, ToSql, params};

use crate::error::{KomaError, KomaResult};
use crate::id::normalize_lookup_key;
use crate::model::{
    AppSettings, ProjectConfig, StatusGroup, SyncState, Task, TaskFilter, TaskRecord,
};

const APP_SETTINGS_KEY: &str = "app_settings";

/// Monotonic SQLite mutation counter used for dirty-gated backups and multi-machine sync.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DbSyncState {
    pub mutation_seq: u64,
    pub last_mutation_at: Option<String>,
}

/// Starts the stored path of a project template, which has no folder of its own (see
/// `project_templates`). Queries across projects leave those rows out by it.
pub(crate) const TEMPLATE_PATH_PREFIX: &str = "koma-template:";

/// Stored project row hydrated from SQLite `projects`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredProject {
    pub uid: String,
    pub path: String,
    pub name: String,
    pub prefix: String,
    pub next_id: u32,
    pub config: ProjectConfig,
    pub is_pinned: bool,
    pub last_branch: Option<String>,
    pub updated_at: String,
}

/// Stored task row hydrated from SQLite `tasks` joined with project metadata.
#[derive(Debug, Clone, PartialEq)]
pub struct StoredTask {
    pub internal_uid: String,
    pub project_uid: String,
    pub project_name: String,
    pub project_prefix: String,
    pub status_group: StatusGroup,
    pub sync_state: SyncState,
    pub task: Task,
    pub db_hash: String,
    pub last_synced_hash: Option<String>,
    pub last_synced_branch: Option<String>,
    pub disk_hash: Option<String>,
    pub disk_path: Option<String>,
}

impl StoredTask {
    pub fn into_record(self) -> TaskRecord {
        TaskRecord {
            internal_uid: self.internal_uid,
            project_uid: self.project_uid,
            project_name: self.project_name,
            project_prefix: self.project_prefix,
            status_group: self.status_group,
            task: self.task,
        }
    }
}

/// Stored deletion tombstone row hydrated from `task_tombstones`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredTombstone {
    pub internal_uid: Option<String>,
    pub project_uid: String,
    pub task_id: String,
    pub lookup_key: String,
    pub disk_path: String,
    pub deleted_at: String,
}

/// Parameters required to insert or update a task row alongside aliases and FTS index.
pub struct UpsertTaskParams<'a> {
    pub internal_uid: &'a str,
    pub project_uid: &'a str,
    pub status_group: StatusGroup,
    pub task: &'a Task,
    pub payload_json: &'a str,
    pub db_hash: &'a str,
    pub last_synced_hash: Option<&'a str>,
    pub last_synced_branch: Option<&'a str>,
    pub disk_hash: Option<&'a str>,
    pub disk_path: Option<&'a str>,
    pub sync_state: SyncState,
}

/// Thread-safe SQLite mirror handle enforcing WAL mode, busy timeout, and foreign keys.
pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    /// Opens or creates `koma.db` on disk with WAL, 5s busy timeout, foreign keys, and migrations.
    pub fn open(path: &Path) -> KomaResult<Self> {
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        init_connection(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Opens an isolated in-memory SQLite mirror for fast unit and integration tests.
    pub fn open_in_memory() -> KomaResult<Self> {
        let conn = Connection::open_in_memory()?;
        init_connection(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock_conn(&self) -> KomaResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| KomaError::Sqlite("Database mutex poisoned".to_string()))
    }

    /// Flushes the WAL journal into `koma.db` before exit, update swap, or data move.
    pub fn checkpoint(&self) {
        if let Ok(conn) = self.lock_conn() {
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }

    /// Reads the current monotonic `mutation_seq` and `last_mutation_at` from `db_sync_state`.
    pub fn read_sync_state(&self) -> KomaResult<DbSyncState> {
        let conn = self.lock_conn()?;
        let row: Option<(i64, Option<String>)> = conn
            .query_row(
                "SELECT mutation_seq, last_mutation_at FROM db_sync_state WHERE id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        Ok(match row {
            Some((seq, at)) => DbSyncState {
                mutation_seq: u64::try_from(seq.max(0)).unwrap_or(0),
                last_mutation_at: at,
            },
            None => DbSyncState::default(),
        })
    }

    /// Explicitly bumps `mutation_seq` (for companion file/check/release mutations outside core SQL tables).
    pub fn record_mutation(&self) -> KomaResult<DbSyncState> {
        let conn = self.lock_conn()?;
        bump_sync_state(&conn)?;
        let (seq, at): (i64, Option<String>) = conn.query_row(
            "SELECT mutation_seq, last_mutation_at FROM db_sync_state WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(DbSyncState {
            mutation_seq: u64::try_from(seq.max(0)).unwrap_or(0),
            last_mutation_at: at,
        })
    }

    /// Returns `true` when at least one project or task exists in `koma.db`.
    pub fn has_any_user_data(&self) -> KomaResult<bool> {
        let conn = self.lock_conn()?;
        let exists: i32 = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM projects UNION ALL SELECT 1 FROM tasks)",
            [],
            |r| r.get(0),
        )?;
        Ok(exists != 0)
    }

    /// Performs an online SQLite hot backup into `dst_path` via atomic `.tmp` staging, producing
    /// a standalone, sidecar-free database file safe for cloud-synced backup folders.
    pub fn backup_to_file(&self, dst_path: &Path) -> KomaResult<()> {
        if let Some(parent) = dst_path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        let tmp_path = dst_path.with_extension(format!("db.tmp-{}", uuid::Uuid::new_v4().simple()));
        let result: KomaResult<()> = (|| {
            let src_conn = self.lock_conn()?;
            let mut dst_conn = Connection::open(&tmp_path)?;
            {
                let backup = rusqlite::backup::Backup::new(&src_conn, &mut dst_conn)?;
                backup.run_to_completion(256, std::time::Duration::from_millis(2), None)?;
            }
            let _ = dst_conn.execute_batch("PRAGMA journal_mode = DELETE;");
            drop(dst_conn);
            fs::rename(&tmp_path, dst_path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&tmp_path);
        }
        result
    }

    /// Live-restores `src_path` directly into the open `koma.db` connection using SQLite's online
    /// backup API (safe on Windows even while external `koma mcp` processes hold WAL handles).
    pub fn restore_from_file(&self, src_path: &Path) -> KomaResult<()> {
        let src_conn = Connection::open_with_flags(
            src_path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        let mut dst_conn = self.lock_conn()?;
        {
            let backup = rusqlite::backup::Backup::new(&src_conn, &mut dst_conn)?;
            backup.run_to_completion(256, std::time::Duration::from_millis(2), None)?;
        }
        init_connection(&dst_conn)?;
        Ok(())
    }

    /// Reads the persisted `update_mode` before the engine starts, defaulting cleanly on any error.
    pub fn read_update_mode_readonly(db_path: &Path) -> crate::model::UpdateMode {
        if !db_path.is_file() {
            return crate::model::UpdateMode::default();
        }
        let Ok(conn) = Connection::open_with_flags(
            db_path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) else {
            return crate::model::UpdateMode::default();
        };
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = ?1",
                [APP_SETTINGS_KEY],
                |row| row.get(0),
            )
            .optional()
            .ok()
            .flatten();
        raw.and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
            .and_then(|value| value.get("update_mode").cloned())
            .and_then(|mode| serde_json::from_value::<crate::model::UpdateMode>(mode).ok())
            .unwrap_or_default()
    }

    /// Reads persisted `AppSettings` or returns `AppSettings::default()`.
    pub fn load_settings(&self) -> KomaResult<AppSettings> {
        let conn = self.lock_conn()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = ?1",
                [APP_SETTINGS_KEY],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json)?),
            None => Ok(AppSettings::default()),
        }
    }

    /// Persists `AppSettings` into `app_settings`.
    pub fn save_settings(&self, settings: &AppSettings) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let json = serde_json::to_string(settings)?;
        let tx = conn.transaction()?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = ?1",
                [APP_SETTINGS_KEY],
                |row| row.get(0),
            )
            .optional()?;
        if existing.as_deref() == Some(json.as_str()) {
            return Ok(());
        }
        tx.execute(
            "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![APP_SETTINGS_KEY, json],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Inserts or updates a registered project row.
    pub fn upsert_project(&self, project: &StoredProject) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let config_json = serde_json::to_string(&project.config)?;
        let pinned_int = i32::from(project.is_pinned);
        // Callers may hold a template with the folder it has on this PC.
        let path = if project.config.is_template {
            format!("{TEMPLATE_PATH_PREFIX}{}", project.uid)
        } else {
            project.path.clone()
        };
        let tx = conn.transaction()?;
        struct ExistingProjectColumns {
            path: String,
            name: String,
            prefix: String,
            next_id: u32,
            config_json: String,
            is_pinned: i32,
            last_branch: Option<String>,
        }

        let existing: Option<ExistingProjectColumns> = tx
            .query_row(
                "SELECT path, name, prefix, next_id, config_json, is_pinned, last_branch
                 FROM projects WHERE uid = ?1",
                [&project.uid],
                |r| {
                    Ok(ExistingProjectColumns {
                        path: r.get(0)?,
                        name: r.get(1)?,
                        prefix: r.get(2)?,
                        next_id: r.get(3)?,
                        config_json: r.get(4)?,
                        is_pinned: r.get(5)?,
                        last_branch: r.get(6)?,
                    })
                },
            )
            .optional()?;

        if let Some(prev) = existing
            && prev.path == path
            && prev.name == project.name
            && prev.prefix == project.prefix
            && prev.next_id == project.next_id
            && prev.config_json == config_json
            && prev.is_pinned == pinned_int
        {
            if prev.last_branch != project.last_branch {
                tx.execute(
                    "UPDATE projects SET last_branch = ?1, updated_at = ?2 WHERE uid = ?3",
                    params![project.last_branch, project.updated_at, project.uid],
                )?;
                tx.commit()?;
            }
            return Ok(());
        }

        tx.execute(
            "INSERT INTO projects (uid, path, name, prefix, next_id, config_json, is_pinned, last_branch, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(uid) DO UPDATE SET
               path = excluded.path,
               name = excluded.name,
               prefix = excluded.prefix,
               next_id = excluded.next_id,
               config_json = excluded.config_json,
               is_pinned = excluded.is_pinned,
               last_branch = excluded.last_branch,
               updated_at = excluded.updated_at",
            params![
                project.uid,
                path,
                project.name,
                project.prefix,
                project.next_id,
                config_json,
                pinned_int,
                project.last_branch,
                project.updated_at,
            ],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Lists all registered projects ordered alphabetically by name, without project templates.
    pub fn list_projects(&self) -> KomaResult<Vec<StoredProject>> {
        let mut projects = self.list_projects_and_templates()?;
        projects.retain(|project| !project.config.is_template);
        Ok(projects)
    }

    /// Lists the project templates alone, ordered alphabetically by name.
    pub fn list_template_projects(&self) -> KomaResult<Vec<StoredProject>> {
        let mut projects = self.list_projects_and_templates()?;
        projects.retain(|project| project.config.is_template);
        Ok(projects)
    }

    /// Everything stored as a project, for changes that templates follow too.
    pub fn list_projects_and_templates(&self) -> KomaResult<Vec<StoredProject>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT uid, path, name, prefix, next_id, config_json, is_pinned, last_branch, updated_at
             FROM projects ORDER BY lower(name) ASC",
        )?;
        let rows = stmt.query_map([], map_project_row)?;
        collect_rows(rows)
    }

    /// Finds a project by UID, exact name (case-insensitive), or prefix (case-insensitive).
    /// A project template is only found by its UID.
    pub fn find_project(&self, selector: &str) -> KomaResult<Option<StoredProject>> {
        let conn = self.lock_conn()?;
        let trimmed = selector.trim();
        conn.query_row(
            "SELECT uid, path, name, prefix, next_id, config_json, is_pinned, last_branch, updated_at
             FROM projects
             WHERE uid = ?1
                OR (path NOT LIKE ?2 AND (lower(name) = lower(?1) OR lower(prefix) = lower(?1)))
             LIMIT 1",
            [trimmed, &format!("{TEMPLATE_PATH_PREFIX}%")],
            map_project_row,
        )
        .optional()
        .map_err(KomaError::from)
    }

    /// Finds a project by normalized filesystem root path.
    pub fn find_project_by_path(&self, path: &str) -> KomaResult<Option<StoredProject>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT uid, path, name, prefix, next_id, config_json, is_pinned, last_branch, updated_at
             FROM projects
             WHERE lower(path) = lower(?1)
             LIMIT 1",
            [path],
            map_project_row,
        )
        .optional()
        .map_err(KomaError::from)
    }

    /// Updates only `last_branch` and `updated_at` on a project row.
    pub fn update_project_branch(&self, project_uid: &str, branch: Option<&str>) -> KomaResult<()> {
        let conn = self.lock_conn()?;
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        conn.execute(
            "UPDATE projects SET last_branch = ?1, updated_at = ?2 WHERE uid = ?3",
            params![branch, now, project_uid],
        )?;
        Ok(())
    }

    /// Deletes a registered project and cascades its tasks/aliases/tombstones/FTS rows.
    pub fn delete_project(&self, project_uid: &str) -> KomaResult<bool> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM tasks_fts WHERE internal_uid IN (SELECT internal_uid FROM tasks WHERE project_uid = ?1)",
            [project_uid],
        )?;
        tx.execute(
            "DELETE FROM task_tombstones WHERE project_uid = ?1",
            [project_uid],
        )?;
        let deleted = tx.execute("DELETE FROM projects WHERE uid = ?1", [project_uid])?;
        if deleted > 0 {
            bump_sync_state(&tx)?;
        }
        tx.commit()?;
        Ok(deleted > 0)
    }

    /// Upserts a task row, refreshes its `task_aliases`, and updates its `tasks_fts` document inside one transaction.
    pub fn upsert_task(&self, input: &UpsertTaskParams<'_>) -> KomaResult<()> {
        let lookup_key = normalize_lookup_key(&input.task.id)?;
        let labels_json = serde_json::to_string(&input.task.labels)?;
        let blocked_by_json = serde_json::to_string(&input.task.blocked_by)?;
        let comments_json = serde_json::to_string(&input.task.comments)?;
        let labels_text = input.task.labels.join(" ");
        let comments_text = input
            .task
            .comments
            .iter()
            .map(|c| c.body.as_str())
            .collect::<Vec<_>>()
            .join("\n");

        let description_text = match &input.task.notes {
            Some(notes) => format!("{}\n{notes}", input.task.description),
            None => input.task.description.clone(),
        };

        let mut alias_pairs = Vec::with_capacity(input.task.aliases.len());
        for alias in &input.task.aliases {
            let key = normalize_lookup_key(alias)?;
            alias_pairs.push((key, alias.clone()));
        }

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO tasks (
                internal_uid, project_uid, id, lookup_key, title, description,
                task_type, status, status_group, priority, labels_json, sort_order,
                parent_id, blocked_by_json, comments_json, created_at, updated_at,
                closed_at, payload_json, db_hash, last_synced_hash, last_synced_branch,
                disk_hash, disk_path, sync_state
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10, ?11, ?12,
                ?13, ?14, ?15, ?16, ?17,
                ?18, ?19, ?20, ?21, ?22,
                ?23, ?24, ?25
            )
            ON CONFLICT(internal_uid) DO UPDATE SET
                project_uid = excluded.project_uid,
                id = excluded.id,
                lookup_key = excluded.lookup_key,
                title = excluded.title,
                description = excluded.description,
                task_type = excluded.task_type,
                status = excluded.status,
                status_group = excluded.status_group,
                priority = excluded.priority,
                labels_json = excluded.labels_json,
                sort_order = excluded.sort_order,
                parent_id = excluded.parent_id,
                blocked_by_json = excluded.blocked_by_json,
                comments_json = excluded.comments_json,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at,
                closed_at = excluded.closed_at,
                payload_json = excluded.payload_json,
                db_hash = excluded.db_hash,
                last_synced_hash = excluded.last_synced_hash,
                last_synced_branch = excluded.last_synced_branch,
                disk_hash = excluded.disk_hash,
                disk_path = excluded.disk_path,
                sync_state = excluded.sync_state",
            params![
                input.internal_uid,
                input.project_uid,
                input.task.id,
                lookup_key,
                input.task.title,
                input.task.description,
                input.task.task_type,
                input.task.status,
                status_group_to_str(input.status_group),
                input.task.priority,
                labels_json,
                input.task.order,
                input.task.parent,
                blocked_by_json,
                comments_json,
                input.task.created_at,
                input.task.updated_at,
                input.task.closed_at,
                input.payload_json,
                input.db_hash,
                input.last_synced_hash,
                input.last_synced_branch,
                input.disk_hash,
                input.disk_path,
                sync_state_to_str(input.sync_state),
            ],
        )?;

        tx.execute(
            "DELETE FROM task_aliases WHERE internal_uid = ?1",
            [input.internal_uid],
        )?;
        for (alias_key, alias_id) in alias_pairs {
            tx.execute(
                "INSERT INTO task_aliases (alias_key, alias_id, project_uid, internal_uid)
                 VALUES (?1, ?2, ?3, ?4)",
                params![alias_key, alias_id, input.project_uid, input.internal_uid],
            )?;
        }

        tx.execute(
            "DELETE FROM tasks_fts WHERE internal_uid = ?1",
            [input.internal_uid],
        )?;
        tx.execute(
            "INSERT INTO tasks_fts (internal_uid, id, title, description, labels_text, comments_text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                input.internal_uid,
                input.task.id,
                input.task.title,
                description_text,
                labels_text,
                comments_text,
            ],
        )?;

        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Updates sync tracking columns for a task row without touching task payload or FTS.
    pub fn update_task_sync_state(
        &self,
        internal_uid: &str,
        disk_hash: Option<&str>,
        last_synced_hash: Option<&str>,
        last_synced_branch: Option<&str>,
        sync_state: SyncState,
    ) -> KomaResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE tasks
             SET disk_hash = ?1,
                 last_synced_hash = ?2,
                 last_synced_branch = ?3,
                 sync_state = ?4
             WHERE internal_uid = ?5",
            params![
                disk_hash,
                last_synced_hash,
                last_synced_branch,
                sync_state_to_str(sync_state),
                internal_uid,
            ],
        )?;
        Ok(())
    }

    /// Deletes a task and its FTS entry; optionally records a tombstone for branch/sync tracking.
    pub fn delete_task(
        &self,
        internal_uid: &str,
        tombstone: Option<&StoredTombstone>,
    ) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM tasks_fts WHERE internal_uid = ?1",
            [internal_uid],
        )?;
        tx.execute("DELETE FROM tasks WHERE internal_uid = ?1", [internal_uid])?;
        if let Some(tomb) = tombstone {
            tx.execute(
                "INSERT INTO task_tombstones (internal_uid, project_uid, task_id, lookup_key, disk_path, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(project_uid, lookup_key) DO UPDATE SET
                   internal_uid = excluded.internal_uid,
                   task_id = excluded.task_id,
                   disk_path = excluded.disk_path,
                   deleted_at = excluded.deleted_at",
                params![
                    tomb.internal_uid,
                    tomb.project_uid,
                    tomb.task_id,
                    tomb.lookup_key,
                    tomb.disk_path,
                    tomb.deleted_at,
                ],
            )?;
        }
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Records or updates a tombstone without touching task rows.
    pub fn upsert_tombstone(&self, tombstone: &StoredTombstone) -> KomaResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO task_tombstones (internal_uid, project_uid, task_id, lookup_key, disk_path, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(project_uid, lookup_key) DO UPDATE SET
               internal_uid = excluded.internal_uid,
               task_id = excluded.task_id,
               disk_path = excluded.disk_path,
               deleted_at = excluded.deleted_at",
            params![
                tombstone.internal_uid,
                tombstone.project_uid,
                tombstone.task_id,
                tombstone.lookup_key,
                tombstone.disk_path,
                tombstone.deleted_at,
            ],
        )?;
        Ok(())
    }

    /// Removes a deletion tombstone once restored or cleaned up on disk.
    pub fn delete_tombstone(&self, project_uid: &str, lookup_key: &str) -> KomaResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM task_tombstones WHERE project_uid = ?1 AND lookup_key = ?2",
            params![project_uid, lookup_key],
        )?;
        Ok(())
    }

    /// Lists all tombstones recorded for a project.
    pub fn list_tombstones(&self, project_uid: &str) -> KomaResult<Vec<StoredTombstone>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT internal_uid, project_uid, task_id, lookup_key, disk_path, deleted_at
             FROM task_tombstones WHERE project_uid = ?1 ORDER BY deleted_at ASC",
        )?;
        let rows = stmt.query_map([project_uid], |row| {
            Ok(StoredTombstone {
                internal_uid: row.get(0)?,
                project_uid: row.get(1)?,
                task_id: row.get(2)?,
                lookup_key: row.get(3)?,
                disk_path: row.get(4)?,
                deleted_at: row.get(5)?,
            })
        })?;
        collect_rows(rows)
    }

    /// Resolves a task by current ID or historical alias, optionally scoped to `project_uid`.
    /// A project template's tasks are only found in their template.
    pub fn find_task_by_id_or_alias(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<Option<StoredTask>> {
        let key = normalize_lookup_key(id_or_alias)?;
        let conn = self.lock_conn()?;
        if let Some(uid) = project_uid {
            if let Some(direct) = conn
                .query_row(
                    &format!(
                        "{TASK_SELECT} WHERE t.project_uid = ?1 AND t.lookup_key = ?2 LIMIT 1"
                    ),
                    params![uid, key],
                    map_task_row,
                )
                .optional()?
            {
                return Ok(Some(direct));
            }
            conn.query_row(
                &format!(
                    "{TASK_SELECT}
                     JOIN task_aliases a ON a.internal_uid = t.internal_uid
                     WHERE t.project_uid = ?1 AND a.alias_key = ?2
                     LIMIT 1"
                ),
                params![uid, key],
                map_task_row,
            )
            .optional()
            .map_err(KomaError::from)
        } else {
            let not_template = format!("{TEMPLATE_PATH_PREFIX}%");
            if let Some(direct) = conn
                .query_row(
                    &format!(
                        "{TASK_SELECT} WHERE t.lookup_key = ?1 AND p.path NOT LIKE ?2 LIMIT 1"
                    ),
                    [&key, &not_template],
                    map_task_row,
                )
                .optional()?
            {
                return Ok(Some(direct));
            }
            conn.query_row(
                &format!(
                    "{TASK_SELECT}
                     JOIN task_aliases a ON a.internal_uid = t.internal_uid
                     WHERE a.alias_key = ?1 AND p.path NOT LIKE ?2
                     LIMIT 1"
                ),
                [&key, &not_template],
                map_task_row,
            )
            .optional()
            .map_err(KomaError::from)
        }
    }

    /// Lists all tasks belonging to a project, ordered by column rank and priority.
    pub fn list_project_tasks(&self, project_uid: &str) -> KomaResult<Vec<StoredTask>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(&format!(
            "{TASK_SELECT} WHERE t.project_uid = ?1 ORDER BY t.sort_order ASC, t.priority DESC, t.created_at ASC"
        ))?;
        let rows = stmt.query_map([project_uid], map_task_row)?;
        collect_rows(rows)
    }

    /// Lists all tasks across every registered project, those of project templates included.
    pub fn list_all_tasks(&self) -> KomaResult<Vec<StoredTask>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(&format!(
            "{TASK_SELECT} ORDER BY t.priority DESC, t.sort_order ASC, t.created_at ASC"
        ))?;
        let rows = stmt.query_map([], map_task_row)?;
        collect_rows(rows)
    }

    /// Queries tasks using structured filters and sanitized FTS5 full-text search. Without a
    /// project, those of project templates are left out.
    pub fn query_tasks(&self, filter: &TaskFilter) -> KomaResult<Vec<StoredTask>> {
        let conn = self.lock_conn()?;
        let mut sql = String::from(TASK_SELECT);
        let mut conditions: Vec<String> = Vec::new();
        let mut args: Vec<Box<dyn ToSql>> = Vec::new();

        if let Some(search) = &filter.search
            && let Some(fts_expr) = sanitize_fts_query(search)
        {
            sql.push_str(" JOIN tasks_fts f ON f.internal_uid = t.internal_uid");
            args.push(Box::new(fts_expr));
            conditions.push(format!("tasks_fts MATCH ?{}", args.len()));
        }

        if let Some(project_uid) = &filter.project_uid {
            args.push(Box::new(project_uid.clone()));
            conditions.push(format!("t.project_uid = ?{}", args.len()));
        } else {
            args.push(Box::new(format!("{TEMPLATE_PATH_PREFIX}%")));
            conditions.push(format!("p.path NOT LIKE ?{}", args.len()));
        }
        if let Some(status) = &filter.status {
            args.push(Box::new(status.trim().to_string()));
            conditions.push(format!("lower(t.status) = lower(?{})", args.len()));
        }
        if let Some(group) = filter.group {
            args.push(Box::new(status_group_to_str(group).to_string()));
            conditions.push(format!("t.status_group = ?{}", args.len()));
        } else if !filter.include_archived.unwrap_or(false) {
            conditions.push("t.status_group != 'done'".to_string());
        }
        if let Some(task_type) = &filter.task_type {
            args.push(Box::new(task_type.trim().to_string()));
            conditions.push(format!("lower(t.task_type) = lower(?{})", args.len()));
        }
        if let Some(min_prio) = filter.min_priority {
            args.push(Box::new(min_prio));
            conditions.push(format!("t.priority >= ?{}", args.len()));
        }

        if !conditions.is_empty() {
            sql.push_str(" WHERE ");
            sql.push_str(&conditions.join(" AND "));
        }
        sql.push_str(" ORDER BY t.priority DESC, t.sort_order ASC, t.created_at ASC");

        let param_refs: Vec<&dyn ToSql> = args.iter().map(AsRef::as_ref).collect();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(param_refs.as_slice(), map_task_row)?;
        let mut results = collect_rows(rows)?;

        if filter.quick_win_only.unwrap_or(false) {
            results.retain(|row| {
                row.task
                    .labels
                    .iter()
                    .any(|label| label.eq_ignore_ascii_case("quick-win"))
            });
        }
        if let Some(label_filter) = &filter.label {
            let needle = label_filter.trim();
            results.retain(|row| {
                row.task
                    .labels
                    .iter()
                    .any(|label| label.eq_ignore_ascii_case(needle))
            });
        }
        if let Some(wanted) = filter.subproject.as_deref().map(str::trim)
            && !wanted.is_empty()
        {
            if wanted.eq_ignore_ascii_case(crate::model::SUBPROJECT_NONE) {
                results.retain(|row| row.task.subproject.is_none());
            } else {
                results.retain(|row| {
                    row.task
                        .subproject
                        .as_deref()
                        .is_some_and(|sub| sub.eq_ignore_ascii_case(wanted))
                });
            }
        }
        if let Some(wanted) = &filter.effort {
            let sizes = crate::model::parse_effort_filter(wanted)?;
            if !sizes.is_empty() {
                results.retain(|row| sizes.contains(&row.task.effort));
            }
        }
        if let Some(limit) = filter.limit {
            results.truncate(limit as usize);
        }

        Ok(results)
    }

    /// Tasks matching an FTS5 expression, best match first (title weighted over description).
    pub fn fts_candidates(&self, expression: &str, limit: u32) -> KomaResult<Vec<StoredTask>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(&format!(
            "{TASK_SELECT}
             JOIN tasks_fts f ON f.internal_uid = t.internal_uid
             WHERE tasks_fts MATCH ?1 AND p.path NOT LIKE ?3
             ORDER BY bm25(tasks_fts, 0.0, 0.0, 10.0, 2.0, 0.0, 0.0)
             LIMIT ?2"
        ))?;
        let rows = stmt.query_map(
            params![expression, limit, format!("{TEMPLATE_PATH_PREFIX}%")],
            map_task_row,
        )?;
        collect_rows(rows)
    }

    /// Returns tasks in `project_uid` having status `status_id`, sorted ascending by `sort_order`.
    pub fn list_column_tasks(
        &self,
        project_uid: &str,
        status_id: &str,
    ) -> KomaResult<Vec<StoredTask>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(&format!(
            "{TASK_SELECT}
             WHERE t.project_uid = ?1 AND lower(t.status) = lower(?2)
             ORDER BY t.sort_order ASC, t.created_at ASC"
        ))?;
        let rows = stmt.query_map(params![project_uid, status_id.trim()], map_task_row)?;
        collect_rows(rows)
    }

    /// Returns the current maximum `sort_order` in a project's status column, if non-empty.
    pub fn max_column_order(&self, project_uid: &str, status_id: &str) -> KomaResult<Option<f64>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT MAX(sort_order) FROM tasks WHERE project_uid = ?1 AND lower(status) = lower(?2)",
            params![project_uid, status_id.trim()],
            |row| row.get(0),
        )
        .map_err(KomaError::from)
    }

    /// Checks whether a normalized task ID or alias is already used in `project_uid`.
    pub fn project_contains_id_or_alias(&self, project_uid: &str, id: &str) -> KomaResult<bool> {
        let key = normalize_lookup_key(id)?;
        let conn = self.lock_conn()?;
        let exists: i32 = conn.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM tasks WHERE project_uid = ?1 AND lookup_key = ?2
                UNION ALL
                SELECT 1 FROM task_aliases WHERE project_uid = ?1 AND alias_key = ?2
            )",
            params![project_uid, key],
            |row| row.get(0),
        )?;
        Ok(exists != 0)
    }

    /// Reads SQLite's per-connection `PRAGMA data_version`, which increments only when ANOTHER
    /// process or connection commits a write to `koma.db`.
    pub fn data_version(&self) -> KomaResult<i64> {
        let conn = self.lock_conn()?;
        conn.query_row("PRAGMA data_version", [], |row| row.get(0))
            .map_err(KomaError::from)
    }

    /// Checks whether `schema_migrations` contains `version`.
    pub fn has_migration(&self, version: i64) -> KomaResult<bool> {
        let conn = self.lock_conn()?;
        let found: Option<i64> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = ?1",
                [version],
                |row| row.get(0),
            )
            .optional()?;
        Ok(found.is_some())
    }

    /// Marks `version` as applied in `schema_migrations`.
    pub fn record_migration(&self, version: i64) -> KomaResult<()> {
        let conn = self.lock_conn()?;
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            params![version, now],
        )?;
        Ok(())
    }

    /// Atomically allocates the next unused `ID-###` for `project_uid` across all processes using
    /// a `BEGIN IMMEDIATE` SQLite transaction, updating `projects.next_id` and `config_json`.
    pub fn allocate_next_task_number(&self, project_uid: &str) -> KomaResult<(u32, String)> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let (prefix, next_id, config_json): (String, u32, String) = tx
            .query_row(
                "SELECT prefix, next_id, config_json FROM projects WHERE uid = ?1",
                [project_uid],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?
            .ok_or_else(|| {
                KomaError::ProjectNotFound(format!("Project '{project_uid}' is not registered"))
            })?;

        let mut candidate = next_id.max(1);
        let formatted_id = loop {
            let formatted = crate::id::format_id(&prefix, candidate)?;
            let key = normalize_lookup_key(&formatted)?;
            let exists: i32 = tx.query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM tasks WHERE project_uid = ?1 AND lookup_key = ?2
                    UNION ALL
                    SELECT 1 FROM task_aliases WHERE project_uid = ?1 AND alias_key = ?2
                )",
                params![project_uid, key],
                |row| row.get(0),
            )?;
            if exists == 0 {
                break formatted;
            }
            candidate += 1;
        };

        let new_next = candidate + 1;
        let mut config: ProjectConfig = serde_json::from_str(&config_json)?;
        config.next_id = new_next;
        let updated_cfg_json = serde_json::to_string(&config)?;
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        tx.execute(
            "UPDATE projects SET next_id = ?1, config_json = ?2, updated_at = ?3 WHERE uid = ?4",
            params![new_next, updated_cfg_json, now, project_uid],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok((candidate, formatted_id))
    }

    /// Updates a registered project's stored folder path when no other project claims it.
    pub fn update_project_path(&self, project_uid: &str, new_path: &str) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let conflict_uid: Option<String> = tx
            .query_row(
                "SELECT uid FROM projects WHERE lower(path) = lower(?1) AND uid != ?2 LIMIT 1",
                params![new_path, project_uid],
                |row| row.get(0),
            )
            .optional()?;
        if conflict_uid.is_some() {
            return Err(KomaError::Conflict(format!(
                "Another tracked project already uses folder '{new_path}'"
            )));
        }
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let changed = tx.execute(
            "UPDATE projects SET path = ?1, updated_at = ?2 WHERE uid = ?3 AND path != ?1",
            params![new_path, now, project_uid],
        )?;
        if changed > 0 {
            bump_sync_state(&tx)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Lists all manual checks for `project_uid`, ordered alphabetically by title.
    pub fn list_project_checks(&self, project_uid: &str) -> KomaResult<Vec<crate::checks::Check>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT payload_json FROM project_checks
             WHERE project_uid = ?1
             ORDER BY lower(title) ASC, lower(check_id) ASC",
        )?;
        let rows = stmt.query_map([project_uid], |row| {
            let raw: String = row.get(0)?;
            serde_json::from_str::<crate::checks::Check>(&raw).map_err(|err| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(err),
                )
            })
        })?;
        collect_rows(rows)
    }

    /// Fetches a single check by case-insensitive ID for `project_uid`.
    pub fn get_project_check(
        &self,
        project_uid: &str,
        check_id: &str,
    ) -> KomaResult<Option<crate::checks::Check>> {
        let conn = self.lock_conn()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM project_checks
                 WHERE project_uid = ?1 AND lower(check_id) = lower(?2)
                 LIMIT 1",
                params![project_uid, check_id.trim()],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(Some(serde_json::from_str(&json)?)),
            None => Ok(None),
        }
    }

    /// Inserts or updates a manual check inside `project_checks`.
    pub fn upsert_project_check(
        &self,
        project_uid: &str,
        check: &crate::checks::Check,
    ) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let payload_json = serde_json::to_string(check)?;
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO project_checks (project_uid, check_id, title, payload_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(project_uid, check_id) DO UPDATE SET
               title = excluded.title,
               payload_json = excluded.payload_json,
               updated_at = excluded.updated_at",
            params![
                project_uid,
                check.id,
                check.title,
                payload_json,
                check.updated_at,
            ],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Deletes a manual check by case-insensitive ID from `project_checks`.
    pub fn delete_project_check(&self, project_uid: &str, check_id: &str) -> KomaResult<bool> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let deleted = tx.execute(
            "DELETE FROM project_checks WHERE project_uid = ?1 AND lower(check_id) = lower(?2)",
            params![project_uid, check_id.trim()],
        )?;
        if deleted > 0 {
            bump_sync_state(&tx)?;
        }
        tx.commit()?;
        Ok(deleted > 0)
    }

    /// Reads the active unpublished release draft for `project_uid`, if any.
    pub fn get_release_draft(
        &self,
        project_uid: &str,
    ) -> KomaResult<Option<crate::releases::ReleaseRecord>> {
        let conn = self.lock_conn()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM project_releases
                 WHERE project_uid = ?1 AND release_key = 'draft'
                 LIMIT 1",
                [project_uid],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(Some(serde_json::from_str(&json)?)),
            None => Ok(None),
        }
    }

    /// Inserts or updates the unpublished release draft for `project_uid`.
    pub fn save_release_draft_row(
        &self,
        project_uid: &str,
        record: &crate::releases::ReleaseRecord,
    ) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let payload_json = serde_json::to_string(record)?;
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO project_releases (project_uid, release_key, is_draft, version, payload_json, published_at, updated_at)
             VALUES (?1, 'draft', 1, ?2, ?3, NULL, ?4)
             ON CONFLICT(project_uid, release_key) DO UPDATE SET
               is_draft = 1,
               version = excluded.version,
               payload_json = excluded.payload_json,
               published_at = NULL,
               updated_at = excluded.updated_at",
            params![project_uid, record.version, payload_json, record.updated_at],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Deletes the unpublished release draft for `project_uid` if present.
    pub fn delete_release_draft_row(&self, project_uid: &str) -> KomaResult<bool> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let deleted = tx.execute(
            "DELETE FROM project_releases WHERE project_uid = ?1 AND release_key = 'draft'",
            [project_uid],
        )?;
        if deleted > 0 {
            bump_sync_state(&tx)?;
        }
        tx.commit()?;
        Ok(deleted > 0)
    }

    /// Reads a published release record by normalized SemVer version.
    pub fn get_published_release_row(
        &self,
        project_uid: &str,
        normalized_version: &str,
    ) -> KomaResult<Option<crate::releases::ReleaseRecord>> {
        let conn = self.lock_conn()?;
        let key = format!("ver:{}", normalized_version.trim().to_ascii_lowercase());
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM project_releases
                 WHERE project_uid = ?1 AND release_key = ?2
                 LIMIT 1",
                params![project_uid, key],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(Some(serde_json::from_str(&json)?)),
            None => Ok(None),
        }
    }

    /// Inserts or updates a published release record for `project_uid`.
    pub fn upsert_published_release_row(
        &self,
        project_uid: &str,
        record: &crate::releases::ReleaseRecord,
    ) -> KomaResult<()> {
        let mut conn = self.lock_conn()?;
        let norm = crate::changelog::normalize_version(&record.version);
        let key = format!("ver:{}", norm.to_ascii_lowercase());
        let payload_json = serde_json::to_string(record)?;
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO project_releases (project_uid, release_key, is_draft, version, payload_json, published_at, updated_at)
             VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6)
             ON CONFLICT(project_uid, release_key) DO UPDATE SET
               is_draft = 0,
               version = excluded.version,
               payload_json = excluded.payload_json,
               published_at = excluded.published_at,
               updated_at = excluded.updated_at",
            params![
                project_uid,
                key,
                record.version,
                payload_json,
                record.published_at,
                record.updated_at,
            ],
        )?;
        bump_sync_state(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Lists all published release records for `project_uid` ordered newest version first.
    pub fn list_published_release_rows(
        &self,
        project_uid: &str,
    ) -> KomaResult<Vec<crate::releases::ReleaseRecord>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT payload_json FROM project_releases
             WHERE project_uid = ?1 AND is_draft = 0",
        )?;
        let rows = stmt.query_map([project_uid], |row| {
            let raw: String = row.get(0)?;
            serde_json::from_str::<crate::releases::ReleaseRecord>(&raw).map_err(|err| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(err),
                )
            })
        })?;
        let mut records = collect_rows(rows)?;
        records.sort_by(|a, b| crate::changelog::compare_versions(&b.version, &a.version));
        Ok(records)
    }
}

const TASK_SELECT: &str = "
SELECT
    t.internal_uid,
    t.project_uid,
    p.name,
    p.prefix,
    t.status_group,
    t.sync_state,
    t.payload_json,
    t.db_hash,
    t.last_synced_hash,
    t.last_synced_branch,
    t.disk_hash,
    t.disk_path
FROM tasks t
JOIN projects p ON p.uid = t.project_uid";

fn bump_sync_state(conn: &Connection) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    conn.execute(
        "INSERT INTO db_sync_state (id, mutation_seq, last_mutation_at)
         VALUES (1, 1, ?1)
         ON CONFLICT(id) DO UPDATE SET
           mutation_seq = db_sync_state.mutation_seq + 1,
           last_mutation_at = excluded.last_mutation_at",
        [now],
    )?;
    Ok(())
}

fn init_connection(conn: &Connection) -> KomaResult<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;",
    )?;
    migrate_v1(conn)?;
    migrate_v2(conn)?;
    migrate_v3(conn)
}

fn migrate_v3(conn: &Connection) -> KomaResult<()> {
    let applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 3",
            [],
            |row| row.get(0),
        )
        .optional()?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS project_checks (
            project_uid TEXT NOT NULL REFERENCES projects(uid) ON DELETE CASCADE,
            check_id TEXT NOT NULL,
            title TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (project_uid, check_id)
        );
        CREATE INDEX IF NOT EXISTS idx_project_checks_project
            ON project_checks(project_uid);
        CREATE TABLE IF NOT EXISTS project_releases (
            project_uid TEXT NOT NULL REFERENCES projects(uid) ON DELETE CASCADE,
            release_key TEXT NOT NULL,
            is_draft INTEGER NOT NULL,
            version TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            published_at TEXT,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (project_uid, release_key)
        );
        CREATE INDEX IF NOT EXISTS idx_project_releases_project
            ON project_releases(project_uid, is_draft);",
    )?;
    if applied.is_some() {
        return Ok(());
    }
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?1)",
        [now],
    )?;
    Ok(())
}

fn migrate_v2(conn: &Connection) -> KomaResult<()> {
    let applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 2",
            [],
            |row| row.get(0),
        )
        .optional()?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS db_sync_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            mutation_seq INTEGER NOT NULL DEFAULT 0,
            last_mutation_at TEXT
        );",
    )?;
    if applied.is_some() {
        conn.execute(
            "INSERT OR IGNORE INTO db_sync_state (id, mutation_seq) VALUES (1, 0)",
            [],
        )?;
        return Ok(());
    }
    let has_data: i32 = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM projects UNION ALL SELECT 1 FROM tasks)",
        [],
        |row| row.get(0),
    )?;
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    if has_data != 0 {
        conn.execute(
            "INSERT OR REPLACE INTO db_sync_state (id, mutation_seq, last_mutation_at) VALUES (1, 1, ?1)",
            [&now],
        )?;
    } else {
        conn.execute(
            "INSERT OR IGNORE INTO db_sync_state (id, mutation_seq, last_mutation_at) VALUES (1, 0, NULL)",
            [],
        )?;
    }
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?1)",
        [now],
    )?;
    Ok(())
}

fn migrate_v1(conn: &Connection) -> KomaResult<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        );",
    )?;
    let applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = 1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    if applied.is_some() {
        return Ok(());
    }

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS projects (
            uid TEXT PRIMARY KEY,
            path TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            prefix TEXT NOT NULL,
            next_id INTEGER NOT NULL,
            config_json TEXT NOT NULL,
            is_pinned INTEGER NOT NULL,
            last_branch TEXT,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tasks (
            internal_uid TEXT PRIMARY KEY,
            project_uid TEXT NOT NULL REFERENCES projects(uid) ON DELETE CASCADE,
            id TEXT NOT NULL,
            lookup_key TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            task_type TEXT NOT NULL,
            status TEXT NOT NULL,
            status_group TEXT NOT NULL,
            priority INTEGER NOT NULL,
            labels_json TEXT NOT NULL,
            sort_order REAL NOT NULL,
            parent_id TEXT,
            blocked_by_json TEXT NOT NULL,
            comments_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            closed_at TEXT,
            payload_json TEXT NOT NULL,
            db_hash TEXT NOT NULL,
            last_synced_hash TEXT,
            last_synced_branch TEXT,
            disk_hash TEXT,
            disk_path TEXT,
            sync_state TEXT NOT NULL,
            UNIQUE(project_uid, id)
        );
        CREATE TABLE IF NOT EXISTS task_aliases (
            alias_key TEXT NOT NULL,
            alias_id TEXT NOT NULL,
            project_uid TEXT NOT NULL,
            internal_uid TEXT NOT NULL REFERENCES tasks(internal_uid) ON DELETE CASCADE,
            PRIMARY KEY(alias_key, internal_uid)
        );
        CREATE TABLE IF NOT EXISTS task_tombstones (
            internal_uid TEXT,
            project_uid TEXT NOT NULL,
            task_id TEXT NOT NULL,
            lookup_key TEXT NOT NULL,
            disk_path TEXT NOT NULL,
            deleted_at TEXT NOT NULL,
            PRIMARY KEY(project_uid, lookup_key)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
            internal_uid UNINDEXED,
            id,
            title,
            description,
            labels_text,
            comments_text
        );
        CREATE INDEX IF NOT EXISTS idx_tasks_project_status_order
            ON tasks(project_uid, status, sort_order);
        CREATE INDEX IF NOT EXISTS idx_tasks_lookup_key
            ON tasks(lookup_key);
        CREATE INDEX IF NOT EXISTS idx_task_aliases_key
            ON task_aliases(alias_key);",
    )?;

    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?1)",
        [now],
    )?;
    Ok(())
}

fn map_project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredProject> {
    let config_json: String = row.get(5)?;
    let config: ProjectConfig = serde_json::from_str(&config_json).map_err(|err| {
        rusqlite::Error::FromSqlConversionFailure(5, rusqlite::types::Type::Text, Box::new(err))
    })?;
    let is_pinned_int: i32 = row.get(6)?;
    Ok(StoredProject {
        uid: row.get(0)?,
        path: row.get(1)?,
        name: row.get(2)?,
        prefix: row.get(3)?,
        next_id: row.get(4)?,
        config,
        is_pinned: is_pinned_int != 0,
        last_branch: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn map_task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<StoredTask> {
    let group_str: String = row.get(4)?;
    let sync_str: String = row.get(5)?;
    let payload_json: String = row.get(6)?;
    let task: Task = serde_json::from_str(&payload_json).map_err(|err| {
        rusqlite::Error::FromSqlConversionFailure(6, rusqlite::types::Type::Text, Box::new(err))
    })?;
    let status_group = str_to_status_group(&group_str).map_err(|err| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(err))
    })?;
    let sync_state = str_to_sync_state(&sync_str).map_err(|err| {
        rusqlite::Error::FromSqlConversionFailure(5, rusqlite::types::Type::Text, Box::new(err))
    })?;
    Ok(StoredTask {
        internal_uid: row.get(0)?,
        project_uid: row.get(1)?,
        project_name: row.get(2)?,
        project_prefix: row.get(3)?,
        status_group,
        sync_state,
        task,
        db_hash: row.get(7)?,
        last_synced_hash: row.get(8)?,
        last_synced_branch: row.get(9)?,
        disk_hash: row.get(10)?,
        disk_path: row.get(11)?,
    })
}

fn collect_rows<T>(
    rows: rusqlite::MappedRows<'_, impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>>,
) -> KomaResult<Vec<T>> {
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

/// Sanitizes arbitrary user search input into safe quoted FTS5 prefix terms joined by `AND`.
pub fn sanitize_fts_query(query: &str) -> Option<String> {
    let mut terms = Vec::new();
    for raw_token in query.split_whitespace() {
        let clean: String = raw_token.chars().filter(|&ch| ch != '"').collect();
        if clean.chars().any(char::is_alphanumeric) {
            terms.push(format!("\"{clean}\"*"));
        }
    }
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" AND "))
    }
}

pub fn status_group_to_str(group: StatusGroup) -> &'static str {
    match group {
        StatusGroup::Triage => "triage",
        StatusGroup::Pending => "pending",
        StatusGroup::Active => "active",
        StatusGroup::Review => "review",
        StatusGroup::Done => "done",
        StatusGroup::Parked => "parked",
    }
}

pub fn str_to_status_group(value: &str) -> KomaResult<StatusGroup> {
    match value {
        "triage" => Ok(StatusGroup::Triage),
        "pending" => Ok(StatusGroup::Pending),
        "active" => Ok(StatusGroup::Active),
        "review" => Ok(StatusGroup::Review),
        "done" => Ok(StatusGroup::Done),
        "parked" => Ok(StatusGroup::Parked),
        _ => Err(KomaError::Validation(format!(
            "Unknown status group '{value}'"
        ))),
    }
}

pub fn sync_state_to_str(state: SyncState) -> &'static str {
    match state {
        SyncState::Synced => "synced",
        SyncState::UntrackedOnDisk => "untracked_on_disk",
        SyncState::MissingOnDisk => "missing_on_disk",
        SyncState::DivergedAppNewer => "diverged_app_newer",
        SyncState::DivergedRepoNewer => "diverged_repo_newer",
        SyncState::DivergedConflict => "diverged_conflict",
        SyncState::DivergedDeletedInApp => "diverged_deleted_in_app",
    }
}

pub fn str_to_sync_state(value: &str) -> KomaResult<SyncState> {
    match value {
        "synced" => Ok(SyncState::Synced),
        "untracked_on_disk" => Ok(SyncState::UntrackedOnDisk),
        "missing_on_disk" => Ok(SyncState::MissingOnDisk),
        "diverged_app_newer" => Ok(SyncState::DivergedAppNewer),
        "diverged_repo_newer" => Ok(SyncState::DivergedRepoNewer),
        "diverged_conflict" => Ok(SyncState::DivergedConflict),
        "diverged_deleted_in_app" => Ok(SyncState::DivergedDeletedInApp),
        _ => Err(KomaError::Validation(format!(
            "Unknown sync state '{value}'"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::files::{canonical_task_json, hash_bytes};
    use crate::model::{AuthorType, CURRENT_SCHEMA_VERSION, Comment};

    fn test_project(uid: &str, path: &str) -> StoredProject {
        StoredProject {
            uid: uid.to_string(),
            path: path.to_string(),
            name: "Kotodama".to_string(),
            prefix: "KOTO".to_string(),
            next_id: 2,
            config: ProjectConfig::default_for("Kotodama", "KOTO").unwrap(),
            is_pinned: false,
            last_branch: Some("main".to_string()),
            updated_at: "2026-11-27T17:00:00Z".to_string(),
        }
    }

    fn test_task(id: &str, title: &str, desc: &str, comment_body: &str) -> Task {
        Task {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: id.to_string(),
            aliases: vec!["OLD-009".to_string()],
            title: title.to_string(),
            description: desc.to_string(),
            task_type: "feature".to_string(),
            status: "pending".to_string(),
            priority: 8,
            labels: vec!["quick-win".to_string()],
            order: 1000.0,
            parent: None,
            blocked_by: vec![],
            related: vec![],
            comments: vec![Comment {
                id: "c1".to_string(),
                author: "agent".to_string(),
                author_type: AuthorType::Agent,
                body: comment_body.to_string(),
                created_at: "2026-11-27T17:00:00Z".to_string(),
                updated_at: "2026-11-27T17:00:00Z".to_string(),
                github_comment_id: None,
                reasoning_effort: None,
                check_return: None,
            }],
            created_at: "2026-11-27T17:00:00Z".to_string(),
            updated_at: "2026-11-27T17:00:00Z".to_string(),
            closed_at: None,
            ..Default::default()
        }
    }

    #[test]
    fn sanitizes_fts_queries_with_hyphens_and_quotes() {
        assert_eq!(
            sanitize_fts_query("KOTO-001").as_deref(),
            Some("\"KOTO-001\"*")
        );
        assert_eq!(
            sanitize_fts_query("hello \"world").as_deref(),
            Some("\"hello\"* AND \"world\"*")
        );
        assert_eq!(sanitize_fts_query(" --- \"\" "), None);
    }

    #[test]
    fn fts5_matches_title_description_comments_and_hyphenated_ids() {
        let db = Database::open_in_memory().unwrap();
        let proj = test_project("p1", r"C:\Temp\Kotodama");
        db.upsert_project(&proj).unwrap();

        let task = test_task(
            "KOTO-001",
            "Add keyboard modal",
            "Support quick triage shortcut",
            "Verified with unit harness",
        );
        let json = canonical_task_json(&task).unwrap();
        let hash = hash_bytes(json.as_bytes());
        db.upsert_task(&UpsertTaskParams {
            internal_uid: "u1",
            project_uid: "p1",
            status_group: StatusGroup::Pending,
            task: &task,
            payload_json: &json,
            db_hash: &hash,
            last_synced_hash: Some(&hash),
            last_synced_branch: Some("main"),
            disk_hash: Some(&hash),
            disk_path: Some(r"C:\Temp\Kotodama\.tasks\KOTO-001.json"),
            sync_state: SyncState::Synced,
        })
        .unwrap();

        // Lookup by current ID or alias across case/padding.
        assert_eq!(
            db.find_task_by_id_or_alias("koto-1", None)
                .unwrap()
                .unwrap()
                .task
                .id,
            "KOTO-001"
        );
        assert_eq!(
            db.find_task_by_id_or_alias("old-9", None)
                .unwrap()
                .unwrap()
                .task
                .id,
            "KOTO-001"
        );

        for needle in ["keyboard", "triage", "harness", "KOTO-001"] {
            let hits = db
                .query_tasks(&TaskFilter {
                    search: Some(needle.to_string()),
                    ..Default::default()
                })
                .unwrap();
            assert_eq!(hits.len(), 1, "expected match for {needle}");
        }
    }

    #[test]
    fn concurrent_wal_connections_share_database_cleanly() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("koma.db");
        let db1 = Database::open(&db_path).unwrap();
        let db2 = Database::open(&db_path).unwrap();

        let proj = test_project("p1", r"C:\Temp\Alpha");
        db1.upsert_project(&proj).unwrap();
        let projects = db2.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "Kotodama");
    }
}

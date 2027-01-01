//! Automatic dirty-gated SQLite hot backups, rolling snapshot ring, companion asset
//! mirroring, PC-local `machine.json` settings, and multi-machine startup sync.

use std::collections::{BTreeMap, HashSet};
use std::env;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, NaiveDate, Utc};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::config::{IS_DEV_BUILD, real_app_data_dir};
use crate::engine::{Engine, canonicalize_root, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::atomic_write_string;
use crate::task_files::{TASK_FILES_DIR_NAME, strip_owned_task_file_suffix};

pub const MACHINE_CONFIG_FILE: &str = "machine.json";
pub const BACKUP_META_FILE: &str = "backup_meta.json";
pub const BACKUP_DB_FILE: &str = "koma.db";
pub const SNAPSHOTS_DIR_NAME: &str = "snapshots";
pub const LOCAL_SAFETY_DIR_NAME: &str = "safety-snapshots";
pub const BACKUP_LOCK_FILE: &str = "backup.lock";

pub const DEFAULT_BACKUP_INTERVAL_MINUTES: u32 = 10;
pub const MIN_BACKUP_INTERVAL_MINUTES: u32 = 1;
pub const MAX_BACKUP_INTERVAL_MINUTES: u32 = 1440;

const MAX_RECENT_ROLLING_SNAPSHOTS: usize = 6;
const MAX_DAILY_ROLLING_SNAPSHOT_DAYS: i64 = 14;
const MIN_ROLLING_SNAPSHOT_GAP_SECS: i64 = 600;
const MAX_LOCAL_SAFETY_SNAPSHOTS: usize = 5;
const STALE_LOCK_SECS: u64 = 300;

/// Companion subdirectories inside `data_dir` mirrored alongside `koma.db`.
/// `files` is the one a PC can leave out ([`MachineConfig::include_files`]).
pub const COMPANION_DATA_DIRS: &[&str] =
    &[TASK_FILES_DIR_NAME, "project-icons", "agents-md-backups"];

fn default_true() -> bool {
    true
}

fn default_interval_minutes() -> u32 {
    DEFAULT_BACKUP_INTERVAL_MINUTES
}

/// Outcome of the most recent backup attempt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BackupResultKind {
    Success,
    Failed,
}

/// What initiated a backup pass.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BackupTrigger {
    Manual,
    Timer,
    Shutdown,
    Headless,
    InitialSetup,
    ConflictKeepLocal,
}

/// Category of a selectable restore point.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SnapshotKind {
    Latest,
    Rolling,
    LocalSafety,
}

/// User choice when both this PC and the shared backup folder changed independently.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BackupConflictResolution {
    LoadBackup,
    KeepLocal,
}

/// PC-local configuration stored at `<data_dir>/machine.json` and never overwritten on DB restore.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineConfig {
    pub machine_id: String,
    pub machine_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup_dir: Option<String>,
    #[serde(default = "default_interval_minutes")]
    pub backup_interval_minutes: u32,
    #[serde(default = "default_true")]
    pub backup_on_close: bool,
    #[serde(default = "default_true")]
    pub load_backup_on_open: bool,
    /// Whether this PC's backups include the files attached to tasks.
    #[serde(default = "default_true")]
    pub include_files: bool,
    /// Set when `include_files` is turned back on, until a backup has copied the files again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub files_pending: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_backup_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_backup_result: Option<BackupResultKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_backup_error: Option<String>,
    #[serde(default)]
    pub last_backed_up_seq: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_backup_id: Option<String>,
    /// Per-project local folder path overrides for multi-machine setups (`project_uid -> path`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub local_project_paths: BTreeMap<String, String>,
    /// Optional machine-local watched root directories when differing across PCs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_watched_roots: Option<Vec<String>>,
}

impl Default for MachineConfig {
    fn default() -> Self {
        Self {
            machine_id: Uuid::new_v4().to_string(),
            machine_name: detect_machine_name(),
            backup_dir: None,
            backup_interval_minutes: DEFAULT_BACKUP_INTERVAL_MINUTES,
            backup_on_close: true,
            load_backup_on_open: true,
            include_files: true,
            files_pending: false,
            last_backup_at: None,
            last_backup_result: None,
            last_backup_error: None,
            last_backed_up_seq: 0,
            last_seen_backup_id: None,
            local_project_paths: BTreeMap::new(),
            local_watched_roots: None,
        }
    }
}

/// Partial update to PC-local backup preferences.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpdateBackupSettingsInput {
    /// Set to a folder path to enable/change backup destination, or `""` to disable backups.
    #[serde(default)]
    #[ts(optional)]
    pub backup_dir: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub backup_interval_minutes: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub backup_on_close: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub load_backup_on_open: Option<bool>,
    /// Turning this off also removes the attached files already in the backup folder.
    #[serde(default)]
    #[ts(optional)]
    pub include_files: Option<bool>,
}

/// Metadata entry for one file mirrored in `backup_meta.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupMetaFile {
    pub name: String,
    #[ts(type = "number")]
    pub size: u64,
    pub modified_at: String,
}

/// Persistent `backup_meta.json` written atomically beside `backup_dir/koma.db`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupMeta {
    pub version: u32,
    pub backup_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub parent_backup_id: Option<String>,
    pub created_at: String,
    pub source_machine_id: String,
    pub source_machine: String,
    pub source_data_dir: String,
    #[ts(type = "number")]
    pub mutation_seq: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_mutation_at: Option<String>,
    #[serde(default)]
    pub copied: Vec<String>,
    #[serde(default)]
    pub skipped: Vec<String>,
    #[serde(default)]
    pub files: Vec<BackupMetaFile>,
    /// Whether the backup holds the attached files; `None` in backups from older versions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub includes_files: Option<bool>,
}

/// Sidecar metadata stored next to a rolling (`.zip` or `.db`) or local safety (`.db`) snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct SnapshotSidecarMeta {
    pub backup_id: String,
    pub created_at: String,
    pub source_machine: String,
    #[serde(default)]
    pub mutation_seq: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_mutation_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Unresolved multi-machine divergence where both this PC and `backup_dir` changed independently.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupConflict {
    pub backup_id: String,
    pub backup_created_at: String,
    pub backup_source_machine: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub backup_last_mutation_at: Option<String>,
    pub local_machine: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub local_last_mutation_at: Option<String>,
}

/// One selectable restore point (latest mirror, rolling snapshot, or local safety snapshot).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupSnapshotEntry {
    pub id: String,
    pub kind: SnapshotKind,
    pub created_at: String,
    pub source_machine: String,
    #[ts(type = "number")]
    pub size_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reason: Option<String>,
    /// For the latest mirror: whether it holds the attached files, when the backup says so.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub includes_files: Option<bool>,
}

/// Live backup configuration, health, cloud-sync detection, and conflict state for UI and CLI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupStatus {
    pub backup_dir: String,
    pub interval_minutes: u32,
    pub backup_on_close: bool,
    pub load_backup_on_open: bool,
    pub include_files: bool,
    /// Attached files in the backup folder now, which turning `include_files` off removes.
    pub backed_up_file_count: u32,
    #[ts(type = "number")]
    pub backed_up_file_bytes: u64,
    pub is_dirty: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_result: Option<BackupResultKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub cloud_sync_provider: Option<String>,
    pub cloud_sync_warning: bool,
    pub snapshot_count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pending_conflict: Option<BackupConflict>,
    pub auto_loaded_on_open: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub auto_loaded_from_machine: Option<String>,
}

/// Result of a completed backup pass.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BackupRunReport {
    pub backup_id: String,
    pub created_at: String,
    pub trigger: BackupTrigger,
    pub copied: Vec<String>,
    pub skipped: Vec<String>,
    pub snapshot_saved: bool,
    pub status: BackupStatus,
}

/// Available restore points discovered in a backup folder (plus local safety snapshots).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RestoreInspection {
    pub folder_path: String,
    pub has_latest: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub latest_meta: Option<BackupSnapshotEntry>,
    pub snapshots: Vec<BackupSnapshotEntry>,
}

/// Parameters selecting which backup folder and snapshot to restore from.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RestoreBackupInput {
    /// External backup folder to restore from; omit to use the configured `backup_dir` / local safety copies.
    #[serde(default)]
    #[ts(optional)]
    pub source_folder: Option<String>,
    /// Snapshot ID (`"latest"`, `"rolling:<stem>"`, or `"safety:<stem>"`); defaults to `"latest"`.
    #[serde(default)]
    #[ts(optional)]
    pub snapshot_id: Option<String>,
}

/// Outcome of restoring `koma.db` (and companion assets when restoring a latest mirror).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RestoreBackupReport {
    pub restored_from: String,
    pub source_machine: String,
    pub backup_created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub safety_snapshot_id: Option<String>,
    pub copied: Vec<String>,
    pub status: BackupStatus,
}

/// Record captured when `Engine::open` auto-loads a newer backup on startup.
#[derive(Debug, Clone, Default)]
pub(crate) struct StartupBackupSyncNote {
    pub auto_loaded: bool,
    pub source_machine: Option<String>,
}

/// Cross-process RAII lock file preventing simultaneous backup/restore runs across GUI, CLI, and MCP.
struct BackupLockGuard {
    path: PathBuf,
}

impl BackupLockGuard {
    fn try_acquire(data_dir: &Path) -> Option<Self> {
        let _ = fs::create_dir_all(data_dir);
        let lock_path = data_dir.join(BACKUP_LOCK_FILE);
        if let Ok(meta) = fs::metadata(&lock_path)
            && let Ok(modified) = meta.modified()
            && SystemTime::now()
                .duration_since(modified)
                .is_ok_and(|age| age > Duration::from_secs(STALE_LOCK_SECS))
        {
            let _ = fs::remove_file(&lock_path);
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock_path)
            .ok()?;
        let _ = writeln!(file, "pid={}", std::process::id());
        Some(Self { path: lock_path })
    }

    fn acquire_blocking(data_dir: &Path, timeout: Duration) -> KomaResult<Self> {
        let deadline = std::time::Instant::now() + timeout;
        loop {
            if let Some(guard) = Self::try_acquire(data_dir) {
                return Ok(guard);
            }
            if std::time::Instant::now() >= deadline {
                return Err(KomaError::Conflict(
                    "Another Koma backup or restore is currently in progress".to_string(),
                ));
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    }
}

impl Drop for BackupLockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

pub fn detect_machine_name() -> String {
    env::var("COMPUTERNAME")
        .ok()
        .or_else(|| env::var("HOSTNAME").ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "This PC".to_string())
}

pub fn machine_config_path(data_dir: &Path) -> PathBuf {
    data_dir.join(MACHINE_CONFIG_FILE)
}

pub fn load_machine_config(data_dir: &Path) -> MachineConfig {
    let path = machine_config_path(data_dir);
    let mut cfg = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<MachineConfig>(&raw).ok())
        .unwrap_or_default();
    if cfg.machine_id.trim().is_empty() {
        cfg.machine_id = Uuid::new_v4().to_string();
    }
    let live_name = detect_machine_name();
    if !live_name.is_empty()
        && (cfg.machine_name.trim().is_empty() || cfg.machine_name == "This PC")
    {
        cfg.machine_name = live_name;
    }
    cfg.backup_interval_minutes = cfg
        .backup_interval_minutes
        .clamp(MIN_BACKUP_INTERVAL_MINUTES, MAX_BACKUP_INTERVAL_MINUTES);
    cfg
}

pub fn save_machine_config(data_dir: &Path, config: &MachineConfig) -> KomaResult<()> {
    let mut json = serde_json::to_string_pretty(config)?;
    json.push('\n');
    atomic_write_string(&machine_config_path(data_dir), &json)
}

pub fn read_backup_meta(backup_dir: &Path) -> Option<BackupMeta> {
    let raw = fs::read_to_string(backup_dir.join(BACKUP_META_FILE)).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_backup_meta(backup_dir: &Path, meta: &BackupMeta) -> KomaResult<()> {
    let mut json = serde_json::to_string_pretty(meta)?;
    json.push('\n');
    atomic_write_string(&backup_dir.join(BACKUP_META_FILE), &json)
}

/// Detects whether `folder` appears to live inside a cloud-synced drive (Google Drive, OneDrive, Dropbox, iCloud, Nextcloud, Syncthing).
pub fn detect_cloud_sync_provider(folder: &Path) -> Option<String> {
    let normalized = folder.to_string_lossy().replace('/', "\\");
    let lower = normalized.to_ascii_lowercase();

    if lower.contains("google drive")
        || lower.contains("\\my drive")
        || lower.contains("\\shared drives")
    {
        return Some("Google Drive".to_string());
    }
    for env_key in ["OneDrive", "OneDriveCommercial", "OneDriveConsumer"] {
        if let Ok(od_root) = env::var(env_key) {
            let od_norm = od_root.trim().replace('/', "\\").to_ascii_lowercase();
            if !od_norm.is_empty() && lower.starts_with(&od_norm) {
                return Some("OneDrive".to_string());
            }
        }
    }
    if lower.contains("onedrive") {
        return Some("OneDrive".to_string());
    }
    if lower.contains("dropbox") {
        return Some("Dropbox".to_string());
    }
    if lower.contains("iclouddrive") || lower.contains("icloud drive") {
        return Some("iCloud Drive".to_string());
    }
    if lower.contains("nextcloud") {
        return Some("Nextcloud".to_string());
    }

    for ancestor in folder.ancestors() {
        if ancestor.join(".shortcut-targets-by-id").exists() {
            return Some("Google Drive".to_string());
        }
        if ancestor.join(".dropbox").exists() || ancestor.join(".dropbox.attr").exists() {
            return Some("Dropbox".to_string());
        }
        if ancestor.join(".stfolder").exists() {
            return Some("Syncthing".to_string());
        }
    }
    None
}

fn validate_backup_folder(data_dir: &Path, candidate: &Path) -> KomaResult<PathBuf> {
    if candidate.as_os_str().is_empty() {
        return Err(KomaError::Validation(
            "Backup folder path cannot be empty".to_string(),
        ));
    }
    if candidate
        .components()
        .any(|c| c == std::path::Component::ParentDir)
    {
        return Err(KomaError::Validation(
            "Backup folder path cannot contain '..'".to_string(),
        ));
    }
    fs::create_dir_all(candidate)?;
    let canon_backup = canonicalize_root(candidate);
    let canon_data = canonicalize_root(data_dir);

    let key = |p: &Path| {
        format!(
            "{}\\",
            p.to_string_lossy()
                .replace('/', "\\")
                .trim_end_matches('\\')
                .to_ascii_lowercase()
        )
    };
    let backup_key = key(&canon_backup);
    let data_key = key(&canon_data);
    if backup_key.starts_with(&data_key) || data_key.starts_with(&backup_key) {
        return Err(KomaError::Validation(
            "Backup folder must be separate from Koma's live data folder".to_string(),
        ));
    }

    if IS_DEV_BUILD && let Some(daily_dir) = real_app_data_dir() {
        let daily_key = key(&canonicalize_root(&daily_dir));
        if backup_key.starts_with(&daily_key) {
            return Err(KomaError::Validation(
                "Koma Dev cannot write backups into the daily app's data folder".to_string(),
            ));
        }
    }

    Ok(canon_backup)
}

fn verify_sqlite_backup_file(path: &Path) -> KomaResult<()> {
    if !path.is_file() {
        return Err(KomaError::NotFound(format!(
            "Backup database file not found: {}",
            path.display()
        )));
    }
    let conn = Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    let has_projects_table: i32 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'projects'",
        [],
        |row| row.get(0),
    )?;
    if has_projects_table == 0 {
        return Err(KomaError::Validation(format!(
            "'{}' is not a valid Koma backup database",
            path.display()
        )));
    }
    Ok(())
}

fn files_match_size_and_mtime(src: &Path, dst: &Path) -> bool {
    let (Ok(src_meta), Ok(dst_meta)) = (fs::metadata(src), fs::metadata(dst)) else {
        return false;
    };
    if src_meta.len() != dst_meta.len() {
        return false;
    }
    let (Ok(src_mtime), Ok(dst_mtime)) = (src_meta.modified(), dst_meta.modified()) else {
        return false;
    };
    let src_secs = src_mtime
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dst_secs = dst_mtime
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    src_secs == dst_secs
}

fn atomic_copy_preserving_mtime(src: &Path, dst: &Path) -> KomaResult<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dst.with_extension(format!(
        "{}tmp-{}",
        dst.extension()
            .and_then(|e| e.to_str())
            .map(|e| format!("{e}."))
            .unwrap_or_default(),
        Uuid::new_v4().simple()
    ));
    fs::copy(src, &tmp)?;
    if let Ok(src_meta) = fs::metadata(src)
        && let Ok(mtime) = src_meta.modified()
        && let Ok(file) = OpenOptions::new().write(true).open(&tmp)
    {
        let _ = file.set_modified(mtime);
    }
    fs::rename(&tmp, dst)?;
    Ok(())
}

fn collect_relative_files(root: &Path) -> KomaResult<Vec<PathBuf>> {
    let mut out = Vec::new();
    if !root.is_dir() {
        return Ok(out);
    }
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let ft = entry.file_type()?;
            if ft.is_dir() {
                stack.push(path);
            } else if ft.is_file() {
                let name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or_default();
                if name.contains(".tmp-") {
                    continue;
                }
                if let Ok(rel) = path.strip_prefix(root) {
                    out.push(rel.to_path_buf());
                }
            }
        }
    }
    out.sort();
    Ok(out)
}

/// What a companion mirror does with the attached files (`files/`).
enum AttachedFiles {
    /// Leaves the destination's files alone.
    Skip,
    /// Copies what is there and removes nothing.
    CopyOnly,
    /// Copies, and removes what the source no longer has.
    Mirror,
    /// Like `Mirror`, but keeps these files (see [`attached_file_key`]) even without a copy.
    MirrorKeeping(HashSet<String>),
}

/// Compares attached files by their path under `files/`, whatever the case or separators.
fn attached_file_key(relative: &str) -> String {
    relative.replace('\\', "/").to_lowercase()
}

/// Mirrors companion directories (`files/`, `project-icons/`, `agents-md-backups/`) from `src_root` to `dst_root`,
/// skipping unchanged files and removing stale files no longer present in `src_root`.
/// `attached_files` decides what happens to `files/`.
fn mirror_companion_dirs(
    src_root: &Path,
    dst_root: &Path,
    attached_files: &AttachedFiles,
    copied: &mut Vec<String>,
    skipped: &mut Vec<String>,
) -> KomaResult<()> {
    for dir_name in COMPANION_DATA_DIRS {
        let policy = if *dir_name == TASK_FILES_DIR_NAME {
            attached_files
        } else {
            &AttachedFiles::Mirror
        };
        if matches!(policy, AttachedFiles::Skip) {
            continue;
        }
        let src_sub = src_root.join(dir_name);
        let dst_sub = dst_root.join(dir_name);
        let src_files = collect_relative_files(&src_sub)?;
        let src_set: HashSet<PathBuf> = src_files.iter().cloned().collect();

        for rel in &src_files {
            let src_file = src_sub.join(rel);
            let dst_file = dst_sub.join(rel);
            let label = format!("{dir_name}/{}", rel.to_string_lossy().replace('\\', "/"));
            if files_match_size_and_mtime(&src_file, &dst_file) {
                skipped.push(label);
            } else {
                atomic_copy_preserving_mtime(&src_file, &dst_file)?;
                copied.push(label);
            }
        }

        if dst_sub.is_dir() && !matches!(policy, AttachedFiles::CopyOnly) {
            for rel in collect_relative_files(&dst_sub)? {
                let kept = matches!(policy, AttachedFiles::MirrorKeeping(keep)
                    if keep.contains(&attached_file_key(&rel.to_string_lossy())));
                if !src_set.contains(&rel) && !kept {
                    let _ = fs::remove_file(dst_sub.join(&rel));
                }
            }
        }
    }
    Ok(())
}

fn format_modified_iso(meta: &fs::Metadata) -> String {
    meta.modified()
        .ok()
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_else(now_rfc3339)
}

fn collect_backup_meta_files(backup_dir: &Path, include_files: bool) -> Vec<BackupMetaFile> {
    let mut files = Vec::new();
    let db_path = backup_dir.join(BACKUP_DB_FILE);
    if let Ok(meta) = fs::metadata(&db_path) {
        files.push(BackupMetaFile {
            name: BACKUP_DB_FILE.to_string(),
            size: meta.len(),
            modified_at: format_modified_iso(&meta),
        });
    }
    for dir_name in COMPANION_DATA_DIRS {
        if *dir_name == TASK_FILES_DIR_NAME && !include_files {
            continue;
        }
        let sub = backup_dir.join(dir_name);
        if let Ok(rels) = collect_relative_files(&sub) {
            for rel in rels {
                let full = sub.join(&rel);
                if let Ok(meta) = fs::metadata(&full) {
                    files.push(BackupMetaFile {
                        name: format!("{dir_name}/{}", rel.to_string_lossy().replace('\\', "/")),
                        size: meta.len(),
                        modified_at: format_modified_iso(&meta),
                    });
                }
            }
        }
    }
    files
}

/// Number and total size of the attached files in a backup folder.
fn measure_backed_up_files(backup_dir: &Path) -> (u32, u64) {
    if !backup_dir.join(BACKUP_META_FILE).is_file() {
        return (0, 0);
    }
    let files_dir = backup_dir.join(TASK_FILES_DIR_NAME);
    let relative = collect_relative_files(&files_dir).unwrap_or_default();
    let bytes = relative
        .iter()
        .filter_map(|rel| fs::metadata(files_dir.join(rel)).ok())
        .map(|meta| meta.len())
        .sum();
    (relative.len() as u32, bytes)
}

/// Removes the attached files from the backup folder, after marking the backup as made without
/// them so that no PC takes their absence for a deletion. Refuses while the folder holds a backup
/// this PC hasn't loaded, whose files may exist nowhere else.
fn remove_backed_up_files(backup_dir: &Path, machine: &MachineConfig) -> KomaResult<()> {
    if !backup_dir.is_dir() {
        return Err(KomaError::NotFound(format!(
            "Backup folder can't be reached: {}",
            backup_dir.display()
        )));
    }
    let Some(mut meta) = read_backup_meta(backup_dir) else {
        return Ok(());
    };
    let files_dir = backup_dir.join(TASK_FILES_DIR_NAME);
    let has_files = !collect_relative_files(&files_dir)?.is_empty();
    if has_files && machine.last_seen_backup_id.as_deref() != Some(meta.backup_id.as_str()) {
        return Err(KomaError::Conflict(format!(
            "The backup folder holds a backup from '{}' that this PC hasn't loaded. Load it or back up first.",
            meta.source_machine
        )));
    }
    let files_prefix = format!("{TASK_FILES_DIR_NAME}/");
    meta.includes_files = Some(false);
    meta.files
        .retain(|file| !file.name.starts_with(&files_prefix));
    write_backup_meta(backup_dir, &meta)?;
    if files_dir.is_dir() {
        fs::remove_dir_all(&files_dir)?;
    }
    Ok(())
}

fn snapshot_stem_now(backup_id: &str) -> String {
    let ts = Utc::now().format("%Y%m%d-%H%M%S");
    let short: String = backup_id
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(8)
        .collect();
    format!("koma-{ts}-{short}")
}

fn save_snapshot_copy(
    snapshots_dir: &Path,
    src_db: &Path,
    sidecar: &SnapshotSidecarMeta,
) -> KomaResult<String> {
    fs::create_dir_all(snapshots_dir)?;
    let stem = snapshot_stem_now(&sidecar.backup_id);
    let dst_db = snapshots_dir.join(format!("{stem}.db"));
    let dst_meta = snapshots_dir.join(format!("{stem}.json"));
    atomic_copy_preserving_mtime(src_db, &dst_db)?;
    let mut json = serde_json::to_string_pretty(sidecar)?;
    json.push('\n');
    atomic_write_string(&dst_meta, &json)?;
    Ok(stem)
}

fn parse_rfc3339_utc(raw: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

#[derive(Debug, Clone)]
struct DiscoveredSnapshot {
    stem: String,
    /// The `.zip`, or the `.db` while it isn't compressed yet.
    path: PathBuf,
    meta_path: PathBuf,
    size_bytes: u64,
    sidecar: SnapshotSidecarMeta,
}

/// Compresses one snapshot into a `.zip` beside it and removes the original, once the `.zip` has
/// been read back in full (which also verifies its checksum).
fn compress_snapshot(db_path: &Path) -> KomaResult<()> {
    let zip_path = db_path.with_extension("zip");
    let tmp_path = db_path.with_extension(format!("zip.tmp-{}", Uuid::new_v4().simple()));
    let result: KomaResult<()> = (|| {
        let source_meta = fs::metadata(db_path)?;
        let options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .large_file(source_meta.len() >= u64::from(u32::MAX));
        let mut writer = ZipWriter::new(BufWriter::new(File::create(&tmp_path)?));
        writer
            .start_file(BACKUP_DB_FILE, options)
            .map_err(io::Error::from)?;
        io::copy(&mut BufReader::new(File::open(db_path)?), &mut writer)?;
        let file = writer
            .finish()
            .map_err(io::Error::from)?
            .into_inner()
            .map_err(io::IntoInnerError::into_error)?;
        if let Ok(modified) = source_meta.modified() {
            let _ = file.set_modified(modified);
        }
        drop(file);

        let unzipped_len = unzip_snapshot(&tmp_path, &mut io::sink())?;
        if unzipped_len != source_meta.len() {
            return Err(KomaError::Validation(format!(
                "'{}' did not compress correctly",
                db_path.display()
            )));
        }
        fs::rename(&tmp_path, &zip_path)?;
        fs::remove_file(db_path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/// Writes the database inside a compressed snapshot to `out`, returning its size.
fn unzip_snapshot(zip_path: &Path, out: &mut impl Write) -> KomaResult<u64> {
    let mut archive =
        ZipArchive::new(BufReader::new(File::open(zip_path)?)).map_err(io::Error::from)?;
    let mut entry = archive.by_name(BACKUP_DB_FILE).map_err(io::Error::from)?;
    Ok(io::copy(&mut entry, out)?)
}

/// Compresses the snapshots that still are plain databases. One that fails stays as it is and is
/// tried again after the next backup.
fn compress_rolling_snapshots(snapshots_dir: &Path) {
    for item in list_snapshots_in_dir(snapshots_dir) {
        if item.path.extension().is_some_and(|ext| ext == "db") {
            let _ = compress_snapshot(&item.path);
        }
    }
}

fn remove_snapshot(item: &DiscoveredSnapshot) {
    let _ = fs::remove_file(item.path.with_extension("db"));
    let _ = fs::remove_file(item.path.with_extension("zip"));
    let _ = fs::remove_file(&item.meta_path);
}

fn list_snapshots_in_dir(dir: &Path) -> Vec<DiscoveredSnapshot> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let is_zip = match path.extension().and_then(|e| e.to_str()) {
            Some("db") => false,
            Some("zip") => true,
            _ => continue,
        };
        // Both exist only when compressing was interrupted: the original is the sure one.
        if is_zip && path.with_extension("db").is_file() {
            continue;
        }
        let Some(stem) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        if stem.contains(".tmp-") {
            continue;
        }
        let Ok(file_meta) = fs::metadata(&path) else {
            continue;
        };
        let meta_path = dir.join(format!("{stem}.json"));
        let sidecar = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<SnapshotSidecarMeta>(&raw).ok())
            .unwrap_or_else(|| SnapshotSidecarMeta {
                backup_id: stem.clone(),
                created_at: format_modified_iso(&file_meta),
                source_machine: "Unknown".to_string(),
                mutation_seq: 0,
                last_mutation_at: None,
                reason: None,
            });
        items.push(DiscoveredSnapshot {
            stem,
            path,
            meta_path,
            size_bytes: file_meta.len(),
            sidecar,
        });
    }
    // Newest first.
    items.sort_by(|a, b| {
        parse_rfc3339_utc(&b.sidecar.created_at)
            .cmp(&parse_rfc3339_utc(&a.sidecar.created_at))
            .then_with(|| b.stem.cmp(&a.stem))
    });
    items
}

/// Retains the `MAX_RECENT_ROLLING_SNAPSHOTS` newest snapshots plus 1 latest snapshot per UTC day
/// for the last `MAX_DAILY_ROLLING_SNAPSHOT_DAYS` days, pruning older snapshots with their `.json`.
fn prune_rolling_snapshots(snapshots_dir: &Path) {
    let items = list_snapshots_in_dir(snapshots_dir);
    if items.len() <= MAX_RECENT_ROLLING_SNAPSHOTS {
        return;
    }
    let today = Utc::now().date_naive();
    let mut keep_stems: HashSet<String> = items
        .iter()
        .take(MAX_RECENT_ROLLING_SNAPSHOTS)
        .map(|s| s.stem.clone())
        .collect();
    let mut kept_days: HashSet<NaiveDate> = HashSet::new();

    for item in &items {
        if let Some(dt) = parse_rfc3339_utc(&item.sidecar.created_at) {
            let day = dt.date_naive();
            let age_days = (today - day).num_days();
            if (0..=MAX_DAILY_ROLLING_SNAPSHOT_DAYS).contains(&age_days) && kept_days.insert(day) {
                keep_stems.insert(item.stem.clone());
            }
        }
    }

    for item in items {
        if !keep_stems.contains(&item.stem) {
            remove_snapshot(&item);
        }
    }
}

fn prune_local_safety_snapshots(safety_dir: &Path) {
    let items = list_snapshots_in_dir(safety_dir);
    for item in items.into_iter().skip(MAX_LOCAL_SAFETY_SNAPSHOTS) {
        remove_snapshot(&item);
    }
}

fn should_archive_previous_to_rolling(
    snapshots_dir: &Path,
    prev_meta: &BackupMeta,
    current_machine_id: &str,
    trigger: BackupTrigger,
) -> bool {
    let existing = list_snapshots_in_dir(snapshots_dir);
    if existing
        .iter()
        .any(|s| s.sidecar.backup_id == prev_meta.backup_id)
    {
        return false;
    }
    if matches!(
        trigger,
        BackupTrigger::Manual | BackupTrigger::ConflictKeepLocal
    ) {
        return true;
    }
    if prev_meta.source_machine_id != current_machine_id {
        return true;
    }
    let Some(newest) = existing.first() else {
        return true;
    };
    match (
        parse_rfc3339_utc(&prev_meta.created_at),
        parse_rfc3339_utc(&newest.sidecar.created_at),
    ) {
        (Some(prev_dt), Some(newest_dt)) => {
            (prev_dt - newest_dt).num_seconds().abs() >= MIN_ROLLING_SNAPSHOT_GAP_SECS
        }
        _ => true,
    }
}

fn detect_pending_conflict(
    machine: &MachineConfig,
    backup_dir: &Path,
    db_seq: u64,
    db_last_mutation_at: Option<&str>,
    has_user_data: bool,
) -> Option<BackupConflict> {
    let meta = read_backup_meta(backup_dir)?;
    if !backup_dir.join(BACKUP_DB_FILE).is_file() {
        return None;
    }
    if machine.last_seen_backup_id.as_deref() == Some(meta.backup_id.as_str()) {
        return None;
    }
    let local_has_unsynced_changes = if machine.last_seen_backup_id.is_some() {
        db_seq > machine.last_backed_up_seq
    } else {
        has_user_data
    };
    if !local_has_unsynced_changes {
        return None;
    }
    Some(BackupConflict {
        backup_id: meta.backup_id,
        backup_created_at: meta.created_at,
        backup_source_machine: meta.source_machine,
        backup_last_mutation_at: meta.last_mutation_at,
        local_machine: machine.machine_name.clone(),
        local_last_mutation_at: db_last_mutation_at.map(str::to_string),
    })
}

fn compute_is_dirty(machine: &MachineConfig, backup_dir: Option<&Path>, db_seq: u64) -> bool {
    let Some(dir) = backup_dir else {
        return false;
    };
    if !dir.join(BACKUP_META_FILE).is_file() || !dir.join(BACKUP_DB_FILE).is_file() {
        return true;
    }
    if machine.files_pending {
        return true;
    }
    if machine.last_seen_backup_id.is_none() {
        return db_seq > 0;
    }
    db_seq > machine.last_backed_up_seq
}

impl Engine {
    /// What loading a backup does with this PC's attached files, once its database is in place.
    /// A file goes only when the backup is known to hold the files, this PC backs up its own, and
    /// no task links to it anymore.
    fn attached_files_on_load(
        &self,
        machine: &MachineConfig,
        meta: Option<&BackupMeta>,
    ) -> AttachedFiles {
        match meta.and_then(|m| m.includes_files) {
            Some(false) => AttachedFiles::Skip,
            Some(true) if machine.include_files => match self.linked_attached_files() {
                Ok(linked) => AttachedFiles::MirrorKeeping(linked),
                Err(_) => AttachedFiles::CopyOnly,
            },
            _ => AttachedFiles::CopyOnly,
        }
    }

    /// Every Koma-managed file a task links to, as [`attached_file_key`].
    fn linked_attached_files(&self) -> KomaResult<HashSet<String>> {
        let mut linked = HashSet::new();
        for stored in self.db.list_all_tasks()? {
            for file in &stored.task.files {
                let path = file.path.replace('\\', "/");
                if let Some(name) = strip_owned_task_file_suffix(&path, &stored.task.id) {
                    linked.insert(attached_file_key(&format!(
                        "{}/{}/{name}",
                        stored.project_uid, stored.task.id
                    )));
                }
            }
        }
        Ok(linked)
    }

    /// Checks `backup_dir` on engine startup and automatically restores a strictly-newer backup
    /// when `load_backup_on_open` is enabled and this PC has zero un-backed-up local changes.
    pub(crate) fn apply_startup_backup_sync(&self) -> StartupBackupSyncNote {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return StartupBackupSyncNote::default();
        };
        let initial_machine = load_machine_config(data_dir);
        if !initial_machine.load_backup_on_open {
            return StartupBackupSyncNote::default();
        }
        let Some(raw_dir) = initial_machine
            .backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return StartupBackupSyncNote::default();
        };
        let backup_dir = PathBuf::from(raw_dir);
        let Some(initial_meta) = read_backup_meta(&backup_dir) else {
            return StartupBackupSyncNote::default();
        };
        if initial_machine.last_seen_backup_id.as_deref() == Some(initial_meta.backup_id.as_str()) {
            return StartupBackupSyncNote::default();
        }

        let Some(_lock) = BackupLockGuard::try_acquire(data_dir) else {
            return StartupBackupSyncNote::default();
        };

        // Re-read machine config and metadata under the cross-process lock.
        let mut machine = load_machine_config(data_dir);
        let Some(meta) = read_backup_meta(&backup_dir) else {
            return StartupBackupSyncNote::default();
        };
        if machine.last_seen_backup_id.as_deref() == Some(meta.backup_id.as_str()) {
            return StartupBackupSyncNote::default();
        }
        let backup_db = backup_dir.join(BACKUP_DB_FILE);
        if verify_sqlite_backup_file(&backup_db).is_err() {
            return StartupBackupSyncNote::default();
        }

        let Ok(sync_state) = self.db.read_sync_state() else {
            return StartupBackupSyncNote::default();
        };
        let has_user_data = self.db.has_any_user_data().unwrap_or(false);
        if detect_pending_conflict(
            &machine,
            &backup_dir,
            sync_state.mutation_seq,
            sync_state.last_mutation_at.as_deref(),
            has_user_data,
        )
        .is_some()
        {
            return StartupBackupSyncNote::default();
        }

        // Safe to auto-load: save a local safety snapshot if this PC had previous data.
        if has_user_data {
            let _ = self.save_local_safety_snapshot_locked(
                data_dir,
                &machine,
                "Before automatic on-open backup load",
            );
        }
        if self.db.restore_from_file(&backup_db).is_err() {
            return StartupBackupSyncNote::default();
        }
        let mut copied = Vec::new();
        let mut skipped = Vec::new();
        let attached_files = self.attached_files_on_load(&machine, Some(&meta));
        let _ = mirror_companion_dirs(
            &backup_dir,
            data_dir,
            &attached_files,
            &mut copied,
            &mut skipped,
        );

        let restored_seq = self
            .db
            .read_sync_state()
            .map(|s| s.mutation_seq)
            .unwrap_or(meta.mutation_seq);
        machine.last_seen_backup_id = Some(meta.backup_id);
        machine.last_backed_up_seq = restored_seq;
        let _ = save_machine_config(data_dir, &machine);

        StartupBackupSyncNote {
            auto_loaded: true,
            source_machine: Some(meta.source_machine),
        }
    }

    /// Reads current backup configuration, dirty state, cloud-sync provider hint, and conflict status.
    pub fn backup_status(&self) -> KomaResult<BackupStatus> {
        let startup_note = self
            .startup_backup_note
            .lock()
            .map(|n| n.clone())
            .unwrap_or_default();
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Ok(BackupStatus {
                backup_dir: String::new(),
                interval_minutes: DEFAULT_BACKUP_INTERVAL_MINUTES,
                backup_on_close: true,
                load_backup_on_open: true,
                include_files: true,
                backed_up_file_count: 0,
                backed_up_file_bytes: 0,
                is_dirty: false,
                last_at: None,
                last_result: None,
                last_error: None,
                cloud_sync_provider: None,
                cloud_sync_warning: false,
                snapshot_count: 0,
                pending_conflict: None,
                auto_loaded_on_open: false,
                auto_loaded_from_machine: None,
            });
        };
        let machine = load_machine_config(data_dir);
        self.build_backup_status(data_dir, &machine, &startup_note)
    }

    fn build_backup_status(
        &self,
        _data_dir: &Path,
        machine: &MachineConfig,
        startup_note: &StartupBackupSyncNote,
    ) -> KomaResult<BackupStatus> {
        let sync_state = self.db.read_sync_state()?;
        let has_user_data = self.db.has_any_user_data()?;
        let backup_path = machine
            .backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        let cloud_sync_provider = backup_path.as_deref().and_then(detect_cloud_sync_provider);
        let cloud_sync_warning = backup_path.is_some() && cloud_sync_provider.is_none();

        let pending_conflict = backup_path.as_deref().and_then(|dir| {
            detect_pending_conflict(
                machine,
                dir,
                sync_state.mutation_seq,
                sync_state.last_mutation_at.as_deref(),
                has_user_data,
            )
        });

        let snapshot_count = backup_path
            .as_deref()
            .map(|dir| list_snapshots_in_dir(&dir.join(SNAPSHOTS_DIR_NAME)).len() as u32)
            .unwrap_or(0);

        let is_dirty = compute_is_dirty(machine, backup_path.as_deref(), sync_state.mutation_seq);
        let (backed_up_file_count, backed_up_file_bytes) = backup_path
            .as_deref()
            .map(measure_backed_up_files)
            .unwrap_or_default();

        Ok(BackupStatus {
            backup_dir: backup_path
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default(),
            interval_minutes: machine.backup_interval_minutes,
            backup_on_close: machine.backup_on_close,
            load_backup_on_open: machine.load_backup_on_open,
            include_files: machine.include_files,
            backed_up_file_count,
            backed_up_file_bytes,
            is_dirty,
            last_at: machine.last_backup_at.clone(),
            last_result: machine.last_backup_result,
            last_error: machine.last_backup_error.clone(),
            cloud_sync_provider,
            cloud_sync_warning,
            snapshot_count,
            pending_conflict,
            auto_loaded_on_open: startup_note.auto_loaded,
            auto_loaded_from_machine: startup_note.source_machine.clone(),
        })
    }

    /// Updates PC-local backup preferences in `<data_dir>/machine.json`.
    /// Picking a brand-new empty backup folder runs an initial backup right away; picking an
    /// existing backup folder on an empty PC loads it immediately (or flags a conflict if both have data).
    pub fn update_backup_settings(
        &self,
        input: UpdateBackupSettingsInput,
    ) -> KomaResult<BackupStatus> {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Err(KomaError::Validation(
                "Backups require an on-disk Koma data folder".to_string(),
            ));
        };

        let mut new_empty_folder_selected = false;
        let mut existing_folder_selected = false;
        {
            let _backup_lock = if input.include_files == Some(false) {
                Some(BackupLockGuard::acquire_blocking(
                    data_dir,
                    Duration::from_secs(10),
                )?)
            } else {
                None
            };
            let _io = self.lock_io()?;
            let mut machine = load_machine_config(data_dir);

            if let Some(interval) = input.backup_interval_minutes {
                if !(MIN_BACKUP_INTERVAL_MINUTES..=MAX_BACKUP_INTERVAL_MINUTES).contains(&interval)
                {
                    return Err(KomaError::Validation(format!(
                        "Backup interval must be between {MIN_BACKUP_INTERVAL_MINUTES} and {MAX_BACKUP_INTERVAL_MINUTES} minutes"
                    )));
                }
                machine.backup_interval_minutes = interval;
            }
            if let Some(on_close) = input.backup_on_close {
                machine.backup_on_close = on_close;
            }
            if let Some(on_open) = input.load_backup_on_open {
                machine.load_backup_on_open = on_open;
            }
            if let Some(include_files) = input.include_files
                && include_files != machine.include_files
            {
                if !include_files
                    && let Some(dir) = machine.backup_dir.as_deref().map(str::trim)
                    && !dir.is_empty()
                {
                    remove_backed_up_files(Path::new(dir), &machine)?;
                }
                machine.include_files = include_files;
                machine.files_pending = include_files;
            }
            if let Some(raw_dir) = input.backup_dir {
                let trimmed = raw_dir.trim();
                if trimmed.is_empty() {
                    machine.backup_dir = None;
                    machine.last_seen_backup_id = None;
                } else {
                    let validated = validate_backup_folder(data_dir, Path::new(trimmed))?;
                    let validated_str = validated.to_string_lossy().to_string();
                    let changed = machine
                        .backup_dir
                        .as_deref()
                        .is_none_or(|prev| !prev.eq_ignore_ascii_case(&validated_str));
                    if changed {
                        machine.backup_dir = Some(validated_str);
                        machine.last_seen_backup_id = None;
                        if read_backup_meta(&validated).is_some()
                            && validated.join(BACKUP_DB_FILE).is_file()
                        {
                            existing_folder_selected = true;
                        } else {
                            new_empty_folder_selected = true;
                        }
                    }
                }
            }

            save_machine_config(data_dir, &machine)?;
        }

        if new_empty_folder_selected {
            let report = self.run_backup(BackupTrigger::InitialSetup)?;
            return Ok(report.status);
        }
        if existing_folder_selected {
            let machine = load_machine_config(data_dir);
            if machine.load_backup_on_open && !self.db.has_any_user_data()? {
                let _ = self.restore_backup(RestoreBackupInput {
                    source_folder: None,
                    snapshot_id: Some("latest".to_string()),
                })?;
            }
        }
        self.backup_status()
    }

    /// Runs an online hot backup of `koma.db` + companion data folders into the configured `backup_dir`.
    pub fn run_backup(&self, trigger: BackupTrigger) -> KomaResult<BackupRunReport> {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Err(KomaError::Validation(
                "Backups require an on-disk Koma data folder".to_string(),
            ));
        };
        let _lock = BackupLockGuard::acquire_blocking(data_dir, Duration::from_secs(10))?;
        self.run_backup_locked(data_dir, trigger)
    }

    fn run_backup_locked(
        &self,
        data_dir: &Path,
        trigger: BackupTrigger,
    ) -> KomaResult<BackupRunReport> {
        let io_guard = self.lock_io()?;
        let mut machine = load_machine_config(data_dir);
        let Some(raw_dir) = machine.backup_dir.clone().filter(|s| !s.trim().is_empty()) else {
            return Err(KomaError::Validation(
                "No backup folder is configured".to_string(),
            ));
        };
        let backup_dir = PathBuf::from(&raw_dir);
        let sync_state = self.db.read_sync_state()?;
        let has_user_data = self.db.has_any_user_data()?;

        if trigger != BackupTrigger::ConflictKeepLocal
            && let Some(conflict) = detect_pending_conflict(
                &machine,
                &backup_dir,
                sync_state.mutation_seq,
                sync_state.last_mutation_at.as_deref(),
                has_user_data,
            )
        {
            return Err(KomaError::Conflict(format!(
                "Backup folder contains unmerged changes from '{}'. Resolve the backup conflict before writing a new backup.",
                conflict.backup_source_machine
            )));
        }

        struct BackupWriteOutcome {
            backup_id: String,
            created_at: String,
            copied: Vec<String>,
            skipped: Vec<String>,
            snapshot_saved: bool,
        }

        let outcome: KomaResult<BackupWriteOutcome> = (|| {
            fs::create_dir_all(&backup_dir)?;
            let snapshots_dir = backup_dir.join(SNAPSHOTS_DIR_NAME);
            let prev_meta = read_backup_meta(&backup_dir);
            let prev_db = backup_dir.join(BACKUP_DB_FILE);

            let mut snapshot_saved = false;
            if let Some(ref prev) = prev_meta
                && prev_db.is_file()
                && should_archive_previous_to_rolling(
                    &snapshots_dir,
                    prev,
                    &machine.machine_id,
                    trigger,
                )
            {
                let reason = match trigger {
                    BackupTrigger::ConflictKeepLocal => {
                        Some("Archived before keeping local PC data".to_string())
                    }
                    BackupTrigger::Manual => Some("Before manual backup".to_string()),
                    _ => Some("Rolling snapshot".to_string()),
                };
                let _ = save_snapshot_copy(
                    &snapshots_dir,
                    &prev_db,
                    &SnapshotSidecarMeta {
                        backup_id: prev.backup_id.clone(),
                        created_at: prev.created_at.clone(),
                        source_machine: prev.source_machine.clone(),
                        mutation_seq: prev.mutation_seq,
                        last_mutation_at: prev.last_mutation_at.clone(),
                        reason,
                    },
                )?;
                snapshot_saved = true;
            }

            self.db.backup_to_file(&backup_dir.join(BACKUP_DB_FILE))?;
            let mut copied = vec![BACKUP_DB_FILE.to_string()];
            let mut skipped = Vec::new();
            let attached_files = if machine.include_files {
                AttachedFiles::Mirror
            } else {
                AttachedFiles::Skip
            };
            mirror_companion_dirs(
                data_dir,
                &backup_dir,
                &attached_files,
                &mut copied,
                &mut skipped,
            )?;

            // On the very first backup into a folder, also seed one initial rolling snapshot.
            if prev_meta.is_none() {
                let first_id = Uuid::new_v4().to_string();
                let now = now_rfc3339();
                let _ = save_snapshot_copy(
                    &snapshots_dir,
                    &backup_dir.join(BACKUP_DB_FILE),
                    &SnapshotSidecarMeta {
                        backup_id: first_id,
                        created_at: now,
                        source_machine: machine.machine_name.clone(),
                        mutation_seq: sync_state.mutation_seq,
                        last_mutation_at: sync_state.last_mutation_at.clone(),
                        reason: Some("Initial backup snapshot".to_string()),
                    },
                )?;
                snapshot_saved = true;
            }

            prune_rolling_snapshots(&snapshots_dir);

            let backup_id = Uuid::new_v4().to_string();
            let created_at = now_rfc3339();
            let meta = BackupMeta {
                version: 1,
                backup_id: backup_id.clone(),
                parent_backup_id: prev_meta.map(|m| m.backup_id),
                created_at: created_at.clone(),
                source_machine_id: machine.machine_id.clone(),
                source_machine: machine.machine_name.clone(),
                source_data_dir: data_dir.to_string_lossy().to_string(),
                mutation_seq: sync_state.mutation_seq,
                last_mutation_at: sync_state.last_mutation_at.clone(),
                copied: copied.clone(),
                skipped: skipped.clone(),
                files: collect_backup_meta_files(&backup_dir, machine.include_files),
                includes_files: Some(machine.include_files),
            };
            write_backup_meta(&backup_dir, &meta)?;
            Ok(BackupWriteOutcome {
                backup_id,
                created_at,
                copied,
                skipped,
                snapshot_saved,
            })
        })();

        match outcome {
            Ok(BackupWriteOutcome {
                backup_id,
                created_at,
                copied,
                skipped,
                snapshot_saved,
            }) => {
                machine.last_backup_at = Some(created_at.clone());
                machine.last_backup_result = Some(BackupResultKind::Success);
                machine.last_backup_error = None;
                machine.last_backed_up_seq = sync_state.mutation_seq;
                machine.last_seen_backup_id = Some(backup_id.clone());
                machine.files_pending = false;
                save_machine_config(data_dir, &machine)?;
                // The backup is complete: compress the older copies without holding up edits, and
                // leave it to the next backup when Koma is closing.
                drop(io_guard);
                if trigger != BackupTrigger::Shutdown {
                    compress_rolling_snapshots(&backup_dir.join(SNAPSHOTS_DIR_NAME));
                }
                let startup_note = self
                    .startup_backup_note
                    .lock()
                    .map(|n| n.clone())
                    .unwrap_or_default();
                let status = self.build_backup_status(data_dir, &machine, &startup_note)?;
                Ok(BackupRunReport {
                    backup_id,
                    created_at,
                    trigger,
                    copied,
                    skipped,
                    snapshot_saved,
                    status,
                })
            }
            Err(err) => {
                machine.last_backup_at = Some(now_rfc3339());
                machine.last_backup_result = Some(BackupResultKind::Failed);
                machine.last_backup_error = Some(err.to_string());
                let _ = save_machine_config(data_dir, &machine);
                Err(err)
            }
        }
    }

    /// Runs a scheduled timer backup when a folder is set, no conflict exists, local data is dirty,
    /// and at least `backup_interval_minutes` have elapsed since the last backup attempt.
    pub fn run_backup_if_due(&self, trigger: BackupTrigger) -> KomaResult<Option<BackupRunReport>> {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Ok(None);
        };
        let machine = load_machine_config(data_dir);
        let Some(raw_dir) = machine
            .backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };
        let backup_dir = PathBuf::from(raw_dir);
        let sync_state = self.db.read_sync_state()?;
        let has_user_data = self.db.has_any_user_data()?;

        if detect_pending_conflict(
            &machine,
            &backup_dir,
            sync_state.mutation_seq,
            sync_state.last_mutation_at.as_deref(),
            has_user_data,
        )
        .is_some()
        {
            return Ok(None);
        }

        if !compute_is_dirty(&machine, Some(&backup_dir), sync_state.mutation_seq) {
            return Ok(None);
        }

        if let Some(last_at) = machine
            .last_backup_at
            .as_deref()
            .and_then(parse_rfc3339_utc)
        {
            let min_secs = i64::from(machine.backup_interval_minutes) * 60;
            if (Utc::now() - last_at).num_seconds() < min_secs {
                return Ok(None);
            }
        }

        let Some(_lock) = BackupLockGuard::try_acquire(data_dir) else {
            return Ok(None);
        };
        self.run_backup_locked(data_dir, trigger).map(Some)
    }

    /// Non-blocking opportunistic backup check invoked after headless CLI/MCP writes.
    pub fn maybe_run_headless_backup(&self, force_if_dirty: bool) {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return;
        };
        if force_if_dirty {
            let machine = load_machine_config(data_dir);
            let Some(raw_dir) = machine
                .backup_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                return;
            };
            let backup_dir = PathBuf::from(raw_dir);
            let Ok(sync_state) = self.db.read_sync_state() else {
                return;
            };
            let has_user_data = self.db.has_any_user_data().unwrap_or(false);
            if detect_pending_conflict(
                &machine,
                &backup_dir,
                sync_state.mutation_seq,
                sync_state.last_mutation_at.as_deref(),
                has_user_data,
            )
            .is_some()
            {
                return;
            }
            if compute_is_dirty(&machine, Some(&backup_dir), sync_state.mutation_seq)
                && let Some(_lock) = BackupLockGuard::try_acquire(data_dir)
            {
                let _ = self.run_backup_locked(data_dir, BackupTrigger::Headless);
            }
            return;
        }
        let _ = self.run_backup_if_due(BackupTrigger::Headless);
    }

    /// Runs a final clean-shutdown backup when `backup_on_close` is enabled and local changes are dirty.
    pub fn run_shutdown_backup_if_needed(&self) {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return;
        };
        let machine = load_machine_config(data_dir);
        if !machine.backup_on_close {
            return;
        }
        let Some(raw_dir) = machine
            .backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return;
        };
        let backup_dir = PathBuf::from(raw_dir);
        let Ok(sync_state) = self.db.read_sync_state() else {
            return;
        };
        let has_user_data = self.db.has_any_user_data().unwrap_or(false);
        if detect_pending_conflict(
            &machine,
            &backup_dir,
            sync_state.mutation_seq,
            sync_state.last_mutation_at.as_deref(),
            has_user_data,
        )
        .is_some()
        {
            return;
        }
        if !compute_is_dirty(&machine, Some(&backup_dir), sync_state.mutation_seq) {
            return;
        }
        if let Ok(_lock) = BackupLockGuard::acquire_blocking(data_dir, Duration::from_secs(5)) {
            let _ = self.run_backup_locked(data_dir, BackupTrigger::Shutdown);
        }
    }

    /// Lists available restore points (latest mirror, rolling snapshots, and local safety snapshots).
    pub fn inspect_restore_points(
        &self,
        source_folder: Option<&str>,
    ) -> KomaResult<RestoreInspection> {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Err(KomaError::Validation(
                "Restore requires an on-disk Koma data folder".to_string(),
            ));
        };
        let machine = load_machine_config(data_dir);
        let folder = source_folder
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                machine
                    .backup_dir
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(PathBuf::from)
            });

        let mut latest_meta = None;
        let mut snapshots = Vec::new();
        let folder_path = folder
            .as_ref()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        if let Some(ref dir) = folder {
            let latest_db = dir.join(BACKUP_DB_FILE);
            if latest_db.is_file()
                && let Ok(db_meta) = fs::metadata(&latest_db)
            {
                let meta = read_backup_meta(dir);
                let includes_files = meta.as_ref().and_then(|m| m.includes_files);
                let reason = if includes_files == Some(false) {
                    "Without attached files"
                } else {
                    "Latest mirror (includes companion files)"
                };
                latest_meta = Some(BackupSnapshotEntry {
                    id: "latest".to_string(),
                    kind: SnapshotKind::Latest,
                    created_at: meta
                        .as_ref()
                        .map(|m| m.created_at.clone())
                        .unwrap_or_else(|| format_modified_iso(&db_meta)),
                    source_machine: meta
                        .as_ref()
                        .map(|m| m.source_machine.clone())
                        .unwrap_or_else(|| "Backup Folder".to_string()),
                    size_bytes: db_meta.len(),
                    reason: Some(reason.to_string()),
                    includes_files,
                });
            }

            for item in list_snapshots_in_dir(&dir.join(SNAPSHOTS_DIR_NAME)) {
                snapshots.push(BackupSnapshotEntry {
                    id: format!("rolling:{}", item.stem),
                    kind: SnapshotKind::Rolling,
                    created_at: item.sidecar.created_at,
                    source_machine: item.sidecar.source_machine,
                    size_bytes: item.size_bytes,
                    reason: item.sidecar.reason,
                    includes_files: None,
                });
            }
        }

        // Include local pre-restore safety snapshots when inspecting the default folder.
        if source_folder.map(str::trim).unwrap_or("").is_empty() {
            for item in list_snapshots_in_dir(&data_dir.join(LOCAL_SAFETY_DIR_NAME)) {
                snapshots.push(BackupSnapshotEntry {
                    id: format!("safety:{}", item.stem),
                    kind: SnapshotKind::LocalSafety,
                    created_at: item.sidecar.created_at,
                    source_machine: item.sidecar.source_machine,
                    size_bytes: item.size_bytes,
                    reason: item.sidecar.reason,
                    includes_files: None,
                });
            }
        }

        Ok(RestoreInspection {
            folder_path,
            has_latest: latest_meta.is_some(),
            latest_meta,
            snapshots,
        })
    }

    fn save_local_safety_snapshot_locked(
        &self,
        data_dir: &Path,
        machine: &MachineConfig,
        reason: &str,
    ) -> KomaResult<String> {
        let safety_dir = data_dir.join(LOCAL_SAFETY_DIR_NAME);
        fs::create_dir_all(&safety_dir)?;
        let sync_state = self.db.read_sync_state()?;
        let id = Uuid::new_v4().to_string();
        let stem = snapshot_stem_now(&id);
        let dst_db = safety_dir.join(format!("{stem}.db"));
        let dst_meta = safety_dir.join(format!("{stem}.json"));
        self.db.backup_to_file(&dst_db)?;
        let sidecar = SnapshotSidecarMeta {
            backup_id: id,
            created_at: now_rfc3339(),
            source_machine: machine.machine_name.clone(),
            mutation_seq: sync_state.mutation_seq,
            last_mutation_at: sync_state.last_mutation_at,
            reason: Some(reason.to_string()),
        };
        let mut json = serde_json::to_string_pretty(&sidecar)?;
        json.push('\n');
        atomic_write_string(&dst_meta, &json)?;
        prune_local_safety_snapshots(&safety_dir);
        Ok(format!("safety:{stem}"))
    }

    /// Restores `koma.db` (and companion files when restoring `"latest"`) live without closing handles,
    /// saving a local safety snapshot first so a restore can always be undone.
    pub fn restore_backup(&self, input: RestoreBackupInput) -> KomaResult<RestoreBackupReport> {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return Err(KomaError::Validation(
                "Restore requires an on-disk Koma data folder".to_string(),
            ));
        };
        let _lock = BackupLockGuard::acquire_blocking(data_dir, Duration::from_secs(10))?;
        self.restore_backup_locked(data_dir, input)
    }

    fn restore_backup_locked(
        &self,
        data_dir: &Path,
        input: RestoreBackupInput,
    ) -> KomaResult<RestoreBackupReport> {
        let _io = self.lock_io()?;
        let mut machine = load_machine_config(data_dir);
        let snapshot_id = input
            .snapshot_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("latest");

        let explicit_folder = input
            .source_folder
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        let configured_folder = machine
            .backup_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        // Holds an unzipped snapshot until the restore is over.
        let unzipped_snapshot;
        let (src_db_path, companion_root, source_machine, created_at, synced_backup_id) =
            if let Some(stem) = snapshot_id.strip_prefix("safety:") {
                let safety_dir = data_dir.join(LOCAL_SAFETY_DIR_NAME);
                let db_path = safety_dir.join(format!("{stem}.db"));
                let meta_path = safety_dir.join(format!("{stem}.json"));
                let sidecar = fs::read_to_string(&meta_path)
                    .ok()
                    .and_then(|r| serde_json::from_str::<SnapshotSidecarMeta>(&r).ok());
                let created = sidecar
                    .as_ref()
                    .map(|s| s.created_at.clone())
                    .unwrap_or_else(now_rfc3339);
                let mach = sidecar
                    .as_ref()
                    .map(|s| s.source_machine.clone())
                    .unwrap_or_else(|| machine.machine_name.clone());
                (db_path, None, mach, created, None)
            } else {
                let folder = explicit_folder
                    .clone()
                    .or_else(|| configured_folder.clone())
                    .ok_or_else(|| {
                        KomaError::Validation("Choose a backup folder to restore from".to_string())
                    })?;
                if let Some(stem) = snapshot_id.strip_prefix("rolling:") {
                    let snap_dir = folder.join(SNAPSHOTS_DIR_NAME);
                    let mut db_path = snap_dir.join(format!("{stem}.db"));
                    let zip_path = snap_dir.join(format!("{stem}.zip"));
                    if !db_path.is_file() && zip_path.is_file() {
                        let mut unzipped = tempfile::Builder::new()
                            .prefix("restore-")
                            .suffix(".db")
                            .tempfile_in(data_dir)?;
                        unzip_snapshot(&zip_path, unzipped.as_file_mut())?;
                        unzipped_snapshot = unzipped.into_temp_path();
                        db_path = unzipped_snapshot.to_path_buf();
                    }
                    let meta_path = snap_dir.join(format!("{stem}.json"));
                    let sidecar = fs::read_to_string(&meta_path)
                        .ok()
                        .and_then(|r| serde_json::from_str::<SnapshotSidecarMeta>(&r).ok());
                    let created = sidecar
                        .as_ref()
                        .map(|s| s.created_at.clone())
                        .unwrap_or_else(now_rfc3339);
                    let mach = sidecar
                        .as_ref()
                        .map(|s| s.source_machine.clone())
                        .unwrap_or_else(|| "Backup Snapshot".to_string());
                    (db_path, None, mach, created, None)
                } else {
                    let db_path = folder.join(BACKUP_DB_FILE);
                    let meta = read_backup_meta(&folder);
                    let created = meta
                        .as_ref()
                        .map(|m| m.created_at.clone())
                        .unwrap_or_else(now_rfc3339);
                    let mach = meta
                        .as_ref()
                        .map(|m| m.source_machine.clone())
                        .unwrap_or_else(|| "Backup Folder".to_string());
                    let is_configured = explicit_folder.is_none()
                        || configured_folder
                            .as_ref()
                            .zip(explicit_folder.as_ref())
                            .is_some_and(|(a, b)| canonicalize_root(a) == canonicalize_root(b));
                    let synced_id = if is_configured {
                        meta.map(|m| m.backup_id)
                    } else {
                        None
                    };
                    (db_path, Some(folder), mach, created, synced_id)
                }
            };

        verify_sqlite_backup_file(&src_db_path)?;

        let safety_snapshot_id = if self.db.has_any_user_data()? {
            Some(self.save_local_safety_snapshot_locked(
                data_dir,
                &machine,
                "Before manual restore",
            )?)
        } else {
            None
        };

        self.db.restore_from_file(&src_db_path)?;
        self.forget_projects_outside_sandbox()?;

        let mut copied = vec![BACKUP_DB_FILE.to_string()];
        if let Some(ref root) = companion_root {
            let mut skipped = Vec::new();
            let meta = read_backup_meta(root);
            let attached_files = self.attached_files_on_load(&machine, meta.as_ref());
            mirror_companion_dirs(root, data_dir, &attached_files, &mut copied, &mut skipped)?;
        }

        let restored_seq = self.db.read_sync_state()?.mutation_seq;
        if let Some(bid) = synced_backup_id {
            machine.last_seen_backup_id = Some(bid);
            machine.last_backed_up_seq = restored_seq;
        } else {
            // Restoring an older rolling/safety snapshot makes local DB intentionally diverge from `latest`,
            // so mark it dirty relative to `latest` (while aligning `last_seen_backup_id` with current `latest`
            // so the next backup updates `latest` cleanly instead of flagging an external conflict).
            if let Some(ref cfg_dir) = configured_folder
                && let Some(cur_meta) = read_backup_meta(cfg_dir)
            {
                machine.last_seen_backup_id = Some(cur_meta.backup_id);
                let bumped = self.db.record_mutation()?;
                machine.last_backed_up_seq = bumped.mutation_seq.saturating_sub(1);
            }
        }
        save_machine_config(data_dir, &machine)?;

        let startup_note = self
            .startup_backup_note
            .lock()
            .map(|n| n.clone())
            .unwrap_or_default();
        let status = self.build_backup_status(data_dir, &machine, &startup_note)?;
        Ok(RestoreBackupReport {
            restored_from: snapshot_id.to_string(),
            source_machine,
            backup_created_at: created_at,
            safety_snapshot_id,
            copied,
            status,
        })
    }

    /// Resolves an active multi-machine backup conflict either by loading the shared backup
    /// (`LoadBackup`) or overwriting the shared backup with this PC's data (`KeepLocal`).
    pub fn resolve_backup_conflict(
        &self,
        resolution: BackupConflictResolution,
    ) -> KomaResult<BackupStatus> {
        match resolution {
            BackupConflictResolution::LoadBackup => {
                let report = self.restore_backup(RestoreBackupInput {
                    source_folder: None,
                    snapshot_id: Some("latest".to_string()),
                })?;
                Ok(report.status)
            }
            BackupConflictResolution::KeepLocal => {
                let report = self.run_backup(BackupTrigger::ConflictKeepLocal)?;
                Ok(report.status)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::db::Database;
    use crate::model::{CreateTaskInput, TaskFilter};

    fn open_test_engine(data_dir: &Path) -> Engine {
        fs::create_dir_all(data_dir).unwrap();
        Engine::open(&data_dir.join(BACKUP_DB_FILE)).unwrap()
    }

    #[test]
    fn online_backup_writes_clean_sidecar_free_db_and_rolling_snapshots() {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("data");
        let backup_dir = temp.path().join("Google Drive").join("KomaBackup");
        let project_dir = temp.path().join("Projects").join("Alpha");
        fs::create_dir_all(&project_dir).unwrap();

        // Simulate companion files in `data_dir`.
        fs::create_dir_all(data_dir.join("files").join("p1")).unwrap();
        fs::write(data_dir.join("files").join("p1").join("note.md"), "hello").unwrap();

        let engine = open_test_engine(&data_dir);
        let proj = engine.init_project(&project_dir, "Alpha", "ALPH").unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "First Task".to_string(),
                ..Default::default()
            })
            .unwrap();

        // Selecting a new empty backup folder runs an initial backup automatically.
        let status = engine
            .update_backup_settings(UpdateBackupSettingsInput {
                backup_dir: Some(backup_dir.to_string_lossy().to_string()),
                backup_interval_minutes: Some(10),
                backup_on_close: Some(true),
                load_backup_on_open: Some(true),
                include_files: None,
            })
            .unwrap();

        assert_eq!(status.cloud_sync_provider.as_deref(), Some("Google Drive"));
        assert!(!status.cloud_sync_warning);
        assert!(!status.is_dirty);
        assert_eq!(status.last_result, Some(BackupResultKind::Success));
        assert!(backup_dir.join("koma.db").is_file());
        assert!(!backup_dir.join("koma.db-wal").exists());
        assert!(!backup_dir.join("koma.db-shm").exists());
        assert!(
            backup_dir
                .join("files")
                .join("p1")
                .join("note.md")
                .is_file()
        );
        assert_eq!(status.snapshot_count, 1);

        // Read-only queries do NOT mark the database dirty.
        let _ = engine.list_tasks(TaskFilter::default()).unwrap();
        assert!(!engine.backup_status().unwrap().is_dirty);
        assert!(
            engine
                .run_backup_if_due(BackupTrigger::Timer)
                .unwrap()
                .is_none()
        );

        // Mutating a task marks the database dirty.
        engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Second Task".to_string(),
                ..Default::default()
            })
            .unwrap();
        assert!(engine.backup_status().unwrap().is_dirty);

        let report = engine.run_backup(BackupTrigger::Manual).unwrap();
        assert!(report.snapshot_saved);
        assert!(!report.status.is_dirty);
        assert!(report.status.snapshot_count >= 2);
    }

    #[test]
    fn live_restore_succeeds_on_windows_even_while_second_connection_is_open() {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("data");
        let backup_dir = temp.path().join("OneDrive").join("KomaBackup");
        let project_dir = temp.path().join("Projects").join("Beta");
        fs::create_dir_all(&project_dir).unwrap();

        let engine = open_test_engine(&data_dir);
        let proj = engine.init_project(&project_dir, "Beta", "BETA").unwrap();
        engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Before Mistake".to_string(),
                ..Default::default()
            })
            .unwrap();

        engine
            .update_backup_settings(UpdateBackupSettingsInput {
                backup_dir: Some(backup_dir.to_string_lossy().to_string()),
                ..Default::default()
            })
            .unwrap();

        // Simulate a concurrent `koma mcp` process holding `koma.db` open in WAL mode.
        let mcp_db = Database::open(&data_dir.join(BACKUP_DB_FILE)).unwrap();
        assert_eq!(mcp_db.list_all_tasks().unwrap().len(), 1);

        // Mutate local DB (add a second unwanted task), then restore from latest backup while `mcp_db` stays open.
        engine
            .create_task(CreateTaskInput {
                project_uid: proj.uid,
                title: "Accidental Task".to_string(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(engine.list_tasks(TaskFilter::default()).unwrap().len(), 2);

        let restore_report = engine
            .restore_backup(RestoreBackupInput {
                source_folder: None,
                snapshot_id: Some("latest".to_string()),
            })
            .unwrap();
        assert!(restore_report.safety_snapshot_id.is_some());
        assert_eq!(engine.list_tasks(TaskFilter::default()).unwrap().len(), 1);
        assert_eq!(mcp_db.list_all_tasks().unwrap().len(), 1);

        // Safety snapshot is listed and can undo the restore!
        let points = engine.inspect_restore_points(None).unwrap();
        assert!(points.has_latest);
        assert!(
            points
                .snapshots
                .iter()
                .any(|s| s.kind == SnapshotKind::LocalSafety)
        );
    }

    #[test]
    fn multi_machine_auto_loads_when_strictly_newer_and_flags_conflict_on_dual_edits() {
        let temp = TempDir::new().unwrap();
        let pc_a_data = temp.path().join("pc-a");
        let pc_b_data = temp.path().join("pc-b");
        let shared_backup = temp.path().join("Dropbox").join("KomaShared");
        let project_dir = temp.path().join("Projects").join("Gamma");
        fs::create_dir_all(&project_dir).unwrap();

        // PC A creates a project + task and backs up to `shared_backup`.
        let engine_a = open_test_engine(&pc_a_data);
        let proj = engine_a
            .init_project(&project_dir, "Gamma", "GAMM")
            .unwrap();
        engine_a
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "From PC A".to_string(),
                ..Default::default()
            })
            .unwrap();
        engine_a
            .update_backup_settings(UpdateBackupSettingsInput {
                backup_dir: Some(shared_backup.to_string_lossy().to_string()),
                ..Default::default()
            })
            .unwrap();
        drop(engine_a);

        // PC B pre-configures `machine.json` pointing at `shared_backup` with an empty local DB.
        fs::create_dir_all(&pc_b_data).unwrap();
        save_machine_config(
            &pc_b_data,
            &MachineConfig {
                machine_id: "pc-b-id".to_string(),
                machine_name: "LAPTOP-B".to_string(),
                backup_dir: Some(shared_backup.to_string_lossy().to_string()),
                load_backup_on_open: true,
                ..MachineConfig::default()
            },
        )
        .unwrap();

        // Opening PC B auto-loads PC A's backup seamlessly!
        let engine_b = open_test_engine(&pc_b_data);
        let status_b = engine_b.backup_status().unwrap();
        assert!(status_b.auto_loaded_on_open);
        assert!(status_b.pending_conflict.is_none());
        assert_eq!(engine_b.list_tasks(TaskFilter::default()).unwrap().len(), 1);

        // PC B makes a change and backs up on close.
        engine_b
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "From Laptop B".to_string(),
                ..Default::default()
            })
            .unwrap();
        engine_b.run_shutdown_backup_if_needed();
        drop(engine_b);

        // PC A opens cleanly (no un-backed-up local changes) -> auto-loads Laptop B's backup!
        let engine_a2 = open_test_engine(&pc_a_data);
        assert!(engine_a2.backup_status().unwrap().auto_loaded_on_open);
        assert_eq!(
            engine_a2.list_tasks(TaskFilter::default()).unwrap().len(),
            2
        );

        // Now simulate a dual-PC conflict: PC A makes an offline local edit WITHOUT backing up,
        // while PC B pushes a new backup to `shared_backup`.
        engine_a2
            .create_task(CreateTaskInput {
                project_uid: proj.uid.clone(),
                title: "Offline on PC A".to_string(),
                ..Default::default()
            })
            .unwrap();
        drop(engine_a2);

        let engine_b2 = open_test_engine(&pc_b_data);
        engine_b2
            .create_task(CreateTaskInput {
                project_uid: proj.uid,
                title: "Online on Laptop B".to_string(),
                ..Default::default()
            })
            .unwrap();
        engine_b2.run_backup(BackupTrigger::Manual).unwrap();
        drop(engine_b2);

        // Re-opening PC A detects the conflict and refuses to overwrite either side automatically!
        let engine_a3 = open_test_engine(&pc_a_data);
        let status_conflict = engine_a3.backup_status().unwrap();
        assert!(!status_conflict.auto_loaded_on_open);
        assert!(status_conflict.pending_conflict.is_some());
        assert_eq!(
            status_conflict
                .pending_conflict
                .as_ref()
                .unwrap()
                .backup_source_machine,
            "LAPTOP-B"
        );
        // Local data on PC A is untouched until resolved.
        assert!(
            engine_a3
                .list_tasks(TaskFilter::default())
                .unwrap()
                .iter()
                .any(|r| r.task.title == "Offline on PC A")
        );
        // Scheduled backups are paused while conflicted.
        assert!(
            engine_a3
                .run_backup_if_due(BackupTrigger::Timer)
                .unwrap()
                .is_none()
        );

        // Resolving with `KeepLocal` archives Laptop B's backup into rolling snapshots and writes PC A's state.
        let resolved = engine_a3
            .resolve_backup_conflict(BackupConflictResolution::KeepLocal)
            .unwrap();
        assert!(resolved.pending_conflict.is_none());
        assert!(!resolved.is_dirty);
        let points = engine_a3.inspect_restore_points(None).unwrap();
        assert!(
            points
                .snapshots
                .iter()
                .any(|s| s.source_machine == "LAPTOP-B")
        );
    }

    /// A PC with one project, one task and one attached file the task links to, backed up once.
    struct FilesFixture {
        _temp: TempDir,
        data_dir: PathBuf,
        backup_dir: PathBuf,
        project_uid: String,
        engine: Engine,
        /// The linked file's path, relative to a data or backup folder.
        linked: PathBuf,
    }

    fn files_fixture() -> FilesFixture {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("data");
        let backup_dir = temp.path().join("Backup");
        let project_dir = temp.path().join("Projects").join("Delta");
        fs::create_dir_all(&project_dir).unwrap();
        let engine = open_test_engine(&data_dir);
        let project_uid = engine
            .init_project(&project_dir, "Delta", "DELT")
            .unwrap()
            .uid;
        let task = engine
            .create_task(CreateTaskInput {
                project_uid: project_uid.clone(),
                title: "With a File".to_string(),
                ..Default::default()
            })
            .unwrap();
        engine
            .add_task_file(
                &task.task.id,
                Some(&project_uid),
                crate::model::AddTaskFileInput {
                    new_file: Some("note.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let linked = Path::new(TASK_FILES_DIR_NAME)
            .join(&project_uid)
            .join(&task.task.id)
            .join("note.md");
        fs::write(data_dir.join(&linked), "kept").unwrap();
        fs::create_dir_all(data_dir.join("project-icons")).unwrap();
        fs::write(data_dir.join("project-icons").join("icon.png"), "icon").unwrap();
        engine
            .update_backup_settings(UpdateBackupSettingsInput {
                backup_dir: Some(backup_dir.to_string_lossy().to_string()),
                ..Default::default()
            })
            .unwrap();
        FilesFixture {
            _temp: temp,
            data_dir,
            backup_dir,
            project_uid,
            engine,
            linked,
        }
    }

    fn include_files(engine: &Engine, include: bool) -> KomaResult<BackupStatus> {
        engine.update_backup_settings(UpdateBackupSettingsInput {
            include_files: Some(include),
            ..Default::default()
        })
    }

    fn add_task(fixture: &FilesFixture, title: &str) {
        fixture
            .engine
            .create_task(CreateTaskInput {
                project_uid: fixture.project_uid.clone(),
                title: title.to_string(),
                ..Default::default()
            })
            .unwrap();
    }

    fn restore(engine: &Engine, snapshot_id: &str) {
        engine
            .restore_backup(RestoreBackupInput {
                source_folder: None,
                snapshot_id: Some(snapshot_id.to_string()),
            })
            .unwrap();
    }

    fn snapshot_extensions(backup_dir: &Path) -> Vec<String> {
        list_snapshots_in_dir(&backup_dir.join(SNAPSHOTS_DIR_NAME))
            .iter()
            .map(|s| s.path.extension().unwrap().to_string_lossy().to_string())
            .collect()
    }

    #[test]
    fn older_copies_are_compressed_and_restore_from_the_zip() {
        let fixture = files_fixture();
        assert_eq!(snapshot_extensions(&fixture.backup_dir), ["zip"]);
        assert!(fixture.backup_dir.join(BACKUP_DB_FILE).is_file());

        // A copy left by an older version is compressed at the next backup, and keeps its details.
        let snapshots_dir = fixture.backup_dir.join(SNAPSHOTS_DIR_NAME);
        save_snapshot_copy(
            &snapshots_dir,
            &fixture.backup_dir.join(BACKUP_DB_FILE),
            &SnapshotSidecarMeta {
                backup_id: "older".to_string(),
                created_at: now_rfc3339(),
                source_machine: "OLD-PC".to_string(),
                mutation_seq: 1,
                last_mutation_at: None,
                reason: None,
            },
        )
        .unwrap();
        add_task(&fixture, "Second Task");
        fixture.engine.run_shutdown_backup_if_needed();
        assert!(
            snapshot_extensions(&fixture.backup_dir).contains(&"db".to_string()),
            "closing Koma doesn't wait for the compression"
        );
        add_task(&fixture, "Third Task");
        let report = fixture.engine.run_backup(BackupTrigger::Manual).unwrap();
        let extensions = snapshot_extensions(&fixture.backup_dir);
        assert!(extensions.iter().all(|ext| ext == "zip"), "{extensions:?}");
        assert_eq!(report.status.snapshot_count as usize, extensions.len());

        let points = fixture.engine.inspect_restore_points(None).unwrap();
        let older = points
            .snapshots
            .iter()
            .find(|s| s.source_machine == "OLD-PC")
            .unwrap();
        assert!(
            older.size_bytes
                < fs::metadata(fixture.backup_dir.join("koma.db"))
                    .unwrap()
                    .len()
        );
        restore(&fixture.engine, &older.id);
        assert_eq!(
            fixture
                .engine
                .list_tasks(TaskFilter::default())
                .unwrap()
                .len(),
            1
        );
        assert!(
            !fs::read_dir(&fixture.data_dir)
                .unwrap()
                .flatten()
                .any(|entry| entry.file_name().to_string_lossy().starts_with("restore-")),
            "the unzipped copy is removed"
        );
    }

    #[test]
    fn a_damaged_zip_changes_nothing() {
        let fixture = files_fixture();
        let snapshot = list_snapshots_in_dir(&fixture.backup_dir.join(SNAPSHOTS_DIR_NAME))
            .pop()
            .unwrap();
        let mut bytes = fs::read(&snapshot.path).unwrap();
        let middle = bytes.len() / 2;
        bytes[middle] ^= 0xff;
        fs::write(&snapshot.path, bytes).unwrap();
        add_task(&fixture, "Second Task");
        assert!(
            fixture
                .engine
                .restore_backup(RestoreBackupInput {
                    source_folder: None,
                    snapshot_id: Some(format!("rolling:{}", snapshot.stem)),
                })
                .is_err()
        );
        assert_eq!(
            fixture
                .engine
                .list_tasks(TaskFilter::default())
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn leaving_files_out_clears_the_backup_but_never_this_pc() {
        let fixture = files_fixture();
        let status = fixture.engine.backup_status().unwrap();
        assert!(status.include_files);
        assert_eq!(status.backed_up_file_count, 1);
        assert_eq!(status.backed_up_file_bytes, 4);

        let status = include_files(&fixture.engine, false).unwrap();
        assert!(!status.include_files);
        assert_eq!(status.backed_up_file_count, 0);
        assert!(!status.is_dirty);
        assert!(!fixture.backup_dir.join(TASK_FILES_DIR_NAME).exists());
        assert!(fixture.data_dir.join(&fixture.linked).is_file());

        // Restoring it right away, or after another backup, keeps this PC's files.
        restore(&fixture.engine, "latest");
        assert!(fixture.data_dir.join(&fixture.linked).is_file());
        add_task(&fixture, "Second Task");
        fixture.engine.run_backup(BackupTrigger::Manual).unwrap();
        assert!(!fixture.backup_dir.join(TASK_FILES_DIR_NAME).exists());
        assert!(
            fixture
                .backup_dir
                .join("project-icons")
                .join("icon.png")
                .is_file()
        );
        let meta = read_backup_meta(&fixture.backup_dir).unwrap();
        assert_eq!(meta.includes_files, Some(false));
        restore(&fixture.engine, "latest");
        assert!(fixture.data_dir.join(&fixture.linked).is_file());
        let latest = fixture
            .engine
            .inspect_restore_points(None)
            .unwrap()
            .latest_meta
            .unwrap();
        assert_eq!(latest.includes_files, Some(false));

        // Turned back on, the files return at the next backup even though no task changed.
        let status = include_files(&fixture.engine, true).unwrap();
        assert!(status.is_dirty);
        let status = fixture
            .engine
            .run_backup(BackupTrigger::Timer)
            .unwrap()
            .status;
        assert!(!status.is_dirty);
        assert!(fixture.backup_dir.join(&fixture.linked).is_file());
    }

    #[test]
    fn loading_on_open_keeps_files_the_backup_was_made_without() {
        let fixture = files_fixture();
        include_files(&fixture.engine, false).unwrap();
        let other_data = fixture.data_dir.with_file_name("other-pc");
        let other_file = other_data.join(&fixture.linked);
        fs::create_dir_all(other_file.parent().unwrap()).unwrap();
        fs::write(&other_file, "on the other PC").unwrap();
        save_machine_config(
            &other_data,
            &MachineConfig {
                backup_dir: Some(fixture.backup_dir.to_string_lossy().to_string()),
                ..MachineConfig::default()
            },
        )
        .unwrap();
        let other = open_test_engine(&other_data);
        assert!(other.backup_status().unwrap().auto_loaded_on_open);
        assert_eq!(fs::read_to_string(&other_file).unwrap(), "on the other PC");
    }

    #[test]
    fn restoring_removes_only_files_no_task_links_to() {
        let fixture = files_fixture();
        let unlinked = fixture.data_dir.join(TASK_FILES_DIR_NAME).join("old.md");
        fs::write(&unlinked, "unlinked").unwrap();

        // A backup that doesn't say whether it holds the files removes nothing.
        let mut meta = read_backup_meta(&fixture.backup_dir).unwrap();
        meta.includes_files = None;
        write_backup_meta(&fixture.backup_dir, &meta).unwrap();
        restore(&fixture.engine, "latest");
        assert!(unlinked.is_file());

        // One that should hold a linked file but lacks it (still syncing) doesn't remove it.
        meta.includes_files = Some(true);
        write_backup_meta(&fixture.backup_dir, &meta).unwrap();
        fs::remove_file(fixture.backup_dir.join(&fixture.linked)).unwrap();
        restore(&fixture.engine, "latest");
        assert!(!unlinked.is_file());
        assert!(fixture.data_dir.join(&fixture.linked).is_file());
    }

    #[test]
    fn leaving_files_out_refuses_to_clear_a_backup_this_pc_has_not_loaded() {
        let fixture = files_fixture();
        let mut meta = read_backup_meta(&fixture.backup_dir).unwrap();
        meta.backup_id = "from-another-pc".to_string();
        write_backup_meta(&fixture.backup_dir, &meta).unwrap();
        assert!(include_files(&fixture.engine, false).is_err());
        assert!(fixture.backup_dir.join(&fixture.linked).is_file());
        assert!(fixture.engine.backup_status().unwrap().include_files);
    }
}

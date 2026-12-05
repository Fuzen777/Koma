//! Atomic `.tasks/` JSON file I/O, canonical SHA-256 hashing, and watched-root project discovery.

use std::collections::HashSet;
use std::fmt::Write as _;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::error::KomaResult;
use crate::model::{DiscoveredProject, ProjectConfig, Task};

pub const TASKS_DIR_NAME: &str = ".tasks";
pub const PROJECT_CONFIG_FILE: &str = "project.json";

const IGNORED_SCAN_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    ".venv",
    "build",
    "__pycache__",
];

/// Returns `<tasks_dir>/<ID>.json`.
pub fn task_file_path(tasks_dir: &Path, task_id: &str) -> PathBuf {
    tasks_dir.join(format!("{task_id}.json"))
}

/// Returns `<tasks_dir>/project.json`.
pub fn project_config_path(tasks_dir: &Path) -> PathBuf {
    tasks_dir.join(PROJECT_CONFIG_FILE)
}

/// Serializes a task using deterministic 2-space pretty JSON with a trailing newline.
pub fn canonical_task_json(task: &Task) -> KomaResult<String> {
    let mut json = serde_json::to_string_pretty(task)?;
    json.push('\n');
    Ok(json)
}

/// Serializes a project config using deterministic 2-space pretty JSON with a trailing newline.
pub fn canonical_project_json(config: &ProjectConfig) -> KomaResult<String> {
    let mut json = serde_json::to_string_pretty(config)?;
    json.push('\n');
    Ok(json)
}

/// Computes lowercase hex SHA-256 of raw UTF-8 bytes.
pub fn hash_bytes(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Computes canonical SHA-256 hash for a `Task` using `canonical_task_json`.
pub fn hash_task(task: &Task) -> KomaResult<String> {
    let json = canonical_task_json(task)?;
    Ok(hash_bytes(json.as_bytes()))
}

/// Writes UTF-8 content atomically using a temporary file inside the destination directory.
pub fn atomic_write_string(path: &Path, content: &str) -> KomaResult<()> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;

    let mut temp = NamedTempFile::new_in(parent)?;
    temp.write_all(content.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|err| err.error)?;
    Ok(())
}

/// Reads and validates `<tasks_dir>/project.json`.
pub fn read_project_config(tasks_dir: &Path) -> KomaResult<ProjectConfig> {
    let path = project_config_path(tasks_dir);
    let raw = fs::read_to_string(&path)?;
    let config: ProjectConfig = serde_json::from_str(&raw)?;
    config.validate()?;
    Ok(config)
}

/// Validates and atomically writes `<tasks_dir>/project.json`.
pub fn write_project_config(tasks_dir: &Path, config: &ProjectConfig) -> KomaResult<()> {
    config.validate()?;
    let json = canonical_project_json(config)?;
    atomic_write_string(&project_config_path(tasks_dir), &json)
}

/// Reads and validates a task `.json` file, returning `(task, canonical_sha256)`.
pub fn read_task_file(path: &Path) -> KomaResult<(Task, String)> {
    let raw = fs::read_to_string(path)?;
    let task: Task = serde_json::from_str(&raw)?;
    task.validate()?;
    let hash = hash_task(&task)?;
    Ok((task, hash))
}

/// Validates and atomically writes `<tasks_dir>/<task.id>.json`, returning `(path, canonical_sha256)`.
pub fn write_task_file(tasks_dir: &Path, task: &Task) -> KomaResult<(PathBuf, String)> {
    task.validate()?;
    let json = canonical_task_json(task)?;
    let hash = hash_bytes(json.as_bytes());
    let path = task_file_path(tasks_dir, &task.id);
    atomic_write_string(&path, &json)?;
    Ok((path, hash))
}

/// Lists sorted task `.json` files inside `tasks_dir`, ignoring `project.json` and dot-prefixed temp files.
pub fn list_task_files(tasks_dir: &Path) -> KomaResult<Vec<PathBuf>> {
    let mut files = Vec::new();
    for entry in fs::read_dir(tasks_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !entry.file_type()?.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') || name.eq_ignore_ascii_case(PROJECT_CONFIG_FILE) {
            continue;
        }
        if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        {
            files.push(path);
        }
    }
    files.sort();
    Ok(files)
}

/// Scans `roots` up to `max_depth` directories deep for `.tasks/project.json`, skipping build/VCS noise folders.
pub fn scan_watched_roots(roots: &[PathBuf], max_depth: usize) -> Vec<DiscoveredProject> {
    let mut seen_tasks_dirs = HashSet::new();
    let mut found = Vec::new();

    for root in roots {
        if root.is_dir() {
            scan_dir_recursive(root, 0, max_depth, &mut seen_tasks_dirs, &mut found);
        }
    }

    found.sort_by(|a, b| a.root_path.cmp(&b.root_path));
    found
}

fn scan_dir_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    seen_tasks_dirs: &mut HashSet<PathBuf>,
    found: &mut Vec<DiscoveredProject>,
) {
    let tasks_dir = dir.join(TASKS_DIR_NAME);
    if tasks_dir.is_dir() && project_config_path(&tasks_dir).is_file() {
        let dedup_key = fs::canonicalize(&tasks_dir).unwrap_or_else(|_| tasks_dir.clone());
        if seen_tasks_dirs.insert(dedup_key)
            && let Ok(config) = read_project_config(&tasks_dir)
        {
            let root_path = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
            found.push(DiscoveredProject {
                root_path,
                tasks_dir,
                config,
            });
        }
    }

    if depth >= max_depth {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name == TASKS_DIR_NAME || should_ignore_scan_dir(name) {
            continue;
        }
        subdirs.push(path);
    }
    subdirs.sort();

    for subdir in subdirs {
        scan_dir_recursive(&subdir, depth + 1, max_depth, seen_tasks_dirs, found);
    }
}

fn should_ignore_scan_dir(name: &str) -> bool {
    name.starts_with('.')
        || IGNORED_SCAN_DIRS
            .iter()
            .any(|ignored| name.eq_ignore_ascii_case(ignored))
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CURRENT_SCHEMA_VERSION, DEFAULT_PRIORITY};

    fn sample_task(id: &str) -> Task {
        Task {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: id.to_string(),
            aliases: vec![],
            title: "Sample task".to_string(),
            description: "Body".to_string(),
            task_type: "feature".to_string(),
            status: "pending".to_string(),
            priority: DEFAULT_PRIORITY,
            labels: vec!["quick-win".to_string()],
            order: 1000.0,
            parent: None,
            blocked_by: vec![],
            related: vec![],
            comments: vec![],
            created_at: "2026-11-27T16:00:00Z".to_string(),
            updated_at: "2026-11-27T16:00:00Z".to_string(),
            closed_at: None,
            ..Default::default()
        }
    }

    #[test]
    fn roundtrips_project_config_and_tasks_atomically() {
        let temp = TempDir::new().unwrap();
        let tasks_dir = temp.path().join(TASKS_DIR_NAME);
        let config = ProjectConfig::default_for("Kotodama", "KOTO").unwrap();
        write_project_config(&tasks_dir, &config).unwrap();

        let loaded_config = read_project_config(&tasks_dir).unwrap();
        assert_eq!(loaded_config, config);

        let mut task = sample_task("KOTO-001");
        let (path, hash1) = write_task_file(&tasks_dir, &task).unwrap();
        let (read_back, read_hash) = read_task_file(&path).unwrap();
        assert_eq!(read_back, task);
        assert_eq!(read_hash, hash1);

        // Overwriting produces new hash and leaves no `.tmp` files behind.
        task.title = "Updated sample task".to_string();
        let (_, hash2) = write_task_file(&tasks_dir, &task).unwrap();
        assert_ne!(hash1, hash2);

        let entries: Vec<_> = fs::read_dir(&tasks_dir)
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries.len(), 2);
        assert!(entries.iter().all(|name| !name.starts_with(".tmp")));
    }

    #[test]
    fn canonical_hash_is_stable_across_input_whitespace() {
        let temp = TempDir::new().unwrap();
        let compact_path = temp.path().join("KOTO-001.json");
        let task = sample_task("KOTO-001");
        let compact_json = serde_json::to_string(&task).unwrap();
        fs::write(&compact_path, compact_json).unwrap();

        let (_, read_hash) = read_task_file(&compact_path).unwrap();
        assert_eq!(read_hash, hash_task(&task).unwrap());
    }

    #[test]
    fn list_task_files_ignores_project_json_and_dotfiles() {
        let temp = TempDir::new().unwrap();
        let tasks_dir = temp.path().join(TASKS_DIR_NAME);
        write_project_config(
            &tasks_dir,
            &ProjectConfig::default_for("Koma", "KOMA").unwrap(),
        )
        .unwrap();
        write_task_file(&tasks_dir, &sample_task("KOMA-002")).unwrap();
        write_task_file(&tasks_dir, &sample_task("KOMA-001")).unwrap();
        fs::write(tasks_dir.join(".tmp123.json"), "{}").unwrap();
        fs::write(tasks_dir.join("notes.txt"), "ignored").unwrap();

        let listed = list_task_files(&tasks_dir).unwrap();
        let names: Vec<_> = listed
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["KOMA-001.json", "KOMA-002.json"]);
    }

    #[test]
    fn scan_watched_roots_discovers_projects_and_skips_ignored_dirs() {
        let temp = TempDir::new().unwrap();
        let root = temp.path();

        let proj_a = root.join("Apps").join("Alpha");
        write_project_config(
            &proj_a.join(TASKS_DIR_NAME),
            &ProjectConfig::default_for("Alpha", "ALP").unwrap(),
        )
        .unwrap();

        let proj_b = root.join("Apps").join("Beta");
        write_project_config(
            &proj_b.join(TASKS_DIR_NAME),
            &ProjectConfig::default_for("Beta", "BET").unwrap(),
        )
        .unwrap();

        // Ignored directories should never be discovered.
        for ignored in ["node_modules", ".git", "target", "dist"] {
            let hidden = root.join("Apps").join(ignored).join("Ignored");
            write_project_config(
                &hidden.join(TASKS_DIR_NAME),
                &ProjectConfig::default_for("Ignored", "IGN").unwrap(),
            )
            .unwrap();
        }

        // Deeper than max_depth (2) should be skipped.
        let deep = root.join("Apps").join("Nested").join("TooDeep");
        write_project_config(
            &deep.join(TASKS_DIR_NAME),
            &ProjectConfig::default_for("TooDeep", "DEEP").unwrap(),
        )
        .unwrap();

        let discovered = scan_watched_roots(&[root.to_path_buf()], 2);
        let names: Vec<_> = discovered.iter().map(|p| p.config.name.as_str()).collect();
        assert_eq!(names, vec!["Alpha", "Beta"]);
    }
}

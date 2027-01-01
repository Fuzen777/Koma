//! Files linked to a task: references relative to the project folder, plus new files created in
//! `.tasks/files/<ID>/`. A missing file is relinked silently when exactly one file with the same
//! name exists elsewhere in the project.

use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::{StoredProject, StoredTask};
use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::files::TASKS_DIR_NAME;
use crate::model::{AddTaskFileInput, ResolvedTaskFile, Task, TaskFile, TaskRecord};

/// Virtual prefix marking Koma-managed assets stored inside `data_dir` rather than the project repo.
pub const DATA_MANAGED_DIR_NAME: &str = ".koma-data";
/// Subfolder holding files created or pasted onto a task.
pub const TASK_FILES_DIR_NAME: &str = "files";

/// Maximum byte length returned for text, Markdown, and HTML previews.
const MAX_TEXT_PREVIEW_BYTES: usize = 1024 * 1024;
/// Maximum file size allowed for base64 image and PDF previews.
const MAX_BINARY_PREVIEW_BYTES: u64 = 10 * 1024 * 1024;
/// Number of leading bytes sniffed for NUL bytes when detecting binary content.
const BINARY_SNIFF_BYTES: usize = 8 * 1024;

/// Rendering category for an in-app task file preview.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TaskFilePreviewKind {
    Image,
    Markdown,
    Text,
    Pdf,
    Html,
    Unsupported,
    Oversized,
}

/// Read-only preview payload for a file linked to a task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskFilePreview {
    pub path: String,
    pub file_name: String,
    pub kind: TaskFilePreviewKind,
    pub mime_type: String,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_base64: Option<String>,
}

/// Folders never searched when relinking a moved file.
const RELINK_SKIPPED_DIRS: [&str; 6] = [
    ".git",
    "node_modules",
    "target",
    "dist",
    ".tasks",
    ".koma-data",
];
/// Upper bound on entries visited while relinking, so huge trees stay fast.
const RELINK_MAX_ENTRIES: usize = 50_000;

/// Virtual folder prefix (forward slashes) holding a task's own Koma-managed files.
pub fn task_files_folder(task_id: &str) -> String {
    format!("{DATA_MANAGED_DIR_NAME}/{TASK_FILES_DIR_NAME}/{task_id}")
}

/// Legacy virtual folder prefix from pre-SQLite `.tasks/files/<ID>` tasks.
pub fn legacy_task_files_folder(task_id: &str) -> String {
    format!("{TASKS_DIR_NAME}/{TASK_FILES_DIR_NAME}/{task_id}")
}

/// Physical directory holding a task's owned files (`<data_dir>/files/<project_uid>/<task_id>`,
/// falling back to `<project_root>/.koma-data/files/<task_id>` only for in-memory test engines).
pub fn owned_task_files_dir(
    data_dir: Option<&Path>,
    project_uid: &str,
    project_root: &Path,
    task_id: &str,
) -> PathBuf {
    match data_dir {
        Some(dir) => dir
            .join(TASK_FILES_DIR_NAME)
            .join(project_uid)
            .join(task_id),
        None => project_root
            .join(DATA_MANAGED_DIR_NAME)
            .join(TASK_FILES_DIR_NAME)
            .join(task_id),
    }
}

/// Legacy physical directory `<project_root>/.tasks/files/<task_id>`.
pub fn legacy_task_files_dir(project_root: &Path, task_id: &str) -> PathBuf {
    project_root
        .join(TASKS_DIR_NAME)
        .join(TASK_FILES_DIR_NAME)
        .join(task_id)
}

/// Extracts the trailing filename portion when `path` belongs to the task's owned folder
/// (matching both `.koma-data/files/<ID>/...` and legacy `.tasks/files/<ID>/...`).
pub fn strip_owned_task_file_suffix<'a>(path: &'a str, task_id: &str) -> Option<&'a str> {
    let norm = path.trim();
    for prefix in [
        format!("{}/", task_files_folder(task_id)),
        format!("{}/", legacy_task_files_folder(task_id)),
    ] {
        if norm.len() > prefix.len()
            && norm
                .as_bytes()
                .get(..prefix.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(prefix.as_bytes()))
        {
            return Some(&norm[prefix.len()..]);
        }
    }
    None
}

/// Whether `path` lives in the task's own Koma-managed folder.
pub fn is_in_task_folder(path: &str, task_id: &str) -> bool {
    strip_owned_task_file_suffix(path, task_id).is_some()
}

/// Copies the files linked to a task into the folder of its copy `new_id`, which then owns them,
/// even those that were elsewhere in the source project. Files missing from disk, and those of a
/// comment, are left out.
pub(crate) fn copy_task_files(
    data_dir: Option<&Path>,
    files: &[TaskFile],
    source: &StoredProject,
    target: &StoredProject,
    old_id: &str,
    new_id: &str,
) -> KomaResult<Vec<TaskFile>> {
    let source_root = Path::new(&source.path);
    let target_dir = owned_task_files_dir(data_dir, &target.uid, Path::new(&target.path), new_id);
    let mut copied = Vec::new();
    for file in files.iter().filter(|file| file.comment_id.is_none()) {
        let (on_disk, _) =
            resolve_file_on_disk(data_dir, &source.uid, source_root, old_id, &file.path);
        if !on_disk.is_file() {
            continue;
        }
        let Some(name) = on_disk.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        fs::create_dir_all(&target_dir)?;
        let name = unused_file_name(&target_dir, name);
        fs::copy(&on_disk, target_dir.join(&name))?;
        copied.push(TaskFile {
            path: format!("{}/{name}", task_files_folder(new_id)),
            title: file.title.clone(),
            comment_id: None,
        });
    }
    Ok(copied)
}

fn resolve_file_on_disk(
    data_dir: Option<&Path>,
    project_uid: &str,
    project_root: &Path,
    task_id: &str,
    stored_path: &str,
) -> (PathBuf, bool) {
    let normalized = stored_path.replace('\\', "/");
    if let Some(rest) = strip_owned_task_file_suffix(&normalized, task_id) {
        let primary = owned_task_files_dir(data_dir, project_uid, project_root, task_id).join(rest);
        if primary.is_file() {
            return (primary, true);
        }
        let legacy = legacy_task_files_dir(project_root, task_id).join(rest);
        if legacy.is_file() {
            return (legacy, true);
        }
        return (primary, true);
    }
    (project_root.join(&normalized), false)
}

fn same_path(a: &str, b: &str) -> bool {
    a.replace('\\', "/")
        .eq_ignore_ascii_case(&b.replace('\\', "/"))
}

/// Turns user input into a clean project-relative path with forward slashes, refusing anything
/// that leaves the project folder.
pub fn normalize_project_path(project_root: &Path, raw: &str) -> KomaResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(KomaError::Validation(
            "File path cannot be empty".to_string(),
        ));
    }
    let candidate = PathBuf::from(trimmed);
    let relative = if candidate.is_absolute() {
        let root = project_root.to_string_lossy().replace('\\', "/");
        let full = candidate.to_string_lossy().replace('\\', "/");
        let root = root.trim_end_matches('/');
        if full.len() <= root.len()
            || !full[..root.len()].eq_ignore_ascii_case(root)
            || !full[root.len()..].starts_with('/')
        {
            return Err(KomaError::Validation(format!(
                "'{trimmed}' is outside the project folder"
            )));
        }
        PathBuf::from(&full[root.len() + 1..])
    } else {
        candidate
    };

    let mut parts: Vec<String> = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().to_string()),
            Component::CurDir => {}
            _ => {
                return Err(KomaError::Validation(format!(
                    "'{trimmed}' must stay inside the project folder"
                )));
            }
        }
    }
    if parts.is_empty() {
        return Err(KomaError::Validation(
            "File path cannot be empty".to_string(),
        ));
    }
    Ok(parts.join("/"))
}

/// Validates a new file's name and adds `.md` when it has no extension.
pub fn new_file_name(raw: &str) -> KomaResult<String> {
    let name = raw.trim();
    if name.is_empty()
        || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || name == "."
        || name == ".."
    {
        return Err(KomaError::Validation(format!(
            "'{name}' is not a valid file name"
        )));
    }
    Ok(if Path::new(name).extension().is_some() {
        name.to_string()
    } else {
        format!("{name}.md")
    })
}

/// `name`, or `name (2)`, `name (3)`… when a file with that name is already in `dir`.
fn unused_file_name(dir: &Path, name: &str) -> String {
    if !dir.join(name).exists() {
        return name.to_string();
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    (2..)
        .map(|n| format!("{stem} ({n}){extension}"))
        .find(|candidate| !dir.join(candidate).exists())
        .unwrap_or_else(|| name.to_string())
}

/// Finds every file named `file_name` in the project, skipping build and dependency folders.
fn find_files_named(project_root: &Path, file_name: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack = vec![project_root.to_path_buf()];
    let mut visited = 0usize;
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > RELINK_MAX_ENTRIES {
                return found;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => {
                    if !RELINK_SKIPPED_DIRS
                        .iter()
                        .any(|skip| name.eq_ignore_ascii_case(skip))
                    {
                        stack.push(path);
                    }
                }
                Ok(kind) if kind.is_file() && name.eq_ignore_ascii_case(file_name) => {
                    found.push(path);
                }
                _ => {}
            }
        }
    }
    found
}

fn relative_to_root(project_root: &Path, absolute: &Path) -> Option<String> {
    absolute
        .strip_prefix(project_root)
        .ok()
        .map(|rel| rel.to_string_lossy().replace('\\', "/"))
}

enum PreparedFileSource {
    Existing {
        relative: String,
    },
    New {
        name: String,
        bytes: Option<Vec<u8>>,
    },
}

struct PreparedFileInput {
    source: PreparedFileSource,
    title: Option<String>,
    comment_id: Option<String>,
}

/// Validates and applies a batch of file inputs to `task`, ensuring every comment ID, path,
/// file name, and base64 payload is valid before creating any files on disk.
pub(crate) fn apply_task_file_inputs(
    data_dir: Option<&Path>,
    project: &StoredProject,
    task: &mut Task,
    inputs: Vec<AddTaskFileInput>,
    forced_comment_id: Option<&str>,
) -> KomaResult<()> {
    let root = PathBuf::from(&project.path);
    let mut prepared = Vec::with_capacity(inputs.len());

    // Pass 1: validate every entry completely before touching disk.
    for input in inputs {
        let comment_id = match forced_comment_id {
            Some(forced) => Some(forced.trim().to_string()).filter(|s| !s.is_empty()),
            None => input
                .comment_id
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
        };
        if let Some(cid) = comment_id.as_deref()
            && !task.comments.iter().any(|c| c.id == cid)
        {
            return Err(KomaError::NotFound(format!(
                "Comment '{cid}' not found on {}",
                task.id
            )));
        }

        let source = match (input.path.as_deref(), input.new_file.as_deref()) {
            (Some(existing), None) => {
                let relative = normalize_project_path(&root, existing)?;
                if !root.join(&relative).is_file() {
                    return Err(KomaError::NotFound(format!(
                        "File '{relative}' not found in project '{}'",
                        project.name
                    )));
                }
                PreparedFileSource::Existing { relative }
            }
            (None, Some(name)) => {
                let name = new_file_name(name)?;
                let bytes = match input.content_base64.as_deref() {
                    Some(encoded) => Some(BASE64.decode(encoded.trim()).map_err(|error| {
                        KomaError::Validation(format!(
                            "File contents are not valid base64: {error}"
                        ))
                    })?),
                    None => None,
                };
                PreparedFileSource::New { name, bytes }
            }
            _ => {
                return Err(KomaError::Validation(
                    "Pass exactly one of path or new_file".to_string(),
                ));
            }
        };

        let title = input
            .title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty());
        prepared.push(PreparedFileInput {
            source,
            title,
            comment_id,
        });
    }

    // Pass 2: write new files and update task.files, deduplicating by (path, comment_id).
    for item in prepared {
        let path = match item.source {
            PreparedFileSource::Existing { relative } => relative,
            PreparedFileSource::New { name, bytes } => {
                let dir = owned_task_files_dir(data_dir, &project.uid, &root, &task.id);
                fs::create_dir_all(&dir)?;
                let final_name = match bytes {
                    Some(data) => {
                        let chosen = unused_file_name(&dir, &name);
                        fs::write(dir.join(&chosen), data)?;
                        chosen
                    }
                    None => {
                        let file = dir.join(&name);
                        if !file.exists() {
                            fs::write(&file, "")?;
                        }
                        name
                    }
                };
                format!("{}/{final_name}", task_files_folder(&task.id))
            }
        };

        match task
            .files
            .iter_mut()
            .find(|f| same_path(&f.path, &path) && f.comment_id == item.comment_id)
        {
            Some(existing) => {
                if item.title.is_some() {
                    existing.title = item.title;
                }
            }
            None => task.files.push(TaskFile {
                path,
                title: item.title,
                comment_id: item.comment_id,
            }),
        }
    }

    Ok(())
}

impl Engine {
    fn load_task_for_files(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<(StoredTask, StoredProject)> {
        let row = self
            .db()
            .find_task_by_id_or_alias(id_or_alias, project_uid)?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
        let project = self.require_project(&row.project_uid)?;
        Ok((row, project))
    }

    fn save_task_files(
        &self,
        row: &StoredTask,
        project: &StoredProject,
        files: Vec<TaskFile>,
    ) -> KomaResult<TaskRecord> {
        let mut task = row.task.clone();
        task.files = files;
        task.updated_at = crate::engine::now_rfc3339();
        task.validate()?;
        self.persist_task_mutation(project, row, &task, row.status_group)?;
        self.get_task(&task.id, Some(&project.uid))
    }

    /// Links an existing project file, or creates a new one in the task's folder, and records it.
    pub fn add_task_file(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        input: AddTaskFileInput,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let (row, project) = self.load_task_for_files(id_or_alias, project_uid)?;
        let mut task = row.task.clone();
        apply_task_file_inputs(self.data_dir(), &project, &mut task, vec![input], None)?;
        self.save_task_files(&row, &project, task.files)
    }

    /// Unlinks a file link matching `(path, comment_id)` from a task. The file stays on disk.
    pub fn remove_task_file(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        path: &str,
        comment_id: Option<&str>,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let (row, project) = self.load_task_for_files(id_or_alias, project_uid)?;
        let target_comment = comment_id.map(str::trim).filter(|s| !s.is_empty());
        let mut files = row.task.files.clone();
        let before = files.len();
        files.retain(|f| {
            !(same_path(&f.path, path.trim()) && f.comment_id.as_deref() == target_comment)
        });
        if files.len() == before {
            return Err(KomaError::NotFound(format!(
                "File '{}' is not linked to {}",
                path.trim(),
                row.task.id
            )));
        }
        self.save_task_files(&row, &project, files)
    }

    /// Points every link matching `old_path` at a new location, keeping titles and comment links.
    pub fn relink_task_file(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        old_path: &str,
        new_path: &str,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let (row, project) = self.load_task_for_files(id_or_alias, project_uid)?;
        let root = PathBuf::from(&project.path);
        let relative = normalize_project_path(&root, new_path)?;
        if !root.join(&relative).is_file() {
            return Err(KomaError::NotFound(format!(
                "File '{relative}' not found in project '{}'",
                project.name
            )));
        }
        let mut files = row.task.files.clone();
        let mut matched = false;
        for entry in &mut files {
            if same_path(&entry.path, old_path.trim()) {
                entry.path = relative.clone();
                matched = true;
            }
        }
        if !matched {
            return Err(KomaError::NotFound(format!(
                "File '{}' is not linked to {}",
                old_path.trim(),
                row.task.id
            )));
        }
        self.save_task_files(&row, &project, files)
    }

    /// Returns a task's files with absolute paths. A missing file is relinked (and saved) when
    /// exactly one file with the same name exists in the project; otherwise it is reported missing.
    pub fn resolve_task_files(&self, record: &TaskRecord) -> KomaResult<Vec<ResolvedTaskFile>> {
        if record.task.files.is_empty() {
            return Ok(Vec::new());
        }
        let project = self.require_project(&record.project_uid)?;
        let root = PathBuf::from(&project.path);
        let mut relinks: Vec<(String, String)> = Vec::new();
        let mut resolved = Vec::with_capacity(record.task.files.len());

        for file in &record.task.files {
            let mut path = file.path.clone();
            let (mut absolute, is_owned) =
                resolve_file_on_disk(self.data_dir(), &project.uid, &root, &record.task.id, &path);
            if !is_owned
                && !absolute.is_file()
                && let Some(name) = Path::new(&path).file_name()
            {
                let matches = find_files_named(&root, &name.to_string_lossy());
                if let [only] = matches.as_slice()
                    && let Some(relative) = relative_to_root(&root, only)
                {
                    if !relinks.iter().any(|(old, _)| same_path(old, &path)) {
                        relinks.push((path.clone(), relative.clone()));
                    }
                    path = relative;
                    absolute = only.clone();
                }
            }
            resolved.push(ResolvedTaskFile {
                exists: absolute.is_file(),
                absolute_path: absolute.to_string_lossy().to_string(),
                path,
                title: file.title.clone(),
                comment_id: file.comment_id.clone(),
            });
        }

        if !relinks.is_empty() {
            let _guard = self.lock_io()?;
            if let Some(row) = self
                .db()
                .find_task_by_id_or_alias(&record.task.id, Some(&record.project_uid))?
            {
                let mut files = row.task.files.clone();
                for (old, new) in &relinks {
                    for entry in &mut files {
                        if same_path(&entry.path, old) {
                            entry.path = new.clone();
                        }
                    }
                }
                self.save_task_files(&row, &project, files)?;
            }
        }
        Ok(resolved)
    }

    /// Absolute path of one of a task's linked files, for opening or revealing it.
    pub fn task_file_absolute_path(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        path: &str,
    ) -> KomaResult<PathBuf> {
        let record = self.get_task(id_or_alias, project_uid)?;
        if !record.task.files.iter().any(|f| same_path(&f.path, path)) {
            return Err(KomaError::NotFound(format!(
                "File '{path}' is not linked to {}",
                record.task.id
            )));
        }
        let project = self.require_project(&record.project_uid)?;
        let (abs, _) = resolve_file_on_disk(
            self.data_dir(),
            &project.uid,
            Path::new(&project.path),
            &record.task.id,
            path,
        );
        Ok(abs)
    }

    /// Reads a bounded, read-only preview for a file linked to a task. Only files linked to that
    /// task can be read.
    pub fn read_task_file_preview(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        path: &str,
    ) -> KomaResult<TaskFilePreview> {
        let absolute = self.task_file_absolute_path(id_or_alias, project_uid, path)?;
        let metadata = fs::metadata(&absolute)
            .map_err(|_| KomaError::NotFound(format!("File '{path}' does not exist on disk")))?;
        if !metadata.is_file() {
            return Err(KomaError::NotFound(format!(
                "File '{path}' does not exist on disk"
            )));
        }

        let size_bytes = metadata.len();
        let file_name = absolute
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(path)
            .to_string();
        let normalized_path = path.replace('\\', "/");

        read_preview_from_file(&absolute, normalized_path, file_name, size_bytes)
    }

    /// Whether the task has its own files folder (created files), so deleting it can ask first.
    pub fn task_has_files_folder(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<bool> {
        let record = self.get_task(id_or_alias, project_uid)?;
        let project = self.require_project(&record.project_uid)?;
        let owned = owned_task_files_dir(
            self.data_dir(),
            &project.uid,
            Path::new(&project.path),
            &record.task.id,
        );
        Ok(owned.is_dir()
            || legacy_task_files_dir(Path::new(&project.path), &record.task.id).is_dir())
    }

    /// Deletes a task and, when asked, its `.tasks/files/<ID>/` folder.
    pub fn delete_task_with_files(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        delete_files: bool,
    ) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let (row, project) = self.load_task_for_files(id_or_alias, project_uid)?;
        self.delete_task_locked(&project, &row, delete_files)?;
        Ok(())
    }
}

/// Moves a task's own folder to its new project and ID, rewriting its file paths. Returns
/// warnings for files linked elsewhere in the old project, which no longer resolve.
pub(crate) fn move_task_files(
    data_dir: Option<&Path>,
    files: &mut [TaskFile],
    source_project: &StoredProject,
    target_project: &StoredProject,
    old_id: &str,
    new_id: &str,
) -> KomaResult<Vec<String>> {
    let source_root = Path::new(&source_project.path);
    let target_root = Path::new(&target_project.path);
    let mut warnings = Vec::new();
    let old_dir = owned_task_files_dir(data_dir, &source_project.uid, source_root, old_id);
    let legacy_old_dir = legacy_task_files_dir(source_root, old_id);
    let actual_old_dir = if old_dir.is_dir() {
        Some(old_dir)
    } else if legacy_old_dir.is_dir() {
        Some(legacy_old_dir)
    } else {
        None
    };

    if let Some(src_dir) = actual_old_dir {
        let new_dir = owned_task_files_dir(data_dir, &target_project.uid, target_root, new_id);
        if let Some(parent) = new_dir.parent() {
            fs::create_dir_all(parent)?;
        }
        if fs::rename(&src_dir, &new_dir).is_err() {
            copy_dir(&src_dir, &new_dir)?;
            fs::remove_dir_all(&src_dir)?;
        }
    }
    let new_prefix = format!("{}/", task_files_folder(new_id));
    for file in files.iter_mut() {
        if let Some(rest) = strip_owned_task_file_suffix(&file.path, old_id) {
            file.path = format!("{new_prefix}{rest}");
        } else {
            warnings.push(format!(
                "Linked file '{}' stays in the old project and no longer resolves.",
                file.path
            ));
        }
    }
    Ok(warnings)
}

fn copy_dir(from: &Path, to: &Path) -> KomaResult<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

enum ClassifiedExtension {
    Image(&'static str),
    Pdf,
    Html,
    Markdown,
    KnownText,
    KnownBinary,
    Unknown,
}

fn classify_file_name(file_name: &str) -> ClassifiedExtension {
    let lower = file_name.to_ascii_lowercase();
    let ext = Path::new(&lower)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    match ext {
        "png" => ClassifiedExtension::Image("image/png"),
        "jpg" | "jpeg" => ClassifiedExtension::Image("image/jpeg"),
        "webp" => ClassifiedExtension::Image("image/webp"),
        "gif" => ClassifiedExtension::Image("image/gif"),
        "bmp" => ClassifiedExtension::Image("image/bmp"),
        "ico" => ClassifiedExtension::Image("image/x-icon"),
        "svg" => ClassifiedExtension::Image("image/svg+xml"),
        "pdf" => ClassifiedExtension::Pdf,
        "html" | "htm" => ClassifiedExtension::Html,
        "md" | "markdown" => ClassifiedExtension::Markdown,
        "txt" | "log" | "json" | "jsonc" | "toml" | "yaml" | "yml" | "xml" | "csv" | "tsv"
        | "ini" | "cfg" | "conf" | "env" | "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs"
        | "css" | "scss" | "sass" | "less" | "py" | "sh" | "bash" | "zsh" | "ps1" | "psm1"
        | "cmd" | "bat" | "sql" | "diff" | "patch" | "c" | "h" | "cpp" | "hpp" | "cc" | "cs"
        | "java" | "kt" | "kts" | "go" | "rb" | "php" | "swift" | "lua" | "r" | "vue"
        | "svelte" | "graphql" | "gql" | "dockerfile" | "gitignore" | "editorconfig" | "lock" => {
            ClassifiedExtension::KnownText
        }
        "exe" | "dll" | "so" | "dylib" | "bin" | "zip" | "7z" | "rar" | "tar" | "gz" | "bz2"
        | "xz" | "zst" | "msi" | "msix" | "dmg" | "iso" | "mp3" | "wav" | "flac" | "ogg"
        | "m4a" | "mp4" | "mkv" | "webm" | "avi" | "mov" | "wmv" | "ttf" | "otf" | "woff"
        | "woff2" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "db" | "sqlite" | "sqlite3" | "class" | "jar" | "pyc" | "wasm" | "psd" | "ai"
        | "blend" | "fbx" | "obj" | "pdb" => ClassifiedExtension::KnownBinary,
        _ => match lower.as_str() {
            "dockerfile" | "makefile" | "license" | "readme" | "changelog" | "notice"
            | "gitignore" | "gitattributes" | "editorconfig" | ".env" | ".gitignore"
            | ".gitattributes" | ".editorconfig" => ClassifiedExtension::KnownText,
            _ => ClassifiedExtension::Unknown,
        },
    }
}

fn contains_nul_byte(bytes: &[u8]) -> bool {
    let limit = bytes.len().min(BINARY_SNIFF_BYTES);
    bytes[..limit].contains(&0)
}

fn strip_utf8_bom(text: String) -> String {
    text.strip_prefix('\u{FEFF}')
        .map(str::to_string)
        .unwrap_or(text)
}

/// Trims up to 3 trailing bytes if a truncation cut landed inside a multi-byte UTF-8 sequence.
fn trim_incomplete_utf8_tail(bytes: &[u8]) -> &[u8] {
    match std::str::from_utf8(bytes) {
        Ok(_) => bytes,
        Err(err) => {
            if err.error_len().is_none() && err.valid_up_to() + 4 > bytes.len() {
                &bytes[..err.valid_up_to()]
            } else {
                bytes
            }
        }
    }
}

fn read_bounded_prefix(path: &Path, max_bytes: usize) -> KomaResult<Vec<u8>> {
    let mut file = File::open(path)?;
    let mut buf = Vec::new();
    file.by_ref().take(max_bytes as u64).read_to_end(&mut buf)?;
    Ok(buf)
}

fn make_fallback_preview(
    path: String,
    file_name: String,
    kind: TaskFilePreviewKind,
    mime_type: &str,
    size_bytes: u64,
) -> TaskFilePreview {
    TaskFilePreview {
        path,
        file_name,
        kind,
        mime_type: mime_type.to_string(),
        size_bytes,
        truncated: false,
        text: None,
        data_base64: None,
    }
}

fn read_text_preview(
    absolute: &Path,
    path: String,
    file_name: String,
    size_bytes: u64,
    kind: TaskFilePreviewKind,
    mime_type: &str,
    allow_lossy: bool,
) -> KomaResult<TaskFilePreview> {
    let raw = read_bounded_prefix(absolute, MAX_TEXT_PREVIEW_BYTES + 4)?;
    if contains_nul_byte(&raw) {
        return Ok(make_fallback_preview(
            path,
            file_name,
            TaskFilePreviewKind::Unsupported,
            "application/octet-stream",
            size_bytes,
        ));
    }

    let truncated = size_bytes > MAX_TEXT_PREVIEW_BYTES as u64;
    let slice = if truncated && raw.len() > MAX_TEXT_PREVIEW_BYTES {
        trim_incomplete_utf8_tail(&raw[..MAX_TEXT_PREVIEW_BYTES])
    } else if truncated {
        trim_incomplete_utf8_tail(&raw)
    } else {
        &raw[..]
    };

    let decoded = match std::str::from_utf8(slice) {
        Ok(valid) => valid.to_string(),
        Err(_) if allow_lossy => String::from_utf8_lossy(slice).into_owned(),
        Err(_) => {
            return Ok(make_fallback_preview(
                path,
                file_name,
                TaskFilePreviewKind::Unsupported,
                "application/octet-stream",
                size_bytes,
            ));
        }
    };

    Ok(TaskFilePreview {
        path,
        file_name,
        kind,
        mime_type: mime_type.to_string(),
        size_bytes,
        truncated,
        text: Some(strip_utf8_bom(decoded)),
        data_base64: None,
    })
}

fn read_preview_from_file(
    absolute: &Path,
    path: String,
    file_name: String,
    size_bytes: u64,
) -> KomaResult<TaskFilePreview> {
    match classify_file_name(&file_name) {
        ClassifiedExtension::Image(mime) => {
            if size_bytes > MAX_BINARY_PREVIEW_BYTES {
                return Ok(make_fallback_preview(
                    path,
                    file_name,
                    TaskFilePreviewKind::Oversized,
                    mime,
                    size_bytes,
                ));
            }
            let bytes = fs::read(absolute)?;
            Ok(TaskFilePreview {
                path,
                file_name,
                kind: TaskFilePreviewKind::Image,
                mime_type: mime.to_string(),
                size_bytes,
                truncated: false,
                text: None,
                data_base64: Some(BASE64.encode(&bytes)),
            })
        }
        ClassifiedExtension::Pdf => {
            if size_bytes > MAX_BINARY_PREVIEW_BYTES {
                return Ok(make_fallback_preview(
                    path,
                    file_name,
                    TaskFilePreviewKind::Oversized,
                    "application/pdf",
                    size_bytes,
                ));
            }
            let bytes = fs::read(absolute)?;
            Ok(TaskFilePreview {
                path,
                file_name,
                kind: TaskFilePreviewKind::Pdf,
                mime_type: "application/pdf".to_string(),
                size_bytes,
                truncated: false,
                text: None,
                data_base64: Some(BASE64.encode(&bytes)),
            })
        }
        ClassifiedExtension::Html => {
            // Never truncate HTML mockups so broken partial markup is never executed.
            if size_bytes > MAX_TEXT_PREVIEW_BYTES as u64 {
                return Ok(make_fallback_preview(
                    path,
                    file_name,
                    TaskFilePreviewKind::Oversized,
                    "text/html",
                    size_bytes,
                ));
            }
            let bytes = fs::read(absolute)?;
            if contains_nul_byte(&bytes) {
                return Ok(make_fallback_preview(
                    path,
                    file_name,
                    TaskFilePreviewKind::Unsupported,
                    "application/octet-stream",
                    size_bytes,
                ));
            }
            let Ok(text) = String::from_utf8(bytes) else {
                return Ok(make_fallback_preview(
                    path,
                    file_name,
                    TaskFilePreviewKind::Unsupported,
                    "application/octet-stream",
                    size_bytes,
                ));
            };
            Ok(TaskFilePreview {
                path,
                file_name,
                kind: TaskFilePreviewKind::Html,
                mime_type: "text/html".to_string(),
                size_bytes,
                truncated: false,
                text: Some(strip_utf8_bom(text)),
                data_base64: None,
            })
        }
        ClassifiedExtension::Markdown => read_text_preview(
            absolute,
            path,
            file_name,
            size_bytes,
            TaskFilePreviewKind::Markdown,
            "text/markdown",
            true,
        ),
        ClassifiedExtension::KnownText => read_text_preview(
            absolute,
            path,
            file_name,
            size_bytes,
            TaskFilePreviewKind::Text,
            "text/plain",
            true,
        ),
        ClassifiedExtension::KnownBinary => Ok(make_fallback_preview(
            path,
            file_name,
            TaskFilePreviewKind::Unsupported,
            "application/octet-stream",
            size_bytes,
        )),
        ClassifiedExtension::Unknown => read_text_preview(
            absolute,
            path,
            file_name,
            size_bytes,
            TaskFilePreviewKind::Text,
            "text/plain",
            false,
        ),
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CreateTaskInput, MoveTaskInput};

    #[test]
    fn paths_stay_inside_the_project_and_new_files_default_to_markdown() {
        let root = Path::new("C:/Projects/Koma");
        assert_eq!(
            normalize_project_path(root, "docs\\plan.md").unwrap(),
            "docs/plan.md"
        );
        assert_eq!(
            normalize_project_path(root, "C:/projects/koma/docs/plan.md").unwrap(),
            "docs/plan.md"
        );
        assert!(normalize_project_path(root, "../other/plan.md").is_err());
        assert!(normalize_project_path(root, "C:/Elsewhere/plan.md").is_err());
        assert_eq!(new_file_name("pattern").unwrap(), "pattern.md");
        assert_eq!(new_file_name("notes.txt").unwrap(), "notes.txt");
        assert!(new_file_name("a/b").is_err());
    }

    #[test]
    fn files_are_linked_created_relinked_moved_and_deleted() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koto_root = temp.path().join("Kotodama");
        let tsun_root = temp.path().join("Tsundoku");
        let koto = engine.init_project(&koto_root, "Kotodama", "KOTO").unwrap();
        let tsun = engine.init_project(&tsun_root, "Tsundoku", "TSUN").unwrap();
        fs::create_dir_all(koto_root.join("docs")).unwrap();
        fs::write(koto_root.join("docs/spec.md"), "spec").unwrap();

        let task = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Steam pattern".to_string(),
                ..Default::default()
            })
            .unwrap();

        let linked = engine
            .add_task_file(
                &task.task.id,
                None,
                AddTaskFileInput {
                    path: Some("docs/spec.md".to_string()),
                    title: Some("Spec".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(linked.task.files[0].path, "docs/spec.md");
        assert!(
            engine
                .add_task_file(
                    &task.task.id,
                    None,
                    AddTaskFileInput {
                        path: Some("docs/missing.md".to_string()),
                        ..Default::default()
                    },
                )
                .is_err()
        );

        let created = engine
            .add_task_file(
                &task.task.id,
                None,
                AddTaskFileInput {
                    new_file: Some("pattern".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            created.task.files[1].path,
            ".koma-data/files/KOTO-001/pattern.md"
        );
        assert!(
            koto_root
                .join(".koma-data/files/KOTO-001/pattern.md")
                .is_file()
        );

        // Pasted contents are written as given and never replace a file with the same name.
        let paste = |name: &str, base64: &str| {
            engine
                .add_task_file(
                    &task.task.id,
                    None,
                    AddTaskFileInput {
                        new_file: Some(name.to_string()),
                        content_base64: Some(base64.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap()
        };
        paste("shot.png", "AAEC");
        let second = paste("shot.png", "AwQ=");
        assert_eq!(
            second.task.files.last().unwrap().path,
            ".koma-data/files/KOTO-001/shot (2).png"
        );
        let folder = koto_root.join(".koma-data/files/KOTO-001");
        assert_eq!(fs::read(folder.join("shot.png")).unwrap(), [0, 1, 2]);
        assert_eq!(fs::read(folder.join("shot (2).png")).unwrap(), [3, 4]);
        for name in ["shot.png", "shot (2).png"] {
            engine
                .remove_task_file(
                    &task.task.id,
                    None,
                    &format!(".koma-data/files/KOTO-001/{name}"),
                    None,
                )
                .unwrap();
        }

        // A moved file with a unique name is relinked silently; a deleted one shows as missing.
        fs::create_dir_all(koto_root.join("notes")).unwrap();
        fs::rename(
            koto_root.join("docs/spec.md"),
            koto_root.join("notes/spec.md"),
        )
        .unwrap();
        let detail = engine.get_task_detail(&task.task.id, None).unwrap();
        assert_eq!(detail.files[0].path, "notes/spec.md");
        assert!(detail.files[0].exists);
        assert_eq!(
            engine.get_task(&task.task.id, None).unwrap().task.files[0].path,
            "notes/spec.md"
        );
        fs::remove_file(koto_root.join("notes/spec.md")).unwrap();
        let missing = engine.get_task_detail(&task.task.id, None).unwrap();
        assert!(!missing.files[0].exists);

        let removed = engine
            .remove_task_file(&task.task.id, None, "notes/spec.md", None)
            .unwrap();
        assert_eq!(removed.task.files.len(), 1);

        // Moving carries the task's own folder to the new project and ID.
        let moved = engine
            .move_task(MoveTaskInput {
                task_id: task.task.id.clone(),
                target_project_uid: tsun.uid.clone(),
                rewrite_mentions: false,
            })
            .unwrap();
        assert_eq!(
            moved.task.files[0].path,
            ".koma-data/files/TSUN-001/pattern.md"
        );
        assert!(
            tsun_root
                .join(".koma-data/files/TSUN-001/pattern.md")
                .is_file()
        );
        assert!(!koto_root.join(".koma-data/files/KOTO-001").exists());

        assert!(engine.task_has_files_folder("TSUN-001", None).unwrap());
        engine
            .delete_task_with_files("TSUN-001", None, true)
            .unwrap();
        assert!(!tsun_root.join(".koma-data/files/TSUN-001").exists());
    }

    #[test]
    fn comment_files_attach_atomically_dedupe_relink_move_and_detach_selectively() {
        use crate::model::{AddCommentInput, AuthorType};

        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koto_root = temp.path().join("Kotodama");
        let tsun_root = temp.path().join("Tsundoku");
        let koto = engine.init_project(&koto_root, "Kotodama", "KOTO").unwrap();
        let tsun = engine.init_project(&tsun_root, "Tsundoku", "TSUN").unwrap();
        fs::create_dir_all(koto_root.join("docs")).unwrap();
        fs::write(koto_root.join("docs/spec.md"), "spec").unwrap();

        let task = engine
            .create_task(CreateTaskInput {
                project_uid: koto.uid.clone(),
                title: "Comment files".to_string(),
                ..Default::default()
            })
            .unwrap();

        // Invalid attachment on add_comment fails atomically without adding the comment or files.
        assert!(
            engine
                .add_comment(
                    &task.task.id,
                    Some(&koto.uid),
                    AddCommentInput {
                        author: "Gemini".to_string(),
                        author_type: AuthorType::Agent,
                        body: "Should not persist".to_string(),
                        files: vec![
                            AddTaskFileInput {
                                new_file: Some("partial.md".to_string()),
                                ..Default::default()
                            },
                            AddTaskFileInput {
                                path: Some("docs/missing.md".to_string()),
                                ..Default::default()
                            },
                        ],
                        reasoning_effort: None,
                    },
                )
                .is_err()
        );
        assert!(
            engine
                .get_task(&task.task.id, Some(&koto.uid))
                .unwrap()
                .task
                .comments
                .is_empty()
        );
        assert!(
            !koto_root
                .join(".koma-data/files/KOTO-001/partial.md")
                .exists()
        );

        // Atomic add_comment with existing + new file.
        let commented = engine
            .add_comment(
                &task.task.id,
                Some(&koto.uid),
                AddCommentInput {
                    author: "Gemini".to_string(),
                    author_type: AuthorType::Agent,
                    body: "Attached spec and notes.".to_string(),
                    files: vec![
                        AddTaskFileInput {
                            path: Some("docs/spec.md".to_string()),
                            title: Some("Spec".to_string()),
                            ..Default::default()
                        },
                        AddTaskFileInput {
                            new_file: Some("analysis".to_string()),
                            ..Default::default()
                        },
                    ],
                    reasoning_effort: None,
                },
            )
            .unwrap();
        let c1 = commented.task.comments[0].id.clone();
        assert_eq!(commented.task.files.len(), 2);
        assert_eq!(
            commented.task.files[0].comment_id.as_deref(),
            Some(c1.as_str())
        );
        assert_eq!(
            commented.task.files[1].comment_id.as_deref(),
            Some(c1.as_str())
        );

        // Invalid comment_id is rejected.
        assert!(
            engine
                .add_task_file(
                    &task.task.id,
                    Some(&koto.uid),
                    AddTaskFileInput {
                        path: Some("docs/spec.md".to_string()),
                        comment_id: Some("does-not-exist".to_string()),
                        ..Default::default()
                    },
                )
                .is_err()
        );

        // Same file linked to task level AND a second comment deduplicates per (path, comment_id).
        let commented2 = engine
            .add_comment(
                &task.task.id,
                Some(&koto.uid),
                AddCommentInput {
                    author: "Human".to_string(),
                    author_type: AuthorType::Human,
                    body: "Second comment".to_string(),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();
        let c2 = commented2.task.comments[1].id.clone();
        engine
            .add_task_file(
                &task.task.id,
                Some(&koto.uid),
                AddTaskFileInput {
                    path: Some("docs/spec.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let with_c2 = engine
            .add_task_file(
                &task.task.id,
                Some(&koto.uid),
                AddTaskFileInput {
                    path: Some("docs/spec.md".to_string()),
                    comment_id: Some(c2.clone()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(with_c2.task.files.len(), 4);

        // Moving the file auto-relinks ALL matching entries (task + both comments).
        fs::create_dir_all(koto_root.join("archive")).unwrap();
        fs::rename(
            koto_root.join("docs/spec.md"),
            koto_root.join("archive/spec.md"),
        )
        .unwrap();
        let detail = engine
            .get_task_detail(&task.task.id, Some(&koto.uid))
            .unwrap();
        let spec_entries: Vec<_> = detail
            .files
            .iter()
            .filter(|f| f.path == "archive/spec.md")
            .collect();
        assert_eq!(spec_entries.len(), 3);
        assert!(spec_entries.iter().any(|f| f.comment_id.is_none()));
        assert!(
            spec_entries
                .iter()
                .any(|f| f.comment_id.as_deref() == Some(c1.as_str()))
        );
        assert!(
            spec_entries
                .iter()
                .any(|f| f.comment_id.as_deref() == Some(c2.as_str()))
        );

        // Selective detach removes only (path, comment_id) and leaves the file on disk.
        let after_detach = engine
            .remove_task_file(&task.task.id, Some(&koto.uid), "archive/spec.md", Some(&c1))
            .unwrap();
        assert_eq!(after_detach.task.files.len(), 3);
        assert!(koto_root.join("archive/spec.md").is_file());
        assert!(
            after_detach
                .task
                .files
                .iter()
                .any(|f| f.path == "archive/spec.md" && f.comment_id.is_none())
        );
        assert!(
            after_detach.task.files.iter().any(
                |f| f.path == "archive/spec.md" && f.comment_id.as_deref() == Some(c2.as_str())
            )
        );

        // Moving task preserves comment_id on attached files.
        let moved = engine
            .move_task(MoveTaskInput {
                task_id: task.task.id.clone(),
                target_project_uid: tsun.uid.clone(),
                rewrite_mentions: false,
            })
            .unwrap();
        assert!(moved.task.files.iter().any(|f| {
            f.path == ".koma-data/files/TSUN-001/analysis.md"
                && f.comment_id.as_deref() == Some(c1.as_str())
        }));
    }

    #[test]
    fn read_task_file_preview_handles_kinds_truncation_binary_and_security() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let root = temp.path().join("Koma");
        let project = engine.init_project(&root, "Koma", "KOMA").unwrap();
        let files_dir = root.join("files");
        fs::create_dir_all(&files_dir).unwrap();

        let png_bytes = vec![137u8, 80, 78, 71, 13, 10, 26, 10];
        let svg_bytes = br#"<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>"#;
        let pdf_bytes = b"%PDF-1.4\n%%EOF\n";
        let html_bytes = b"<!doctype html><html><body><p>Hi</p></body></html>";
        let mut utf8_long = String::from("a");
        utf8_long.push_str(&"é".repeat(550_000)); // > 1 MB, odd byte offset forces mid-char cut.

        fs::write(files_dir.join("shot.png"), &png_bytes).unwrap();
        fs::write(files_dir.join("icon.svg"), svg_bytes).unwrap();
        fs::write(files_dir.join("notes.md"), "\u{FEFF}# Hello\n").unwrap();
        fs::write(files_dir.join("main.rs"), "fn main() {}\n").unwrap();
        fs::write(files_dir.join("Makefile"), "all:\n\t@echo ok\n").unwrap();
        fs::write(files_dir.join("doc.pdf"), pdf_bytes).unwrap();
        fs::write(files_dir.join("mock.html"), html_bytes).unwrap();
        fs::write(files_dir.join("long.txt"), utf8_long.as_bytes()).unwrap();
        fs::write(files_dir.join("binary.dat"), [1u8, 2, 0, 3, 4]).unwrap();
        fs::write(files_dir.join("archive.zip"), b"PK\x03\x04").unwrap();
        fs::write(files_dir.join("unlinked.txt"), "secret").unwrap();
        fs::write(files_dir.join("missing.txt"), "temp").unwrap();

        File::create(files_dir.join("huge.html"))
            .unwrap()
            .set_len(MAX_TEXT_PREVIEW_BYTES as u64 + 1)
            .unwrap();
        File::create(files_dir.join("huge.png"))
            .unwrap()
            .set_len(MAX_BINARY_PREVIEW_BYTES + 1)
            .unwrap();

        let task = engine
            .create_task(CreateTaskInput {
                project_uid: project.uid.clone(),
                title: "Preview tests".to_string(),
                ..Default::default()
            })
            .unwrap();

        for name in [
            "shot.png",
            "icon.svg",
            "notes.md",
            "main.rs",
            "Makefile",
            "doc.pdf",
            "mock.html",
            "long.txt",
            "binary.dat",
            "archive.zip",
            "missing.txt",
            "huge.html",
            "huge.png",
        ] {
            engine
                .add_task_file(
                    &task.task.id,
                    Some(&project.uid),
                    AddTaskFileInput {
                        path: Some(format!("files/{name}")),
                        ..Default::default()
                    },
                )
                .unwrap();
        }
        fs::remove_file(files_dir.join("missing.txt")).unwrap();

        let preview = |name: &str| {
            engine
                .read_task_file_preview(&task.task.id, Some(&project.uid), &format!("files/{name}"))
                .unwrap()
        };

        let png = preview("shot.png");
        assert_eq!(png.kind, TaskFilePreviewKind::Image);
        assert_eq!(png.mime_type, "image/png");
        assert_eq!(
            png.data_base64.as_deref(),
            Some(BASE64.encode(&png_bytes).as_str())
        );

        let svg = preview("icon.svg");
        assert_eq!(svg.kind, TaskFilePreviewKind::Image);
        assert_eq!(svg.mime_type, "image/svg+xml");
        assert!(svg.data_base64.is_some());

        let md = preview("notes.md");
        assert_eq!(md.kind, TaskFilePreviewKind::Markdown);
        assert_eq!(md.text.as_deref(), Some("# Hello\n"));
        assert!(!md.truncated);

        let rs = preview("main.rs");
        assert_eq!(rs.kind, TaskFilePreviewKind::Text);
        assert_eq!(rs.text.as_deref(), Some("fn main() {}\n"));

        let makefile = preview("Makefile");
        assert_eq!(makefile.kind, TaskFilePreviewKind::Text);
        assert_eq!(makefile.text.as_deref(), Some("all:\n\t@echo ok\n"));

        let pdf = preview("doc.pdf");
        assert_eq!(pdf.kind, TaskFilePreviewKind::Pdf);
        assert_eq!(pdf.mime_type, "application/pdf");
        assert_eq!(
            pdf.data_base64.as_deref(),
            Some(BASE64.encode(pdf_bytes).as_str())
        );

        let html = preview("mock.html");
        assert_eq!(html.kind, TaskFilePreviewKind::Html);
        assert_eq!(html.mime_type, "text/html");
        assert_eq!(
            html.text.as_deref(),
            Some("<!doctype html><html><body><p>Hi</p></body></html>")
        );

        let huge_html = preview("huge.html");
        assert_eq!(huge_html.kind, TaskFilePreviewKind::Oversized);
        assert!(huge_html.text.is_none());

        let huge_png = preview("huge.png");
        assert_eq!(huge_png.kind, TaskFilePreviewKind::Oversized);
        assert!(huge_png.data_base64.is_none());

        let long = preview("long.txt");
        assert_eq!(long.kind, TaskFilePreviewKind::Text);
        assert!(long.truncated);
        let long_text = long.text.unwrap();
        assert!(long_text.len() <= MAX_TEXT_PREVIEW_BYTES);
        assert!(long_text.starts_with("aé"));

        let bin = preview("binary.dat");
        assert_eq!(bin.kind, TaskFilePreviewKind::Unsupported);
        assert!(bin.text.is_none());

        let zip = preview("archive.zip");
        assert_eq!(zip.kind, TaskFilePreviewKind::Unsupported);

        // Unlinked and missing files are rejected.
        assert!(matches!(
            engine.read_task_file_preview(&task.task.id, Some(&project.uid), "files/unlinked.txt"),
            Err(KomaError::NotFound(_))
        ));
        assert!(matches!(
            engine.read_task_file_preview(&task.task.id, Some(&project.uid), "files/missing.txt"),
            Err(KomaError::NotFound(_))
        ));
    }
}

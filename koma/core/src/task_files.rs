//! Files linked to a task: references relative to the project folder, plus new files created in
//! `.tasks/files/<ID>/`. A missing file is relinked silently when exactly one file with the same
//! name exists elsewhere in the project.

use std::fs;
use std::path::{Component, Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;

use crate::db::{StoredProject, StoredTask};
use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::files::TASKS_DIR_NAME;
use crate::model::{AddTaskFileInput, ResolvedTaskFile, TaskFile, TaskRecord};

/// Folder under `.tasks/` holding files created from a task.
pub const TASK_FILES_DIR_NAME: &str = "files";

/// Folders never searched when relinking a moved file.
const RELINK_SKIPPED_DIRS: [&str; 4] = [".git", "node_modules", "target", "dist"];
/// Upper bound on entries visited while relinking, so huge trees stay fast.
const RELINK_MAX_ENTRIES: usize = 50_000;

/// Project-relative folder (forward slashes) holding a task's own files.
pub fn task_files_folder(task_id: &str) -> String {
    format!("{TASKS_DIR_NAME}/{TASK_FILES_DIR_NAME}/{task_id}")
}

/// Absolute folder holding a task's own files.
pub fn task_files_dir(project_root: &Path, task_id: &str) -> PathBuf {
    project_root
        .join(TASKS_DIR_NAME)
        .join(TASK_FILES_DIR_NAME)
        .join(task_id)
}

/// Whether `path` (project-relative) lives in the task's own folder.
pub fn is_in_task_folder(path: &str, task_id: &str) -> bool {
    let folder = format!("{}/", task_files_folder(task_id));
    path.len() > folder.len() && path[..folder.len()].eq_ignore_ascii_case(&folder)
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
        let root = PathBuf::from(&project.path);

        let path = match (input.path.as_deref(), input.new_file.as_deref()) {
            (Some(existing), None) => {
                let relative = normalize_project_path(&root, existing)?;
                if !root.join(&relative).is_file() {
                    return Err(KomaError::NotFound(format!(
                        "File '{relative}' not found in project '{}'",
                        project.name
                    )));
                }
                relative
            }
            (None, Some(name)) => {
                let name = new_file_name(name)?;
                let dir = task_files_dir(&root, &row.task.id);
                fs::create_dir_all(&dir)?;
                let name = match input.content_base64.as_deref() {
                    Some(encoded) => {
                        let bytes = BASE64.decode(encoded.trim()).map_err(|error| {
                            KomaError::Validation(format!(
                                "File contents are not valid base64: {error}"
                            ))
                        })?;
                        let name = unused_file_name(&dir, &name);
                        fs::write(dir.join(&name), bytes)?;
                        name
                    }
                    None => {
                        let file = dir.join(&name);
                        if !file.exists() {
                            fs::write(&file, "")?;
                        }
                        name
                    }
                };
                format!("{}/{name}", task_files_folder(&row.task.id))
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
        let mut files = row.task.files.clone();
        match files.iter_mut().find(|f| same_path(&f.path, &path)) {
            Some(existing) => {
                if title.is_some() {
                    existing.title = title;
                }
            }
            None => files.push(TaskFile { path, title }),
        }
        self.save_task_files(&row, &project, files)
    }

    /// Unlinks a file from a task. The file itself stays on disk.
    pub fn remove_task_file(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        path: &str,
    ) -> KomaResult<TaskRecord> {
        let _guard = self.lock_io()?;
        let (row, project) = self.load_task_for_files(id_or_alias, project_uid)?;
        let mut files = row.task.files.clone();
        let before = files.len();
        files.retain(|f| !same_path(&f.path, path.trim()));
        if files.len() == before {
            return Err(KomaError::NotFound(format!(
                "File '{}' is not linked to {}",
                path.trim(),
                row.task.id
            )));
        }
        self.save_task_files(&row, &project, files)
    }

    /// Points a linked file at a new location, keeping its title.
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
        let entry = files
            .iter_mut()
            .find(|f| same_path(&f.path, old_path.trim()))
            .ok_or_else(|| {
                KomaError::NotFound(format!(
                    "File '{}' is not linked to {}",
                    old_path.trim(),
                    row.task.id
                ))
            })?;
        entry.path = relative;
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
            let mut absolute = root.join(&path);
            if !absolute.is_file()
                && let Some(name) = Path::new(&path).file_name()
            {
                let matches = find_files_named(&root, &name.to_string_lossy());
                if let [only] = matches.as_slice()
                    && let Some(relative) = relative_to_root(&root, only)
                {
                    relinks.push((path.clone(), relative.clone()));
                    path = relative;
                    absolute = only.clone();
                }
            }
            resolved.push(ResolvedTaskFile {
                exists: absolute.is_file(),
                absolute_path: absolute.to_string_lossy().to_string(),
                path,
                title: file.title.clone(),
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
                    if let Some(entry) = files.iter_mut().find(|f| same_path(&f.path, old)) {
                        entry.path = new.clone();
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
        Ok(PathBuf::from(&project.path).join(path))
    }

    /// Whether the task has its own files folder (created files), so deleting it can ask first.
    pub fn task_has_files_folder(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<bool> {
        let record = self.get_task(id_or_alias, project_uid)?;
        let project = self.require_project(&record.project_uid)?;
        Ok(task_files_dir(Path::new(&project.path), &record.task.id).is_dir())
    }

    /// Deletes a task and, when asked, its `.tasks/files/<ID>/` folder.
    pub fn delete_task_with_files(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
        delete_files: bool,
    ) -> KomaResult<()> {
        let record = self.get_task(id_or_alias, project_uid)?;
        let project = self.require_project(&record.project_uid)?;
        self.delete_task(&record.task.id, Some(&record.project_uid))?;
        let folder = task_files_dir(Path::new(&project.path), &record.task.id);
        if delete_files && folder.is_dir() {
            fs::remove_dir_all(folder)?;
        }
        Ok(())
    }
}

/// Moves a task's own folder to its new project and ID, rewriting its file paths. Returns
/// warnings for files linked elsewhere in the old project, which no longer resolve.
pub(crate) fn move_task_files(
    files: &mut [TaskFile],
    source_root: &Path,
    target_root: &Path,
    old_id: &str,
    new_id: &str,
) -> KomaResult<Vec<String>> {
    let mut warnings = Vec::new();
    let old_dir = task_files_dir(source_root, old_id);
    if old_dir.is_dir() {
        let new_dir = task_files_dir(target_root, new_id);
        if let Some(parent) = new_dir.parent() {
            fs::create_dir_all(parent)?;
        }
        if fs::rename(&old_dir, &new_dir).is_err() {
            copy_dir(&old_dir, &new_dir)?;
            fs::remove_dir_all(&old_dir)?;
        }
    }
    let old_prefix = format!("{}/", task_files_folder(old_id));
    let new_prefix = format!("{}/", task_files_folder(new_id));
    for file in files.iter_mut() {
        if is_in_task_folder(&file.path, old_id) {
            file.path = format!("{new_prefix}{}", &file.path[old_prefix.len()..]);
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
            ".tasks/files/KOTO-001/pattern.md"
        );
        assert!(koto_root.join(".tasks/files/KOTO-001/pattern.md").is_file());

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
            ".tasks/files/KOTO-001/shot (2).png"
        );
        let folder = koto_root.join(".tasks/files/KOTO-001");
        assert_eq!(fs::read(folder.join("shot.png")).unwrap(), [0, 1, 2]);
        assert_eq!(fs::read(folder.join("shot (2).png")).unwrap(), [3, 4]);
        for name in ["shot.png", "shot (2).png"] {
            engine
                .remove_task_file(
                    &task.task.id,
                    None,
                    &format!(".tasks/files/KOTO-001/{name}"),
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
            .remove_task_file(&task.task.id, None, "notes/spec.md")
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
        assert_eq!(moved.task.files[0].path, ".tasks/files/TSUN-001/pattern.md");
        assert!(tsun_root.join(".tasks/files/TSUN-001/pattern.md").is_file());
        assert!(!koto_root.join(".tasks/files/KOTO-001").exists());

        assert!(engine.task_has_files_folder("TSUN-001", None).unwrap());
        engine
            .delete_task_with_files("TSUN-001", None, true)
            .unwrap();
        assert!(!tsun_root.join(".tasks/files/TSUN-001").exists());
    }
}

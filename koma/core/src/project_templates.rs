//! Project templates: boards that new projects are copied from. Each is a project of its own,
//! marked `is_template`, without a folder the user knows of. Listings, search and agents never see
//! it: `Database` leaves it out of every query that isn't about it by UID.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::checks::{Check, is_linked_to, same_id, unused_check_id};
use crate::db::{StoredProject, StoredTask, TEMPLATE_PATH_PREFIX, UpsertTaskParams};
use crate::engine::{Engine, map_status_for_target, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::files::{canonical_task_json, hash_bytes};
use crate::git::read_current_branch;
use crate::id::{normalize_lookup_key, rewrite_mentions};
use crate::model::{FILE_ICON_PREFIX, ProjectConfig, ProjectSummary, StatusGroup, SyncState, Task};
use crate::order::append_order;
use crate::project_icons::owned_project_icons_dir;
use crate::task_files::{TASK_FILES_DIR_NAME, copy_task_files};

/// Folder inside the data folder holding a template's own folder, which stays empty.
const TEMPLATE_FOLDERS_DIR_NAME: &str = "project-templates";
/// Template IDs look like `TPL1-001`.
const TEMPLATE_PREFIX: &str = "TPL";

/// The project template's task that a task was copied from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TemplateOrigin {
    /// UID of the template.
    pub template: String,
    /// `internal_uid` of the task there.
    pub task: String,
}

/// What a template has instead of a project's folder on this PC.
pub(crate) fn template_folder(data_dir: &Path, uid: &str) -> PathBuf {
    data_dir.join(TEMPLATE_FOLDERS_DIR_NAME).join(uid)
}

/// The settings a copy starts with: all but what ties a project to its repository.
fn copied_config(source: &ProjectConfig, name: &str, prefix: &str) -> KomaResult<ProjectConfig> {
    let config = ProjectConfig {
        name: name.trim().to_string(),
        prefix: prefix.trim().to_string(),
        next_id: 1,
        github: None,
        version_source: None,
        changelog_publishes: Vec::new(),
        changelog_path: None,
        is_template: false,
        ..source.clone()
    };
    config.validate()?;
    Ok(config)
}

/// Takes the file icons out of `config`, which are copied once the new project is saved. Returns
/// each with the subproject it belongs to, or none for the project's own.
fn take_file_icons(config: &mut ProjectConfig) -> Vec<(Option<String>, String)> {
    let is_file =
        |icon: &mut Option<String>| icon.take_if(|icon| icon.starts_with(FILE_ICON_PREFIX));
    let mut icons: Vec<_> = is_file(&mut config.icon)
        .map(|icon| (None, icon))
        .into_iter()
        .collect();
    for subproject in &mut config.subprojects {
        if let Some(icon) = is_file(&mut subproject.icon) {
            icons.push((Some(subproject.id.clone()), icon));
        }
    }
    icons
}

impl Engine {
    fn require_template(&self, uid: &str) -> KomaResult<StoredProject> {
        let project = self.require_project(uid)?;
        if !project.config.is_template {
            return Err(KomaError::Validation(format!(
                "'{}' isn't a project template",
                project.name
            )));
        }
        Ok(project)
    }

    /// Refuses a project the ID prefix of a template, whose task IDs would then be the same.
    pub(crate) fn refuse_template_prefix(&self, prefix: &str) -> KomaResult<()> {
        let prefix = prefix.trim();
        match self
            .db()
            .list_template_projects()?
            .iter()
            .find(|template| template.prefix.eq_ignore_ascii_case(prefix))
        {
            Some(template) => Err(KomaError::Validation(format!(
                "The project template '{}' already uses the ID prefix {prefix}",
                template.name
            ))),
            None => Ok(()),
        }
    }

    pub fn list_template_projects(&self) -> KomaResult<Vec<ProjectSummary>> {
        self.db()
            .list_template_projects()?
            .iter()
            .map(|template| self.build_project_summary(template))
            .collect()
    }

    /// Creates a template without tasks.
    pub fn create_template_project(&self, name: &str) -> KomaResult<ProjectSummary> {
        let _guard = self.lock_io()?;
        let prefix = self.unused_template_prefix()?;
        let template = self.store_template(ProjectConfig::default_for(name, prefix)?)?;
        self.build_project_summary(&template)
    }

    /// Makes a template from a project: its settings, and a copy of the tasks in `task_ids`.
    pub fn save_as_template_project(
        &self,
        project_uid: &str,
        name: &str,
        task_ids: &[String],
    ) -> KomaResult<ProjectSummary> {
        let _guard = self.lock_io()?;
        let source = self.require_project(project_uid)?;
        let mut config = copied_config(&source.config, name, &self.unused_template_prefix()?)?;
        let check_templates = self.renew_check_template_ids(&mut config)?;
        let icons = take_file_icons(&mut config);
        let template = self.store_template(config)?;
        self.copy_into_new(&source, &template, task_ids, icons, &check_templates)
            .inspect_err(|_| self.discard_copy(&template))
    }

    /// Registers a new project that starts as a copy of a template.
    pub fn init_project_from_template(
        &self,
        root_path: &Path,
        name: &str,
        prefix: &str,
        template_uid: &str,
    ) -> KomaResult<ProjectSummary> {
        let template = self.require_template(template_uid)?;
        let mut config = copied_config(&template.config, name, prefix)?;
        let check_templates = self.renew_check_template_ids(&mut config)?;
        let icons = take_file_icons(&mut config);
        let created = self.init_project_with(root_path, config, false)?;
        let _guard = self.lock_io()?;
        let project = self.require_project(&created.uid)?;
        let task_ids: Vec<String> = self
            .db()
            .list_project_tasks(&template.uid)?
            .into_iter()
            .map(|row| row.task.id)
            .collect();
        self.copy_into_new(&template, &project, &task_ids, icons, &check_templates)
            .inspect_err(|_| self.discard_copy(&project))
    }

    /// Copies some of a template's tasks into a project. Returns the new tasks' IDs.
    pub fn add_template_tasks(
        &self,
        template_uid: &str,
        project_uid: &str,
        task_ids: &[String],
    ) -> KomaResult<Vec<String>> {
        let _guard = self.lock_io()?;
        let template = self.require_template(template_uid)?;
        let project = self.require_project(project_uid)?;
        let copies = self.copy_tasks(&template, &project, task_ids)?;
        self.copy_checks(&template, &project, &copies, false, &HashMap::new())?;
        Ok(copies.into_iter().map(|(_, new_id)| new_id).collect())
    }

    /// Deletes a template with its tasks and files. Projects made from it keep everything.
    pub fn delete_template_project(&self, template_uid: &str) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let template = self.require_template(template_uid)?;
        self.discard_copy(&template);
        match self.db().find_project(&template.uid)? {
            Some(_) => Err(KomaError::Conflict(format!(
                "The project template '{}' could not be deleted",
                template.name
            ))),
            None => Ok(()),
        }
    }

    /// `TPL1`, `TPL2`… whichever no project, template or earlier task ID uses.
    fn unused_template_prefix(&self) -> KomaResult<String> {
        let mut taken: HashSet<String> = self
            .db()
            .list_projects_and_templates()?
            .into_iter()
            .map(|project| project.prefix.to_lowercase())
            .collect();
        for row in self.db().list_all_tasks()? {
            for id in row.task.aliases.iter().chain([&row.task.id]) {
                if let Some((prefix, _)) = id.split_once('-') {
                    taken.insert(prefix.to_lowercase());
                }
            }
        }
        Ok((1..)
            .map(|number| format!("{TEMPLATE_PREFIX}{number}"))
            .find(|prefix| !taken.contains(&prefix.to_lowercase()))
            .unwrap_or_else(|| TEMPLATE_PREFIX.to_string()))
    }

    fn store_template(&self, mut config: ProjectConfig) -> KomaResult<StoredProject> {
        config.is_template = true;
        config.validate()?;
        let uid = Uuid::new_v4().to_string();
        if let Some(data_dir) = self.data_dir() {
            fs::create_dir_all(template_folder(data_dir, &uid))?;
        }
        self.db().upsert_project(&StoredProject {
            path: format!("{TEMPLATE_PATH_PREFIX}{uid}"),
            uid: uid.clone(),
            name: config.name.clone(),
            prefix: config.prefix.clone(),
            next_id: config.next_id,
            config,
            is_pinned: false,
            last_branch: None,
            updated_at: now_rfc3339(),
        })?;
        self.require_project(&uid)
    }

    /// Takes back a project or template made moments ago, or a template being deleted, with the
    /// files Koma keeps for it. The project's own folder is left alone.
    fn discard_copy(&self, project: &StoredProject) {
        if self.db().delete_project(&project.uid).is_err() {
            return;
        }
        self.remove_local_project_path_override(&project.uid);
        if let Some(data_dir) = self.data_dir() {
            for folder in [
                data_dir.join(TASK_FILES_DIR_NAME).join(&project.uid),
                owned_project_icons_dir(Some(data_dir), &project.uid, Path::new(&project.path)),
                template_folder(data_dir, &project.uid),
            ] {
                // A file in use stays behind: nothing links to it anymore.
                let _ = fs::remove_dir_all(folder);
            }
        }
    }

    /// Fills a project that was just made: tasks, checks and file icons.
    fn copy_into_new(
        &self,
        source: &StoredProject,
        target: &StoredProject,
        task_ids: &[String],
        icons: Vec<(Option<String>, String)>,
        check_templates: &HashMap<String, String>,
    ) -> KomaResult<ProjectSummary> {
        self.copy_file_icons(source, target, icons)?;
        let target = self.require_project(&target.uid)?;
        let copies = self.copy_tasks(source, &target, task_ids)?;
        self.copy_checks(source, &target, &copies, true, check_templates)?;
        self.build_project_summary(&self.require_project(&target.uid)?)
    }

    /// Gives the target its own copy of each file icon. One that can't be read is left out.
    fn copy_file_icons(
        &self,
        source: &StoredProject,
        target: &StoredProject,
        icons: Vec<(Option<String>, String)>,
    ) -> KomaResult<()> {
        let mut changed = target.clone();
        for (subproject_id, icon) in icons {
            let relative = icon.strip_prefix(FILE_ICON_PREFIX).unwrap_or(&icon);
            let (on_disk, _) = self.icon_file_on_disk(source, relative);
            let Ok(imported) = self.import_project_icon(
                &target.uid,
                subproject_id.as_deref(),
                &on_disk.to_string_lossy(),
            ) else {
                continue;
            };
            let slot = match &subproject_id {
                None => Some(&mut changed.config.icon),
                Some(id) => changed
                    .config
                    .subprojects
                    .iter_mut()
                    .find(|subproject| subproject.id == *id)
                    .map(|subproject| &mut subproject.icon),
            };
            if let Some(slot) = slot {
                *slot = Some(imported.icon);
            }
        }
        self.db().upsert_project(&changed)
    }

    /// Copies tasks between projects. Returns each source task with the ID of its copy. The caller
    /// holds the I/O lock.
    fn copy_tasks(
        &self,
        source: &StoredProject,
        target: &StoredProject,
        task_ids: &[String],
    ) -> KomaResult<Vec<(StoredTask, String)>> {
        let rows: Vec<StoredTask> = self
            .db()
            .list_project_tasks(&source.uid)?
            .into_iter()
            .filter(|row| task_ids.iter().any(|id| same_id(id, &row.task.id)))
            .collect();
        for row in &rows {
            if let Some(synced) = self.synced_template_of(&row.task)?
                && let Some(existing) = self
                    .tasks_following(&synced.id)?
                    .iter()
                    .find(|other| other.project_uid == target.uid)
            {
                return Err(KomaError::Validation(format!(
                    "{} already has a task from the synced template '{}' ({})",
                    target.name, synced.name, existing.task.id
                )));
            }
        }

        // Links also reach the copies this project got from the template before.
        let source_rows = self.db().list_project_tasks(&source.uid)?;
        let mut new_ids: HashMap<String, String> = HashMap::new();
        for earlier in self.db().list_project_tasks(&target.uid)? {
            if let Some(origin) = &earlier.task.from_template
                && let Some(row) = source_rows
                    .iter()
                    .find(|row| row.internal_uid == origin.task)
            {
                new_ids.insert(normalize_lookup_key(&row.task.id)?, earlier.task.id);
            }
        }
        let mut copies = Vec::with_capacity(rows.len());
        for row in rows {
            let (_, new_id) = self.db().allocate_next_task_number(&target.uid)?;
            for id in row.task.aliases.iter().chain([&row.task.id]) {
                new_ids.insert(normalize_lookup_key(id)?, new_id.clone());
            }
            copies.push((row, new_id));
        }
        for (row, new_id) in &copies {
            self.save_copy(source, target, row, new_id, &new_ids)?;
        }
        Ok(copies)
    }

    fn save_copy(
        &self,
        source: &StoredProject,
        target: &StoredProject,
        row: &StoredTask,
        new_id: &str,
        new_ids: &HashMap<String, String>,
    ) -> KomaResult<()> {
        let config = &target.config;
        let original = &row.task;
        let now = now_rfc3339();
        let new_id_of = |id: &String| {
            normalize_lookup_key(id)
                .ok()
                .and_then(|key| new_ids.get(&key).cloned())
        };
        let with_new_mentions = |text: &str| -> KomaResult<String> {
            let mut text = text.to_string();
            for (old, new) in new_ids {
                text = rewrite_mentions(&text, old, new)?.0;
            }
            Ok(text)
        };

        let (status, status_group) =
            map_status_for_target(config, &original.status, row.status_group);
        let mut labels: Vec<String> = original
            .labels
            .iter()
            .filter(|label| {
                config
                    .labels
                    .iter()
                    .any(|known| known.id.eq_ignore_ascii_case(label))
            })
            .cloned()
            .collect();
        let task_type = if config.has_type(&original.task_type) {
            original.task_type.clone()
        } else {
            labels.push(original.task_type.to_ascii_lowercase());
            config.types[0].id.clone()
        };
        let template = match self.resolve_template(config, original.template.as_deref())? {
            Some(template) => Some(template.id),
            None => self.template_id_for_type(config, &task_type)?,
        };
        let version = crate::changelog::project_version(Path::new(&target.path), config);
        let is_done = status_group == StatusGroup::Done;

        let mut task = Task {
            schema_version: original.schema_version,
            id: new_id.to_string(),
            title: original.title.clone(),
            description: with_new_mentions(&original.description)?,
            task_type,
            priority: original.priority,
            labels,
            order: append_order(self.db().max_column_order(&target.uid, &status)?),
            status,
            parent: original.parent.as_ref().and_then(new_id_of),
            blocked_by: original.blocked_by.iter().filter_map(new_id_of).collect(),
            related: original.related.iter().filter_map(new_id_of).collect(),
            effort: original.effort,
            template,
            subproject: original
                .subproject
                .as_deref()
                .and_then(|id| config.subproject(id))
                .map(|subproject| subproject.id.clone()),
            notes: original
                .notes
                .as_deref()
                .map(with_new_mentions)
                .transpose()?,
            from_template: source.config.is_template.then(|| TemplateOrigin {
                template: source.uid.clone(),
                task: row.internal_uid.clone(),
            }),
            created_version: version.clone(),
            done_version: if is_done { version } else { None },
            review_since: (status_group == StatusGroup::Review).then(|| now.clone()),
            files: copy_task_files(
                self.data_dir(),
                &original.files,
                source,
                target,
                &original.id,
                new_id,
            )?,
            include_in_changelog: original.include_in_changelog,
            created_at: now.clone(),
            closed_at: is_done.then(|| now.clone()),
            updated_at: now,
            ..Task::default()
        };
        if let Some(synced) = self.synced_template_of(original)? {
            task.synced = Some(synced.id.clone());
            crate::synced_tasks::apply_to_copy(&synced, config, &mut task)?;
        }
        task.validate()?;

        let json = canonical_task_json(&task)?;
        let hash = hash_bytes(json.as_bytes());
        let branch = read_current_branch(Path::new(&target.path));
        self.db().upsert_task(&UpsertTaskParams {
            internal_uid: &Uuid::new_v4().to_string(),
            project_uid: &target.uid,
            status_group,
            task: &task,
            payload_json: &json,
            db_hash: &hash,
            last_synced_hash: Some(&hash),
            last_synced_branch: branch.as_deref(),
            disk_hash: None,
            disk_path: None,
            sync_state: SyncState::Synced,
        })
    }

    /// Copies the checks linked to copied tasks, without their runs. With `is_new_project`, also
    /// those linked to no task.
    fn copy_checks(
        &self,
        source: &StoredProject,
        target: &StoredProject,
        copies: &[(StoredTask, String)],
        is_new_project: bool,
        check_templates: &HashMap<String, String>,
    ) -> KomaResult<()> {
        let mut existing = self.db().list_project_checks(&target.uid)?;
        for check in self.db().list_project_checks(&source.uid)? {
            let tasks: Vec<String> = copies
                .iter()
                .filter(|(row, _)| is_linked_to(&check, &row.clone().into_record()))
                .map(|(_, new_id)| new_id.clone())
                .collect();
            if tasks.is_empty() && !(is_new_project && check.tasks.is_empty()) {
                continue;
            }
            // A check template of the source alone isn't one the target can follow.
            let template = match check.template.as_ref() {
                Some(id) => match check_templates.get(&id.to_lowercase()) {
                    Some(renewed) => Some(renewed.clone()),
                    None => self
                        .find_check_template(&target.uid, id)?
                        .map(|template| template.id),
                },
                None => None,
            };
            let now = now_rfc3339();
            let copy = Check {
                id: unused_check_id(&check.title, &existing),
                template,
                tasks,
                runs: Vec::new(),
                created_at: now.clone(),
                updated_at: now,
                ..check
            };
            self.db().upsert_project_check(&target.uid, &copy)?;
            existing.push(copy);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::check_templates::CheckTemplate;
    use crate::checks::{CheckGroup, CheckItem, CheckSections, CreateCheckInput};
    use crate::mcp_core::handle_json_line;
    use crate::model::{
        AddCommentInput, AddTaskFileInput, AuthorType, CreateTaskInput, LabelDef, StatusDef,
        SubprojectDef, TaskFilter,
    };
    use crate::similar::SimilarTasksQuery;
    use crate::synced_tasks::{SyncedTaskLink, SyncedTemplate};

    fn open(dir: &TempDir) -> Engine {
        let data = dir.path().join("data");
        fs::create_dir_all(&data).unwrap();
        Engine::open(&data.join("koma.db")).unwrap()
    }

    fn project(engine: &Engine, dir: &TempDir, name: &str) -> String {
        engine
            .init_project(&dir.path().join(name), name, &name[..4].to_uppercase())
            .unwrap()
            .uid
    }

    fn task(engine: &Engine, project_uid: &str, title: &str) -> Task {
        engine
            .create_task(CreateTaskInput {
                project_uid: project_uid.to_string(),
                title: title.to_string(),
                ..Default::default()
            })
            .unwrap()
            .task
    }

    fn tasks(engine: &Engine, project_uid: &str) -> Vec<Task> {
        let mut rows = engine.db().list_project_tasks(project_uid).unwrap();
        rows.sort_by(|a, b| a.task.id.cmp(&b.task.id));
        rows.into_iter().map(|row| row.task).collect()
    }

    fn all_ids(engine: &Engine, project_uid: &str) -> Vec<String> {
        tasks(engine, project_uid)
            .into_iter()
            .map(|task| task.id)
            .collect()
    }

    fn sections() -> CheckSections {
        CheckSections {
            main: vec![CheckGroup {
                header: None,
                items: vec![CheckItem {
                    id: "m-1".to_string(),
                    text: "Look".to_string(),
                    expected: None,
                }],
            }],
            sub: Vec::new(),
        }
    }

    #[test]
    fn templates_stay_out_of_every_listing_and_away_from_agents() {
        let dir = TempDir::new().unwrap();
        let engine = open(&dir);
        let koto = project(&engine, &dir, "Kotodama");
        let template = engine.create_template_project("Kotodama").unwrap();
        assert_eq!(template.prefix, "TPL1");
        let blocker = task(&engine, &template.uid, "Zebra blocker");
        let blocked = engine
            .create_task(CreateTaskInput {
                project_uid: template.uid.clone(),
                title: "Zebra blocked".to_string(),
                description: Some(format!("After @{}", blocker.id)),
                blocked_by: Some(vec![blocker.id.clone()]),
                ..Default::default()
            })
            .unwrap()
            .task;

        let listed = engine.list_projects_summary().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(engine.list_template_projects().unwrap().len(), 1);
        let everywhere = TaskFilter {
            search: Some("zebra".to_string()),
            include_archived: Some(true),
            ..Default::default()
        };
        assert!(engine.list_tasks(everywhere.clone()).unwrap().is_empty());
        assert!(engine.ready_tasks(None, None).unwrap().is_empty());
        assert!(engine.get_task(&blocker.id, None).is_err());
        assert!(
            engine
                .similar_tasks(SimilarTasksQuery {
                    title: "Zebra blocker".to_string(),
                    ..Default::default()
                })
                .unwrap()
                .is_empty()
        );
        assert_eq!(engine.require_project("Kotodama").unwrap().uid, koto);
        assert!(
            engine
                .resolve_project_for_cwd(dir.path(), Some(&template.uid))
                .is_err()
        );
        let reply = handle_json_line(
            &engine,
            dir.path(),
            r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"koma_list_projects","arguments":{"include_archived":true}}}"#,
        )
        .unwrap();
        assert!(reply.contains("KOTO") && !reply.contains("TPL1"), "{reply}");

        // Inside the template, its tasks work as in any project.
        let mut inside = everywhere;
        inside.project_uid = Some(template.uid.clone());
        assert_eq!(engine.list_tasks(inside).unwrap().len(), 2);
        let detail = engine
            .get_task_detail(&blocked.id, Some(&template.uid))
            .unwrap();
        assert_eq!((detail.mentions.len(), detail.blockers.len()), (1, 1));
        assert!(
            engine
                .preview_of(
                    &engine
                        .db()
                        .find_task_by_id_or_alias(&blocked.id, Some(&template.uid))
                        .unwrap()
                        .unwrap()
                )
                .unwrap()
                .is_blocked
        );

        // Saving its settings keeps it a template, and no project can take its prefix.
        let mut config = template.config.clone();
        config.is_template = false;
        config.color = Some("blue".to_string());
        engine.update_project_config(&template.uid, config).unwrap();
        assert_eq!(engine.list_projects_summary().unwrap().len(), 1);
        assert!(
            engine
                .init_project(&dir.path().join("Other"), "Other", "tpl1")
                .is_err()
        );
    }

    #[test]
    fn a_project_becomes_a_template_and_a_template_a_project() {
        let dir = TempDir::new().unwrap();
        let engine = open(&dir);
        let koto = project(&engine, &dir, "Kotodama");
        let root = dir.path().join("Kotodama");
        fs::write(root.join("plan.md"), "Plan").unwrap();
        fs::write(
            root.join("icon.svg"),
            "<svg xmlns='http://www.w3.org/2000/svg'/>",
        )
        .unwrap();
        let mut config = engine.require_project(&koto).unwrap().config;
        config.icon = Some("file:icon.svg".to_string());
        config.agent_notes = Some("Be brief".to_string());
        config.changelog_path = Some("docs/CHANGES.md".to_string());
        config.subprojects = vec![SubprojectDef {
            id: "app".to_string(),
            name: "App".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        }];
        engine.update_project_config(&koto, config).unwrap();
        let own_check = engine
            .save_check_template(
                Some(&koto),
                CheckTemplate {
                    id: String::new(),
                    name: "Smoke Test".to_string(),
                    sections: sections(),
                },
            )
            .unwrap();

        let first = task(&engine, &koto, "First");
        let second = engine
            .create_task(CreateTaskInput {
                project_uid: koto.clone(),
                title: "Second".to_string(),
                description: Some(format!("After @{}", first.id)),
                status: Some("parked".to_string()),
                priority: Some(8),
                labels: Some(vec!["later".to_string()]),
                subproject: Some("app".to_string()),
                blocked_by: Some(vec![first.id.clone()]),
                related: Some(vec!["KOTO-003".to_string()]),
                ..Default::default()
            })
            .unwrap()
            .task;
        let left_out = task(&engine, &koto, "Left out");
        engine
            .add_comment(
                &second.id,
                Some(&koto),
                AddCommentInput {
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    body: "Hi".to_string(),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();
        engine
            .add_task_file(
                &second.id,
                Some(&koto),
                AddTaskFileInput {
                    path: Some("plan.md".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        for (template, tasks) in [
            (Some(own_check.id.clone()), vec![second.id.clone()]),
            (None, vec![left_out.id.clone()]),
        ] {
            engine
                .create_check(
                    &koto,
                    CreateCheckInput {
                        title: if template.is_some() { "" } else { "Not copied" }.to_string(),
                        template,
                        tasks: Some(tasks),
                        ..Default::default()
                    },
                )
                .unwrap();
        }

        let template = engine
            .save_as_template_project(&koto, "App", &[second.id.clone(), first.id.clone()])
            .unwrap();
        assert!(template.config.is_template);
        assert_eq!(template.config.agent_notes.as_deref(), Some("Be brief"));
        assert_eq!(template.config.changelog_path, None);
        assert!(
            template
                .config
                .icon
                .as_deref()
                .is_some_and(|icon| icon.starts_with("file:.koma-data/icons/")),
            "{:?}",
            template.config.icon
        );
        let copied = &tasks(&engine, &template.uid);
        assert_eq!(copied.len(), 2);
        assert!(copied.iter().all(|task| task.from_template.is_none()));

        let made = engine
            .init_project_from_template(&dir.path().join("Minato"), "Minato", "MINA", &template.uid)
            .unwrap();
        assert!(!made.config.is_template);
        assert_eq!(
            (made.name.as_str(), made.config.subprojects.len()),
            ("Minato", 1)
        );
        let icon = engine
            .resolve_project_file_icon(&made.uid, made.config.icon.as_deref().unwrap())
            .unwrap();
        assert!(icon.exists);
        let made_tasks = tasks(&engine, &made.uid);
        let find = |title: &str| made_tasks.iter().find(|task| task.title == title).unwrap();
        let (new_first, new_second) = (find("First"), find("Second"));
        assert_eq!(new_second.description, format!("After @{}", new_first.id));
        assert_eq!(new_second.blocked_by, std::slice::from_ref(&new_first.id));
        assert!(new_second.related.is_empty(), "only links to copied tasks");
        assert_eq!(
            (new_second.status.as_str(), new_second.priority),
            ("parked", 8)
        );
        assert_eq!(new_second.labels, ["later"]);
        assert_eq!(new_second.subproject.as_deref(), Some("app"));
        assert!(new_second.comments.is_empty());
        let detail = engine
            .get_task_detail(&new_second.id, Some(&made.uid))
            .unwrap();
        assert_eq!(
            fs::read_to_string(&detail.files[0].absolute_path).unwrap(),
            "Plan"
        );

        let checks = engine.list_checks(&made.uid).unwrap();
        assert_eq!(checks.len(), 1);
        let check = &checks[0].check;
        assert_eq!(check.tasks, std::slice::from_ref(&new_second.id));
        assert_eq!(
            check.template.as_deref(),
            made.config.check_templates.first().map(|t| t.id.as_str())
        );
        assert_ne!(check.template, Some(own_check.id));

        // Deleting the template leaves the project as it is.
        let data = dir.path().join("data");
        let files = data.join("files").join(&template.uid);
        assert!(files.is_dir());
        engine.delete_template_project(&template.uid).unwrap();
        assert!(!files.exists() && engine.list_template_projects().unwrap().is_empty());
        assert_eq!(tasks(&engine, &made.uid).len(), 2);
        assert!(engine.delete_template_project(&made.uid).is_err());
    }

    #[test]
    fn added_tasks_fit_the_project_and_link_to_earlier_ones() {
        let dir = TempDir::new().unwrap();
        let engine = open(&dir);
        let koto = project(&engine, &dir, "Kotodama");
        let template = engine.create_template_project("App").unwrap();
        let mut config = template.config.clone();
        config.statuses.push(StatusDef {
            id: "blocked-out".to_string(),
            label: "Waiting".to_string(),
            group: StatusGroup::Parked,
            ..config.statuses[0].clone()
        });
        config.labels.push(LabelDef {
            id: "only-here".to_string(),
            label: "Only Here".to_string(),
            ..config.labels[0].clone()
        });
        let mut own_type = config.types[0].clone();
        own_type.id = "epic-type".to_string();
        own_type.label = "Epic Type".to_string();
        config.types.push(own_type);
        engine.update_project_config(&template.uid, config).unwrap();
        let first = task(&engine, &template.uid, "First");
        let odd = engine
            .create_task(CreateTaskInput {
                project_uid: template.uid.clone(),
                title: "Odd".to_string(),
                status: Some("blocked-out".to_string()),
                task_type: Some("epic-type".to_string()),
                labels: Some(vec!["only-here".to_string(), "quick-win".to_string()]),
                blocked_by: Some(vec![first.id.clone()]),
                ..Default::default()
            })
            .unwrap()
            .task;

        let first_ids = engine
            .add_template_tasks(&template.uid, &koto, &[first.id])
            .unwrap();
        let odd_ids = engine
            .add_template_tasks(&template.uid, &koto, &[odd.id])
            .unwrap();
        let added = engine.get_task(&odd_ids[0], Some(&koto)).unwrap();
        assert_eq!(added.status_group, StatusGroup::Parked);
        assert_eq!(added.task.status, "parked");
        assert_eq!(added.task.labels, ["quick-win", "epic-type"]);
        assert_eq!(added.task.blocked_by, first_ids);
        let origin = added.task.from_template.unwrap();
        assert_eq!(origin.template, template.uid);
    }

    #[test]
    fn synced_tasks_stay_linked_once_per_project() {
        let dir = TempDir::new().unwrap();
        let engine = open(&dir);
        let koto = project(&engine, &dir, "Kotodama");
        let template = engine.create_template_project("App").unwrap();
        let link = |uid: &str| SyncedTaskLink {
            project_uid: uid.to_string(),
            ..Default::default()
        };
        let mut synced = engine
            .save_synced_template(
                SyncedTemplate {
                    id: String::new(),
                    name: "Audit".to_string(),
                    title: "Audit {project}".to_string(),
                    description: String::new(),
                    task_type: "chore".to_string(),
                    priority: 5,
                    labels: Vec::new(),
                    follow_defaults: true,
                    shared: Default::default(),
                },
                vec![link(&template.uid)],
                Vec::new(),
            )
            .unwrap();
        let ids = all_ids(&engine, &template.uid);
        engine
            .add_template_tasks(&template.uid, &koto, &ids)
            .unwrap();
        assert_eq!(tasks(&engine, &koto)[0].title, "Audit Kotodama");
        assert!(
            engine
                .add_template_tasks(&template.uid, &koto, &ids)
                .is_err()
        );
        assert_eq!(tasks(&engine, &koto).len(), 1);

        synced.title = "Review {project}".to_string();
        engine
            .save_synced_template(synced, Vec::new(), Vec::new())
            .unwrap();
        assert_eq!(tasks(&engine, &koto)[0].title, "Review Kotodama");
        assert_eq!(tasks(&engine, &template.uid)[0].title, "Review App");
    }

    #[test]
    fn a_folder_with_old_koma_tasks_is_refused_and_nothing_is_left() {
        let dir = TempDir::new().unwrap();
        let engine = open(&dir);
        let template = engine.create_template_project("App").unwrap();
        let root = dir.path().join("Legacy");
        let tasks_dir = root.join(crate::files::TASKS_DIR_NAME);
        fs::create_dir_all(&tasks_dir).unwrap();
        crate::files::write_project_config(
            &tasks_dir,
            &ProjectConfig::default_for("Legacy", "LEGA").unwrap(),
        )
        .unwrap();
        let error = engine
            .init_project_from_template(&root, "Legacy", "LEGA", &template.uid)
            .unwrap_err();
        assert!(error.to_string().contains("Add Template Tasks"), "{error}");
        assert!(engine.list_projects_summary().unwrap().is_empty());
    }
}

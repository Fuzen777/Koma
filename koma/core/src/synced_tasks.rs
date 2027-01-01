//! Synced tasks: one template holds the fields several projects' tasks share. Each task made from
//! it keeps the template's ID and a filled-in copy of those fields, so lists, search and agents
//! read it like any other. Shared fields only change through the template; a task's own notes,
//! status, comments and the rest stay its own.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::checks::slugify;
use crate::db::{StoredProject, StoredTask};
use crate::engine::{Engine, normalize_labels, now_rfc3339, resolve_type_id};
use crate::error::{KomaError, KomaResult};
use crate::id::{extract_mentions, rewrite_mentions};
use crate::model::{
    AppSettings, CreateTaskInput, LABEL_AGENT_READY, LABEL_CONDITIONAL, LABEL_LATER, LABEL_MAYBE,
    LABEL_SENT_BACK, ProjectConfig, Task, TaskRecord, validate_priority,
};

/// Stands for the project's name in a synced title or description.
pub const PROJECT_PLACEHOLDER: &str = "{project}";

/// Labels that go with a task's own status, so they are never shared.
const OWN_LABELS: [&str; 4] = [LABEL_SENT_BACK, LABEL_LATER, LABEL_MAYBE, LABEL_CONDITIONAL];

/// A field a synced template can share.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SharedField {
    Title,
    Description,
    Type,
    Priority,
    Labels,
}

impl SharedField {
    pub const ALL: [SharedField; 5] = [
        SharedField::Title,
        SharedField::Description,
        SharedField::Type,
        SharedField::Priority,
        SharedField::Labels,
    ];

    /// Whether the standard set shares it.
    fn shared_by_default(self) -> bool {
        match self {
            SharedField::Title
            | SharedField::Description
            | SharedField::Type
            | SharedField::Priority
            | SharedField::Labels => true,
        }
    }

    fn name(self) -> &'static str {
        match self {
            SharedField::Title => "title",
            SharedField::Description => "description",
            SharedField::Type => "type",
            SharedField::Priority => "priority",
            SharedField::Labels => "labels",
        }
    }
}

/// The shared fields of a task that lives in several projects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SyncedTemplate {
    /// Empty for a new template: Koma makes one from the name.
    #[serde(default)]
    pub id: String,
    pub name: String,
    /// `{project}` stands for each project's name, here and in the description.
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(rename = "type")]
    pub task_type: String,
    pub priority: u8,
    #[serde(default)]
    pub labels: Vec<String>,
    /// Fields without a tick of their own in `shared` follow the standard set.
    pub follow_defaults: bool,
    /// Ticks that were changed or, with Follow Defaults off, all of them.
    #[serde(default)]
    pub shared: BTreeMap<SharedField, bool>,
}

impl SyncedTemplate {
    pub fn shares(&self, field: SharedField) -> bool {
        self.shared
            .get(&field)
            .copied()
            .unwrap_or_else(|| field.shared_by_default())
    }

    /// Keeps only the ticks that differ from the standard set, or writes them all down when the
    /// template doesn't follow it.
    fn settle_ticks(&mut self) {
        self.shared = SharedField::ALL
            .into_iter()
            .map(|field| (field, self.shares(field)))
            .filter(|(field, shared)| !self.follow_defaults || *shared != field.shared_by_default())
            .collect();
    }
}

/// A project that gets the task when a template is saved.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SyncedTaskLink {
    pub project_uid: String,
    /// An existing task to link; without one, a task is created.
    #[serde(default)]
    #[ts(optional)]
    pub task_id: Option<String>,
    /// Notes for This Task.
    #[serde(default)]
    #[ts(optional)]
    pub notes: Option<String>,
}

/// What linking changes in one field of an existing task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SyncedFieldChange {
    pub field: SharedField,
    pub before: String,
    pub after: String,
}

/// What linking changes in an existing task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SyncedLinkPreview {
    pub project_uid: String,
    pub project_name: String,
    pub task_id: String,
    /// Changed fields except the description.
    pub changes: Vec<SyncedFieldChange>,
    /// Lines of the description that the shared one doesn't have.
    pub removed_text: String,
    /// Lines the shared description adds.
    pub added_text: String,
}

fn find_index(templates: &[SyncedTemplate], id: &str) -> Option<usize> {
    templates
        .iter()
        .position(|template| template.id.eq_ignore_ascii_case(id.trim()))
}

fn missing_template(id: &str) -> KomaError {
    KomaError::NotFound(format!("Synced template '{id}' not found"))
}

fn is_own_label(label: &str) -> bool {
    OWN_LABELS.iter().any(|own| own.eq_ignore_ascii_case(label))
}

fn has_label(labels: &[String], id: &str) -> bool {
    labels.iter().any(|label| label.eq_ignore_ascii_case(id))
}

fn fill(text: &str, project_name: &str) -> String {
    text.replace(PROJECT_PLACEHOLDER, project_name)
}

/// The task's labels once it follows the template: the shared ones its project has, then its own.
fn labels_following(template: &SyncedTemplate, config: &ProjectConfig, task: &Task) -> Vec<String> {
    let sent_back = has_label(&task.labels, LABEL_SENT_BACK);
    let shared = template.labels.iter().filter(|label| {
        config
            .labels
            .iter()
            .any(|known| known.id.eq_ignore_ascii_case(label))
            // A task sent back isn't ready until someone says so again.
            && !(sent_back && label.eq_ignore_ascii_case(LABEL_AGENT_READY))
    });
    let own = task.labels.iter().filter(|label| is_own_label(label));
    normalize_labels(shared.chain(own).cloned().collect())
}

/// Writes the template's fields into a task: the shared ones, or all of them for a new task.
fn apply(
    template: &SyncedTemplate,
    config: &ProjectConfig,
    task: &mut Task,
    include_unshared: bool,
) -> KomaResult<()> {
    let takes = |field| include_unshared || template.shares(field);
    if takes(SharedField::Title) {
        task.title = fill(&template.title, &config.name).trim().to_string();
    }
    if takes(SharedField::Description) {
        task.description = fill(&template.description, &config.name);
    }
    if takes(SharedField::Type) && config.has_type(&template.task_type) {
        task.task_type = resolve_type_id(config, &template.task_type)?;
    }
    if takes(SharedField::Priority) {
        task.priority = template.priority;
    }
    if takes(SharedField::Labels) {
        task.labels = labels_following(template, config, task);
    }
    Ok(())
}

/// Lines of `text` that `other` doesn't have, with the blank lines between them.
fn lines_missing_from(text: &str, other: &str) -> String {
    let known: HashSet<&str> = other.lines().map(str::trim_end).collect();
    let mut out: Vec<&str> = Vec::new();
    let mut gap = false;
    for line in text.lines().map(str::trim_end) {
        if line.trim().is_empty() {
            gap = true;
        } else if !known.contains(line) {
            if gap && !out.is_empty() {
                out.push("");
            }
            gap = false;
            out.push(line);
        }
    }
    out.join("\n")
}

/// Brings a copied task up to date with the template it still follows, in its new project.
pub(crate) fn apply_to_copy(
    template: &SyncedTemplate,
    config: &ProjectConfig,
    task: &mut Task,
) -> KomaResult<()> {
    apply(template, config, task, false)
}

/// Turns a synced task into a normal one, its notes moved to the end of its description.
fn detach(task: &mut Task) {
    task.synced = None;
    if let Some(notes) = task.notes.take() {
        let description = task.description.trim_end();
        task.description = if description.is_empty() {
            notes
        } else {
            format!("{description}\n\n{notes}")
        };
    }
}

pub(crate) fn clean_notes(notes: Option<String>) -> Option<String> {
    notes.filter(|text| !text.trim().is_empty())
}

/// Saving the settings keeps the synced templates as stored, since tasks follow them: it can only
/// put them in another order.
pub(crate) fn keep_stored_templates(previous: &AppSettings, next: &mut AppSettings) {
    let mut kept = previous.synced_templates.clone();
    kept.sort_by_key(|template| {
        find_index(&next.synced_templates, &template.id).unwrap_or(usize::MAX)
    });
    next.synced_templates = kept;
}

impl Engine {
    /// The template a task follows; none for a normal task, or when the template is gone.
    pub(crate) fn synced_template_of(&self, task: &Task) -> KomaResult<Option<SyncedTemplate>> {
        let Some(id) = &task.synced else {
            return Ok(None);
        };
        let mut templates = self.db().load_settings()?.synced_templates;
        Ok(find_index(&templates, id).map(|index| templates.swap_remove(index)))
    }

    /// Every task that follows the template, in any project.
    pub(crate) fn tasks_following(&self, template_id: &str) -> KomaResult<Vec<StoredTask>> {
        Ok(self
            .db()
            .list_all_tasks()?
            .into_iter()
            .filter(|row| {
                row.task
                    .synced
                    .as_deref()
                    .is_some_and(|id| id.eq_ignore_ascii_case(template_id))
            })
            .collect())
    }

    /// Refuses a change to a field the task shares. Writing the value it already has is fine.
    pub(crate) fn check_shared_fields(
        &self,
        config: &ProjectConfig,
        before: &Task,
        after: &Task,
    ) -> KomaResult<()> {
        let Some(template) = self.synced_template_of(before)? else {
            return Ok(());
        };
        let shared_labels = |labels: &[String]| -> HashSet<String> {
            labels
                .iter()
                .filter(|label| !is_own_label(label))
                .map(|label| label.to_ascii_lowercase())
                .collect()
        };
        let changed: Vec<&str> = SharedField::ALL
            .into_iter()
            .filter(|field| template.shares(*field))
            .filter(|field| match field {
                SharedField::Title => before.title != after.title,
                SharedField::Description => {
                    before.description.trim_end() != after.description.trim_end()
                }
                SharedField::Type => !before.task_type.eq_ignore_ascii_case(&after.task_type),
                SharedField::Priority => before.priority != after.priority,
                SharedField::Labels => {
                    let labels = shared_labels(&after.labels);
                    // Once Sent Back is removed, its shared Agent Ready may come back.
                    labels != shared_labels(&before.labels)
                        && labels != shared_labels(&labels_following(&template, config, after))
                }
            })
            .map(SharedField::name)
            .collect();
        if changed.is_empty() {
            return Ok(());
        }
        Err(KomaError::Validation(format!(
            "{} shares its {} with the other tasks of the synced template '{}'. Only the user can change shared fields, by opening the task in Koma and switching on Edit. What only concerns this task goes in its notes.",
            before.id,
            changed.join(" and "),
            template.name
        )))
    }

    /// Brings one synced task up to date with its template. The caller holds the I/O lock.
    fn refresh_synced_task(
        &self,
        project: &StoredProject,
        row: &StoredTask,
        template: &SyncedTemplate,
    ) -> KomaResult<()> {
        let mut task = row.task.clone();
        apply(template, &project.config, &mut task, false)?;
        self.save_synced_change(project, row, task)
    }

    fn save_synced_change(
        &self,
        project: &StoredProject,
        row: &StoredTask,
        mut task: Task,
    ) -> KomaResult<()> {
        if task == row.task {
            return Ok(());
        }
        if !task.task_type.eq_ignore_ascii_case(&row.task.task_type) {
            task.template = self.template_id_for_type(&project.config, &task.task_type)?;
        }
        task.updated_at = now_rfc3339();
        task.validate()?;
        self.persist_task_mutation(project, row, &task, row.status_group)
    }

    /// Refreshes a project's synced tasks after its name, types or labels may have changed.
    /// The caller holds the I/O lock.
    pub(crate) fn refresh_synced_tasks_in(&self, project: &StoredProject) -> KomaResult<()> {
        let templates = self.db().load_settings()?.synced_templates;
        if templates.is_empty() {
            return Ok(());
        }
        for row in self.db().list_project_tasks(&project.uid)? {
            if let Some(index) = row
                .task
                .synced
                .as_deref()
                .and_then(|id| find_index(&templates, id))
            {
                self.refresh_synced_task(project, &row, &templates[index])?;
            }
        }
        Ok(())
    }

    /// Fills in a synced task that moved to another project, which can't have one already.
    pub(crate) fn prepare_synced_move(
        &self,
        target: &StoredProject,
        task: &mut Task,
    ) -> KomaResult<()> {
        let Some(template) = self.synced_template_of(task)? else {
            return Ok(());
        };
        if let Some(existing) = self
            .tasks_following(&template.id)?
            .iter()
            .find(|row| row.project_uid == target.uid)
        {
            return Err(KomaError::Validation(format!(
                "{} already has a task from the synced template '{}' ({}). Unlink one of them first.",
                target.name, template.name, existing.task.id
            )));
        }
        apply(&template, &target.config, task, false)
    }

    /// Checks that each link can be made, and returns the existing task of those that name one.
    fn resolve_links(
        &self,
        template_id: &str,
        links: &[SyncedTaskLink],
    ) -> KomaResult<Vec<(StoredProject, Option<StoredTask>)>> {
        let following = if template_id.is_empty() {
            Vec::new()
        } else {
            self.tasks_following(template_id)?
        };
        let mut seen = HashSet::new();
        let mut resolved = Vec::new();
        for link in links {
            let project = self.require_project(&link.project_uid)?;
            if !seen.insert(project.uid.clone())
                || following.iter().any(|row| row.project_uid == project.uid)
            {
                return Err(KomaError::Validation(format!(
                    "{} can only have one task from this synced template",
                    project.name
                )));
            }
            let row = match &link.task_id {
                Some(task_id) => {
                    let row = self
                        .db()
                        .find_task_by_id_or_alias(task_id, Some(&project.uid))?
                        .ok_or_else(|| {
                            KomaError::NotFound(format!("Task '{task_id}' not found"))
                        })?;
                    if self.synced_template_of(&row.task)?.is_some() {
                        return Err(KomaError::Validation(format!(
                            "{} already follows a synced template",
                            row.task.id
                        )));
                    }
                    Some(row)
                }
                None => None,
            };
            resolved.push((project, row));
        }
        Ok(resolved)
    }

    /// What linking would change in each existing task named in `links`. Saves nothing.
    pub fn preview_synced_links(
        &self,
        template: &SyncedTemplate,
        links: &[SyncedTaskLink],
    ) -> KomaResult<Vec<SyncedLinkPreview>> {
        let mut previews = Vec::new();
        for (project, row) in self.resolve_links(template.id.trim(), links)? {
            let Some(row) = row else { continue };
            let before = &row.task;
            let mut after = before.clone();
            apply(template, &project.config, &mut after, false)?;
            let fields = [
                (
                    SharedField::Title,
                    before.title.clone(),
                    after.title.clone(),
                ),
                (
                    SharedField::Type,
                    before.task_type.clone(),
                    after.task_type.clone(),
                ),
                (
                    SharedField::Priority,
                    before.priority.to_string(),
                    after.priority.to_string(),
                ),
                (
                    SharedField::Labels,
                    before.labels.join(", "),
                    after.labels.join(", "),
                ),
            ];
            let same_labels = before.labels.iter().collect::<HashSet<_>>()
                == after.labels.iter().collect::<HashSet<_>>();
            previews.push(SyncedLinkPreview {
                project_uid: project.uid,
                project_name: project.name,
                task_id: before.id.clone(),
                changes: fields
                    .into_iter()
                    .filter(|(field, old, new)| {
                        old != new && !(*field == SharedField::Labels && same_labels)
                    })
                    .map(|(field, before, after)| SyncedFieldChange {
                        field,
                        before,
                        after,
                    })
                    .collect(),
                removed_text: lines_missing_from(&before.description, &after.description),
                added_text: lines_missing_from(&after.description, &before.description),
            });
        }
        Ok(previews)
    }

    /// Creates a synced template (empty ID) or saves one, updates every task that follows it, then
    /// creates or links the tasks of `links`. Tasks of the projects in `unlink` become normal ones.
    pub fn save_synced_template(
        &self,
        template: SyncedTemplate,
        links: Vec<SyncedTaskLink>,
        unlink: Vec<String>,
    ) -> KomaResult<SyncedTemplate> {
        let mut saved = template;
        saved.id = saved.id.trim().to_string();
        saved.name = saved.name.trim().to_string();
        saved.title = saved.title.trim().to_string();
        saved.labels = normalize_labels(saved.labels)
            .into_iter()
            .filter(|label| !is_own_label(label))
            .collect();
        saved.settle_ticks();
        if saved.name.is_empty() {
            return Err(KomaError::Validation(
                "Synced template name cannot be empty".to_string(),
            ));
        }
        if saved.title.is_empty() {
            return Err(KomaError::Validation(
                "Task title cannot be empty".to_string(),
            ));
        }
        validate_priority(saved.priority)?;
        {
            let _guard = self.lock_io()?;
            self.resolve_links(&saved.id, &links)?;
            let mut settings = self.db().load_settings()?;
            if saved.id.is_empty() {
                saved.id = self.new_synced_template_id(&saved.name, &settings)?;
                settings.synced_templates.push(saved.clone());
            } else {
                let index = find_index(&settings.synced_templates, &saved.id)
                    .ok_or_else(|| missing_template(&saved.id))?;
                saved.id = settings.synced_templates[index].id.clone();
                settings.synced_templates[index] = saved.clone();
            }
            self.db().save_settings(&settings)?;
            for row in self.tasks_following(&saved.id)? {
                let project = self.require_project(&row.project_uid)?;
                if unlink.contains(&row.project_uid) {
                    let mut task = row.task.clone();
                    detach(&mut task);
                    self.save_synced_change(&project, &row, task)?;
                } else {
                    self.refresh_synced_task(&project, &row, &saved)?;
                }
            }
        }
        for link in links {
            self.link_synced_task(&saved, link)?;
        }
        Ok(saved)
    }

    fn link_synced_task(&self, template: &SyncedTemplate, link: SyncedTaskLink) -> KomaResult<()> {
        let is_new = link.task_id.is_none();
        let task_id = match link.task_id {
            Some(id) => id,
            None => {
                let config = self.require_project(&link.project_uid)?.config;
                self.create_task(CreateTaskInput {
                    project_uid: link.project_uid.clone(),
                    title: fill(&template.title, &config.name),
                    description: Some(String::new()),
                    task_type: config
                        .has_type(&template.task_type)
                        .then(|| template.task_type.clone()),
                    labels: Some(Vec::new()),
                    ..Default::default()
                })?
                .task
                .id
            }
        };
        let _guard = self.lock_io()?;
        let project = self.require_project(&link.project_uid)?;
        let row = self
            .db()
            .find_task_by_id_or_alias(&task_id, Some(&project.uid))?
            .ok_or_else(|| KomaError::NotFound(format!("Task '{task_id}' not found")))?;
        let mut task = row.task.clone();
        task.synced = Some(template.id.clone());
        task.notes = clean_notes(link.notes);
        apply(template, &project.config, &mut task, is_new)?;
        self.save_synced_change(&project, &row, task)
    }

    /// Makes a synced task a normal one that keeps its current text.
    pub fn unlink_synced_task(
        &self,
        id_or_alias: &str,
        project_uid: Option<&str>,
    ) -> KomaResult<TaskRecord> {
        {
            let _guard = self.lock_io()?;
            let row = self
                .db()
                .find_task_by_id_or_alias(id_or_alias, project_uid)?
                .ok_or_else(|| KomaError::NotFound(format!("Task '{id_or_alias}' not found")))?;
            let project = self.require_project(&row.project_uid)?;
            let mut task = row.task.clone();
            detach(&mut task);
            self.save_synced_change(&project, &row, task)?;
        }
        self.get_task(id_or_alias, project_uid)
    }

    /// Deletes a synced template. Its tasks stay, as normal tasks with their current text.
    pub fn delete_synced_template(&self, template_id: &str) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let mut settings = self.db().load_settings()?;
        let index = find_index(&settings.synced_templates, template_id)
            .ok_or_else(|| missing_template(template_id))?;
        for row in self.tasks_following(template_id)? {
            let project = self.require_project(&row.project_uid)?;
            let mut task = row.task.clone();
            detach(&mut task);
            self.save_synced_change(&project, &row, task)?;
        }
        settings.synced_templates.remove(index);
        self.db().save_settings(&settings)
    }

    /// Follows a moved task's new ID in the templates, so their next save doesn't bring back the old.
    pub(crate) fn rewrite_synced_mentions(&self, old_id: &str, new_id: &str) -> KomaResult<()> {
        let mut settings = self.db().load_settings()?;
        let mut changed = false;
        for template in &mut settings.synced_templates {
            if extract_mentions(&template.description).is_empty() {
                continue;
            }
            let (description, rewritten) = rewrite_mentions(&template.description, old_id, new_id)?;
            if rewritten {
                template.description = description;
                changed = true;
            }
        }
        if changed {
            self.db().save_settings(&settings)?;
        }
        Ok(())
    }

    /// An ID no template has, nor any task that followed a template since lost.
    fn new_synced_template_id(&self, name: &str, settings: &AppSettings) -> KomaResult<String> {
        let taken: HashSet<String> = settings
            .synced_templates
            .iter()
            .map(|template| template.id.to_lowercase())
            .chain(
                self.db()
                    .list_all_tasks()?
                    .into_iter()
                    .filter_map(|row| row.task.synced)
                    .map(|id| id.to_lowercase()),
            )
            .collect();
        let base = slugify(name);
        let mut id = base.clone();
        let mut suffix = 2;
        while taken.contains(&id) {
            id = format!("{base}-{suffix}");
            suffix += 1;
        }
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{MoveTaskInput, TaskFilter, UpdateTaskInput};

    fn setup(dir: &TempDir) -> (Engine, String, String) {
        let engine = Engine::open_in_memory().unwrap();
        let mut uids = ["Kotodama", "Tsundoku"].into_iter().map(|name| {
            engine
                .init_project(&dir.path().join(name), name, &name[..4].to_uppercase())
                .unwrap()
                .uid
        });
        let (koto, tsun) = (uids.next().unwrap(), uids.next().unwrap());
        drop(uids);
        (engine, koto, tsun)
    }

    fn audit() -> SyncedTemplate {
        SyncedTemplate {
            id: String::new(),
            name: "Design Audit".to_string(),
            title: "Audit {project}".to_string(),
            description: "Check {project}.\n\n- Report only".to_string(),
            task_type: "chore".to_string(),
            priority: 7,
            labels: vec!["ongoing".to_string(), "unknown-label".to_string()],
            follow_defaults: true,
            shared: BTreeMap::new(),
        }
    }

    fn link(project_uid: &str) -> SyncedTaskLink {
        SyncedTaskLink {
            project_uid: project_uid.to_string(),
            ..Default::default()
        }
    }

    fn only_task(engine: &Engine, project_uid: &str) -> Task {
        let mut rows = engine.db().list_project_tasks(project_uid).unwrap();
        assert_eq!(rows.len(), 1);
        rows.remove(0).task
    }

    fn update(engine: &Engine, task: &Task, input: UpdateTaskInput) -> KomaResult<TaskRecord> {
        engine.update_task(&task.id, None, input)
    }

    #[test]
    fn tasks_are_created_filled_in_and_follow_their_template() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, tsun) = setup(&dir);
        let mut saved = engine
            .save_synced_template(audit(), vec![link(&koto), link(&tsun)], Vec::new())
            .unwrap();
        assert_eq!(saved.id, "design-audit");
        let task = only_task(&engine, &koto);
        assert_eq!(task.title, "Audit Kotodama");
        assert_eq!(task.description, "Check Kotodama.\n\n- Report only");
        assert_eq!((task.task_type.as_str(), task.priority), ("chore", 7));
        assert_eq!(
            task.labels,
            ["ongoing"],
            "labels the project lacks are left out"
        );

        saved.title = "Review {project}".to_string();
        saved.shared.insert(SharedField::Priority, false);
        saved.shared.insert(SharedField::Type, true);
        saved.priority = 2;
        let saved = engine
            .save_synced_template(saved, Vec::new(), Vec::new())
            .unwrap();
        assert_eq!(
            saved.shared,
            BTreeMap::from([(SharedField::Priority, false)]),
            "only ticks that differ from the standard set are stored"
        );
        let task = only_task(&engine, &tsun);
        assert_eq!(task.title, "Review Tsundoku");
        assert_eq!(task.priority, 7, "a field no longer shared keeps its value");
        assert!(
            engine
                .save_synced_template(saved, vec![link(&koto)], Vec::new())
                .is_err(),
            "a project has one task per template"
        );
    }

    #[test]
    fn shared_fields_are_refused_on_a_task_and_its_own_are_not() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, _) = setup(&dir);
        engine
            .save_synced_template(audit(), vec![link(&koto)], Vec::new())
            .unwrap();
        let task = only_task(&engine, &koto);
        let error = update(
            &engine,
            &task,
            UpdateTaskInput {
                title: Some("Mine".to_string()),
                add_labels: Some(vec!["quick-win".to_string()]),
                ..Default::default()
            },
        )
        .unwrap_err()
        .to_string();
        assert!(
            error.contains("title and labels") && error.contains("notes"),
            "{error}"
        );

        let updated = update(
            &engine,
            &task,
            UpdateTaskInput {
                title: Some(task.title.clone()),
                status: Some("parked".to_string()),
                add_labels: Some(vec!["later".to_string()]),
                notes: Some(Some("Only here: zebra".to_string())),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.task.labels, ["ongoing", "later"]);
        let found = engine
            .list_tasks(TaskFilter {
                search: Some("zebra".to_string()),
                include_archived: Some(true),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(found.len(), 1, "notes are searchable");

        let template = engine.get_settings().unwrap().synced_templates.remove(0);
        engine
            .save_synced_template(template, Vec::new(), Vec::new())
            .unwrap();
        assert_eq!(only_task(&engine, &koto).labels, ["ongoing", "later"]);
    }

    #[test]
    fn existing_tasks_are_previewed_linked_and_unlinked() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, tsun) = setup(&dir);
        let existing = engine
            .create_task(CreateTaskInput {
                project_uid: koto.clone(),
                title: "Audit Kotodama".to_string(),
                description: Some(
                    "Check Kotodama.\n\n- Report only\n\nIts own window.".to_string(),
                ),
                task_type: Some("chore".to_string()),
                priority: Some(7),
                ..Default::default()
            })
            .unwrap()
            .task;
        let mut to_link = link(&koto);
        to_link.task_id = Some(existing.id.clone());
        let preview = engine
            .preview_synced_links(&audit(), std::slice::from_ref(&to_link))
            .unwrap()
            .remove(0);
        assert_eq!(preview.removed_text, "Its own window.");
        assert_eq!(preview.added_text, "");
        assert_eq!(preview.changes.len(), 1);
        assert_eq!(preview.changes[0].field, SharedField::Labels);
        assert_eq!(
            only_task(&engine, &koto),
            existing,
            "a preview saves nothing"
        );

        to_link.notes = Some(preview.removed_text);
        let saved = engine
            .save_synced_template(audit(), vec![to_link, link(&tsun)], Vec::new())
            .unwrap();
        let linked = only_task(&engine, &koto);
        assert_eq!(linked.id, existing.id);
        assert_eq!(linked.notes.as_deref(), Some("Its own window."));

        let unlinked = engine.unlink_synced_task(&linked.id, Some(&koto)).unwrap();
        assert_eq!(unlinked.task.description, existing.description);
        assert_eq!((unlinked.task.synced, unlinked.task.notes), (None, None));

        engine.delete_synced_template(&saved.id).unwrap();
        let left = only_task(&engine, &tsun);
        assert_eq!((left.title.as_str(), left.synced), ("Audit Tsundoku", None));
        assert!(engine.get_settings().unwrap().synced_templates.is_empty());
    }

    #[test]
    fn a_rename_a_move_and_saved_settings_keep_tasks_in_step() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, tsun) = setup(&dir);
        let saved = engine
            .save_synced_template(audit(), vec![link(&koto)], Vec::new())
            .unwrap();
        let mut config = engine.require_project(&koto).unwrap().config;
        config.name = "Koto".to_string();
        engine.update_project_config(&koto, config).unwrap();
        let task = only_task(&engine, &koto);
        assert_eq!(task.title, "Audit Koto");

        let mut stale = engine.get_settings().unwrap();
        stale.synced_templates[0].title = "Old".to_string();
        engine.save_settings(&stale).unwrap();
        assert_eq!(
            engine.get_settings().unwrap().synced_templates[0].title,
            saved.title
        );

        let to_tsundoku = MoveTaskInput {
            task_id: task.id.clone(),
            target_project_uid: tsun.clone(),
            rewrite_mentions: true,
        };
        let moved = engine.move_task(to_tsundoku.clone()).unwrap();
        assert_eq!(moved.task.title, "Audit Tsundoku");
        engine
            .save_synced_template(saved, vec![link(&koto)], Vec::new())
            .unwrap();
        let again = MoveTaskInput {
            task_id: only_task(&engine, &koto).id,
            ..to_tsundoku
        };
        assert!(engine.move_task(again).is_err());
    }
}

//! Check templates: reusable checklists, for every project (`AppSettings`) or for one
//! (`ProjectConfig`). A check made from one keeps its ID and follows it: saving the template
//! rewrites the name and list of every check made from it. Recorded runs keep their own copy.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::checks::{Check, CheckSections, normalize_sections, slugify};
use crate::db::StoredProject;
use crate::engine::{Engine, now_rfc3339};
use crate::error::{KomaError, KomaResult};
use crate::model::{ProjectConfig, Template};

/// A reusable checklist. IDs are unique across the global templates and every project's own, so an
/// ID alone says which template a check follows.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckTemplate {
    /// Empty for a new template: Koma makes one from the name.
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub sections: CheckSections,
}

fn find_index(templates: &[CheckTemplate], id: &str) -> Option<usize> {
    templates
        .iter()
        .position(|template| template.id.eq_ignore_ascii_case(id.trim()))
}

/// Drops a deleted check template from the task templates that add it; true when one did.
fn forget_in_task_templates(templates: &mut [Template], id: &str) -> bool {
    let mut changed = false;
    for template in templates {
        let before = template.checks.len();
        template
            .checks
            .retain(|existing| !existing.eq_ignore_ascii_case(id));
        changed |= template.checks.len() != before;
    }
    changed
}

fn follows(check: &Check, template_id: &str) -> bool {
    check
        .template
        .as_deref()
        .is_some_and(|id| id.eq_ignore_ascii_case(template_id))
}

impl Engine {
    /// The global check templates, then the project's own.
    pub fn list_check_templates(
        &self,
        project_uid: Option<&str>,
    ) -> KomaResult<Vec<CheckTemplate>> {
        let mut templates = self.db().load_settings()?.check_templates;
        if let Some(uid) = project_uid {
            templates.extend(self.require_project(uid)?.config.check_templates);
        }
        Ok(templates)
    }

    /// The template `id` names, if the project can use it.
    pub(crate) fn find_check_template(
        &self,
        project_uid: &str,
        id: &str,
    ) -> KomaResult<Option<CheckTemplate>> {
        let mut templates = self.list_check_templates(Some(project_uid))?;
        Ok(find_index(&templates, id).map(|index| templates.swap_remove(index)))
    }

    /// How many checks follow each template, across all projects; unused ones are left out.
    pub fn check_template_usage(&self) -> KomaResult<BTreeMap<String, u32>> {
        self.check_template_usage_in(self.db().list_projects()?)
    }

    fn check_template_usage_in(
        &self,
        projects: Vec<StoredProject>,
    ) -> KomaResult<BTreeMap<String, u32>> {
        let mut usage = BTreeMap::new();
        for project in projects {
            for check in self.db().list_project_checks(&project.uid)? {
                if let Some(id) = check.template {
                    *usage.entry(id).or_insert(0) += 1;
                }
            }
        }
        Ok(usage)
    }

    /// Creates a check template (empty ID) or saves one, then updates the checks made from it.
    /// Without a project, the template is for all of them.
    pub fn save_check_template(
        &self,
        project_uid: Option<&str>,
        template: CheckTemplate,
    ) -> KomaResult<CheckTemplate> {
        let name = template.name.trim().to_string();
        if name.is_empty() {
            return Err(KomaError::Validation(
                "Check template name cannot be empty".to_string(),
            ));
        }
        let given_id = template.id.trim();
        let saved = CheckTemplate {
            id: if given_id.is_empty() {
                unused_id(&name, &self.taken_check_template_ids()?)
            } else {
                given_id.to_string()
            },
            name,
            sections: normalize_sections(template.sections)?,
        };
        let put = |templates: &mut Vec<CheckTemplate>| -> KomaResult<()> {
            match find_index(templates, &saved.id) {
                Some(index) => templates[index] = saved.clone(),
                None if given_id.is_empty() => templates.push(saved.clone()),
                None => {
                    return Err(KomaError::NotFound(format!(
                        "Check template '{given_id}' not found"
                    )));
                }
            }
            Ok(())
        };
        if let Some(uid) = project_uid {
            let mut config = self.require_project(uid)?.config;
            put(&mut config.check_templates)?;
            self.update_project_config(uid, config)?;
        } else {
            let mut settings = self.db().load_settings()?;
            put(&mut settings.check_templates)?;
            self.db().save_settings(&settings)?;
        }
        self.for_checks_following(project_uid, &saved.id, |check| {
            check.title = saved.name.clone();
            check.sections = Some(saved.sections.clone());
        })?;
        Ok(saved)
    }

    /// Deletes a check template. The checks made from it stay, as checks of their own.
    pub fn delete_check_template(
        &self,
        project_uid: Option<&str>,
        template_id: &str,
    ) -> KomaResult<()> {
        let missing = || KomaError::NotFound(format!("Check template '{template_id}' not found"));
        let id;
        if let Some(uid) = project_uid {
            let mut config = self.require_project(uid)?.config;
            let index = find_index(&config.check_templates, template_id).ok_or_else(missing)?;
            id = config.check_templates.remove(index).id;
            forget_in_task_templates(&mut config.templates, &id);
            self.update_project_config(uid, config)?;
        } else {
            let mut settings = self.db().load_settings()?;
            let index = find_index(&settings.check_templates, template_id).ok_or_else(missing)?;
            id = settings.check_templates.remove(index).id;
            forget_in_task_templates(&mut settings.global_templates, &id);
            self.db().save_settings(&settings)?;
            for project in self.db().list_projects_and_templates()? {
                let mut config = project.config;
                if forget_in_task_templates(&mut config.templates, &id) {
                    self.update_project_config(&project.uid, config)?;
                }
            }
        }
        self.for_checks_following(project_uid, &id, |check| check.template = None)
    }

    /// Applies `change` to every check made from the template, in one project or in all of them.
    fn for_checks_following(
        &self,
        project_uid: Option<&str>,
        template_id: &str,
        change: impl Fn(&mut Check),
    ) -> KomaResult<()> {
        let uids = match project_uid {
            Some(uid) => vec![self.require_project(uid)?.uid],
            None => self
                .db()
                .list_projects_and_templates()?
                .into_iter()
                .map(|project| project.uid)
                .collect(),
        };
        for uid in uids {
            for check in self.db().list_project_checks(&uid)? {
                if !follows(&check, template_id) {
                    continue;
                }
                let mut next = check.clone();
                change(&mut next);
                if next != check {
                    next.updated_at = now_rfc3339();
                    self.db().upsert_project_check(&uid, &next)?;
                }
            }
        }
        Ok(())
    }

    /// Gives a copied project's own check templates IDs of their own. Returns the new ID of each
    /// old one, for the checks copied with them.
    pub(crate) fn renew_check_template_ids(
        &self,
        config: &mut ProjectConfig,
    ) -> KomaResult<HashMap<String, String>> {
        let mut taken = self.taken_check_template_ids()?;
        let mut renewed = HashMap::new();
        for template in &mut config.check_templates {
            let id = unused_id(&template.name, &taken);
            taken.insert(id.clone());
            renewed.insert(template.id.to_lowercase(), id.clone());
            template.id = id;
        }
        for template in &mut config.templates {
            for check in &mut template.checks {
                if let Some(id) = renewed.get(&check.to_lowercase()) {
                    *check = id.clone();
                }
            }
        }
        Ok(renewed)
    }

    /// The ID of every template, in any project, in lowercase. IDs that checks or task templates
    /// still mention count too, so a new template never takes over what followed another one.
    fn taken_check_template_ids(&self) -> KomaResult<HashSet<String>> {
        let settings = self.db().load_settings()?;
        let projects = self.db().list_projects_and_templates()?;
        let mut taken: HashSet<String> = self
            .check_template_usage_in(projects.clone())?
            .into_keys()
            .collect();
        let mut add = |check_templates: Vec<CheckTemplate>, templates: Vec<Template>| {
            taken.extend(check_templates.into_iter().map(|template| template.id));
            taken.extend(templates.into_iter().flat_map(|template| template.checks));
        };
        add(settings.check_templates, settings.global_templates);
        for project in projects {
            add(project.config.check_templates, project.config.templates);
        }
        Ok(taken.iter().map(|id| id.to_lowercase()).collect())
    }
}

/// An ID made from `name` that isn't `taken`.
fn unused_id(name: &str, taken: &HashSet<String>) -> String {
    let base = slugify(name);
    let mut id = base.clone();
    let mut suffix = 2;
    while taken.contains(&id) {
        id = format!("{base}-{suffix}");
        suffix += 1;
    }
    id
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::checks::{
        CheckGroup, CheckItem, CheckResult, CreateCheckInput, RecordRunInput, UpdateCheckInput,
    };
    use crate::model::{AuthorType, CreateTaskInput, TaskRecord};

    fn list_of(texts: &[&str]) -> CheckSections {
        CheckSections {
            main: vec![CheckGroup {
                header: None,
                items: texts
                    .iter()
                    .map(|text| CheckItem {
                        id: String::new(),
                        text: text.to_string(),
                        expected: None,
                    })
                    .collect(),
            }],
            sub: Vec::new(),
        }
    }

    fn template(name: &str, texts: &[&str]) -> CheckTemplate {
        CheckTemplate {
            id: String::new(),
            name: name.to_string(),
            sections: list_of(texts),
        }
    }

    fn from_template(id: &str, task: &TaskRecord) -> CreateCheckInput {
        CreateCheckInput {
            template: Some(id.to_string()),
            tasks: Some(vec![task.task.id.clone()]),
            ..Default::default()
        }
    }

    fn setup(dir: &TempDir) -> (Engine, String, String) {
        let engine = Engine::open_in_memory().unwrap();
        let koto = engine
            .init_project(&dir.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap();
        let tsun = engine
            .init_project(&dir.path().join("Tsundoku"), "Tsundoku", "TSUN")
            .unwrap();
        (engine, koto.uid, tsun.uid)
    }

    fn new_task(engine: &Engine, project_uid: &str) -> TaskRecord {
        engine
            .create_task(CreateTaskInput {
                project_uid: project_uid.to_string(),
                title: "Audit".to_string(),
                ..Default::default()
            })
            .unwrap()
    }

    #[test]
    fn checks_follow_their_template_and_past_runs_keep_their_list() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, tsun) = setup(&dir);
        let saved = engine
            .save_check_template(None, template("After an Audit Pass", &["Open every view"]))
            .unwrap();
        assert_eq!(saved.id, "after-an-audit-pass");

        for uid in [&koto, &tsun] {
            let task = new_task(&engine, uid);
            let check = engine
                .create_check(uid, from_template(&saved.id, &task))
                .unwrap();
            assert_eq!(check.title, "After an Audit Pass");
            assert_eq!(check.template.as_deref(), Some("after-an-audit-pass"));
            assert!(
                engine
                    .create_check(uid, from_template(&saved.id, &task))
                    .is_err(),
                "a task has one check per template"
            );
        }
        assert_eq!(engine.check_template_usage().unwrap()[&saved.id], 2);
        let check_id = engine.list_checks(&koto).unwrap()[0].check.id.clone();
        engine
            .record_check_run(
                &koto,
                &check_id,
                RecordRunInput {
                    result: CheckResult::Passed,
                    evidence: String::new(),
                    author: String::new(),
                    author_type: AuthorType::Human,
                    item_results: None,
                    quick_validated: None,
                    send_back_tasks: None,
                },
            )
            .unwrap();

        engine
            .save_check_template(
                None,
                CheckTemplate {
                    name: "After an Audit".to_string(),
                    sections: list_of(&["Open every view", "Log new gaps"]),
                    ..saved.clone()
                },
            )
            .unwrap();
        for uid in [&koto, &tsun] {
            let check = engine.list_checks(uid).unwrap()[0].check.clone();
            assert_eq!(check.title, "After an Audit");
            assert_eq!(check.sections.unwrap().main[0].items.len(), 2);
        }
        let run = engine.list_checks(&koto).unwrap()[0].last_run.clone();
        assert_eq!(run.unwrap().item_results.len(), 1);
    }

    #[test]
    fn a_check_made_from_a_template_changes_only_once_unlinked() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, _) = setup(&dir);
        let saved = engine
            .save_check_template(Some(&koto), template("Before a Release", &["Install it"]))
            .unwrap();
        let task = new_task(&engine, &koto);
        let check = engine
            .create_check(&koto, from_template(&saved.id, &task))
            .unwrap();
        let change = UpdateCheckInput {
            title: Some("Mine".to_string()),
            ..Default::default()
        };
        let error = engine
            .update_check(&koto, &check.id, change.clone())
            .unwrap_err();
        assert!(error.to_string().contains("Before a Release"), "{error}");

        let unlinked = engine
            .update_check(
                &koto,
                &check.id,
                UpdateCheckInput {
                    unlink_template: Some(true),
                    ..change
                },
            )
            .unwrap();
        assert_eq!((unlinked.title.as_str(), unlinked.template), ("Mine", None));
    }

    #[test]
    fn a_project_template_is_only_for_its_project_and_ids_never_clash() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, tsun) = setup(&dir);
        let own = engine
            .save_check_template(Some(&koto), template("After a Pass", &["Look"]))
            .unwrap();
        let global = engine
            .save_check_template(None, template("After a Pass", &["Look"]))
            .unwrap();
        assert_eq!(global.id, "after-a-pass-2");
        assert_eq!(engine.list_check_templates(Some(&koto)).unwrap().len(), 2);
        assert_eq!(engine.list_check_templates(Some(&tsun)).unwrap().len(), 1);
        let task = new_task(&engine, &tsun);
        assert!(
            engine
                .create_check(&tsun, from_template(&own.id, &task))
                .is_err()
        );
    }

    #[test]
    fn task_templates_add_their_checks_until_the_check_template_is_deleted() {
        let dir = TempDir::new().unwrap();
        let (engine, koto, _) = setup(&dir);
        let saved = engine
            .save_check_template(None, template("After a Pass", &["Look"]))
            .unwrap();
        engine
            .upsert_project_template(
                &koto,
                Template {
                    id: "audit".to_string(),
                    name: "Audit".to_string(),
                    checks: vec![saved.id.clone(), "gone".to_string()],
                    ..Default::default()
                },
            )
            .unwrap();
        let create = || {
            engine
                .create_task(CreateTaskInput {
                    project_uid: koto.clone(),
                    title: "Audit".to_string(),
                    template_id: Some("audit".to_string()),
                    ..Default::default()
                })
                .unwrap()
        };
        let first = create();
        let second = create();
        let checks = engine.task_checks(&first).unwrap();
        assert_eq!(checks.len(), 1);
        assert_ne!(
            checks[0].check_id,
            engine.task_checks(&second).unwrap()[0].check_id
        );

        engine.delete_check_template(None, &saved.id).unwrap();
        let kept = engine.task_checks(&first).unwrap();
        assert_eq!(kept.len(), 1);
        assert!(
            engine
                .list_checks(&koto)
                .unwrap()
                .iter()
                .all(|summary| summary.check.template.is_none())
        );
        assert_eq!(
            engine
                .list_templates(Some(&koto))
                .unwrap()
                .last()
                .unwrap()
                .checks,
            vec!["gone".to_string()]
        );
        assert!(engine.task_checks(&create()).unwrap().is_empty());
    }
}

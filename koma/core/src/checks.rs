//! Manual checks library: repeatable checks that need a person or a real environment, one JSON
//! file per check under `.tasks/checks/`, with their run history. Tasks link to the checks they
//! need before Done; a check is outstanding for a task until a human Passed run is recorded after
//! the task entered Review.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::engine::{Engine, now_rfc3339, resolve_status_def, stamp_review_entry};
use crate::error::{KomaError, KomaResult};
use crate::files::TASKS_DIR_NAME;
use crate::id::normalize_lookup_key;
use crate::model::{
    AuthorType, Comment, LABEL_AGENT_READY, StatusGroup, TaskRecord, new_task_defaults,
};

/// Folder under `.tasks/` holding one JSON file per check.
pub const CHECKS_DIR_NAME: &str = "checks";
pub const CHECK_SCHEMA_VERSION: u32 = 1;

/// Outcome of one run of a check.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CheckResult {
    Passed,
    Failed,
    Partial,
}

/// One run of a check: who ran it, the result and the evidence.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckRun {
    pub id: String,
    pub result: CheckResult,
    #[serde(default)]
    pub evidence: String,
    pub author: String,
    pub author_type: AuthorType,
    pub ran_at: String,
}

/// A repeatable manual check stored at `.tasks/checks/<id>.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Check {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    /// What to do, in Markdown.
    #[serde(default)]
    pub steps: String,
    /// What should happen.
    #[serde(default)]
    pub expected: String,
    /// Task IDs that need this check before Done.
    #[serde(default)]
    pub tasks: Vec<String>,
    /// Runs, oldest first.
    #[serde(default)]
    pub runs: Vec<CheckRun>,
    pub created_at: String,
    pub updated_at: String,
}

/// A check with its latest runs and the linked tasks still waiting on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckSummary {
    pub check: Check,
    pub last_run: Option<CheckRun>,
    /// Linked tasks in Review for which this check has no human Passed run since they entered it.
    pub outstanding_for: Vec<String>,
}

/// A task's view of one linked check.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskCheckStatus {
    pub check_id: String,
    pub title: String,
    pub last_run: Option<CheckRun>,
    pub outstanding: bool,
}

/// Outstanding check across projects, for the Command Center's Needs Testing bucket.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct OutstandingCheck {
    pub project_uid: String,
    pub project_name: String,
    pub check_id: String,
    pub title: String,
    pub task_ids: Vec<String>,
    pub last_run: Option<CheckRun>,
}

/// Fields for a new check.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CreateCheckInput {
    pub title: String,
    #[serde(default)]
    #[ts(optional)]
    pub steps: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub expected: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub tasks: Option<Vec<String>>,
}

/// Partial update of a check's text; omitted fields stay.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpdateCheckInput {
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub steps: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub expected: Option<String>,
}

/// A run to record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RecordRunInput {
    pub result: CheckResult,
    #[serde(default)]
    pub evidence: String,
    pub author: String,
    pub author_type: AuthorType,
    /// Optional task IDs to send back to the project's New Task Status atomically with this run
    /// (stripping `agent-ready` and appending a Sent Back by Check comment).
    #[serde(default)]
    #[ts(optional)]
    pub send_back_tasks: Option<Vec<String>>,
}

/// Result of importing a TESTING.md table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportChecksResult {
    pub created: Vec<String>,
    pub skipped: Vec<String>,
}

fn checks_dir(project_root: &Path) -> PathBuf {
    project_root.join(TASKS_DIR_NAME).join(CHECKS_DIR_NAME)
}

fn check_path(project_root: &Path, id: &str) -> PathBuf {
    checks_dir(project_root).join(format!("{id}.json"))
}

fn slugify(title: &str) -> String {
    let mut out = String::new();
    for ch in title.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-').to_string();
    let out: String = out.chars().take(60).collect();
    if out.is_empty() {
        "check".to_string()
    } else {
        out.trim_end_matches('-').to_string()
    }
}

fn same_id(a: &str, b: &str) -> bool {
    match (normalize_lookup_key(a), normalize_lookup_key(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => a.eq_ignore_ascii_case(b),
    }
}

/// Reads every check in a project, sorted by title. Unreadable files are skipped.
pub fn read_checks(project_root: &Path) -> Vec<Check> {
    let Ok(entries) = fs::read_dir(checks_dir(project_root)) else {
        return Vec::new();
    };
    let mut checks: Vec<Check> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|ext| ext == "json"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|text| serde_json::from_str(&text).ok())
        .collect();
    checks.sort_by_key(|c| c.title.to_lowercase());
    checks
}

fn write_check(project_root: &Path, check: &Check) -> KomaResult<()> {
    fs::create_dir_all(checks_dir(project_root))?;
    let mut text = serde_json::to_string_pretty(check)?;
    text.push('\n');
    fs::write(check_path(project_root, &check.id), text)?;
    Ok(())
}

/// Whether a human Passed run happened after `since` (or ever, when `since` is unknown).
fn human_passed_since(check: &Check, since: Option<&str>) -> bool {
    check.runs.iter().any(|run| {
        run.author_type == AuthorType::Human
            && run.result == CheckResult::Passed
            && since.is_none_or(|s| run.ran_at.as_str() >= s)
    })
}

impl Engine {
    fn project_root(&self, project_uid: &str) -> KomaResult<PathBuf> {
        Ok(PathBuf::from(self.require_project(project_uid)?.path))
    }

    fn load_check(&self, project_uid: &str, check_id: &str) -> KomaResult<(PathBuf, Check)> {
        let root = self.project_root(project_uid)?;
        let check = read_checks(&root)
            .into_iter()
            .find(|c| c.id.eq_ignore_ascii_case(check_id.trim()))
            .ok_or_else(|| KomaError::NotFound(format!("Check '{check_id}' not found")))?;
        Ok((root, check))
    }

    /// Open tasks of the project by lookup key, with their status group and Review entry time.
    fn open_task_states(
        &self,
        project_uid: &str,
    ) -> KomaResult<HashMap<String, (StatusGroup, Option<String>)>> {
        let mut states = HashMap::new();
        for row in self.db().list_project_tasks(project_uid)? {
            let state = (row.status_group, row.task.review_since.clone());
            if let Ok(key) = normalize_lookup_key(&row.task.id) {
                states.insert(key, state.clone());
            }
            for alias in &row.task.aliases {
                if let Ok(key) = normalize_lookup_key(alias) {
                    states.insert(key, state.clone());
                }
            }
        }
        Ok(states)
    }

    fn outstanding_tasks(
        check: &Check,
        states: &HashMap<String, (StatusGroup, Option<String>)>,
    ) -> Vec<String> {
        check
            .tasks
            .iter()
            .filter(|id| {
                let Some((group, since)) =
                    normalize_lookup_key(id).ok().and_then(|k| states.get(&k))
                else {
                    return false;
                };
                *group == StatusGroup::Review && !human_passed_since(check, since.as_deref())
            })
            .cloned()
            .collect()
    }

    /// The project's checks with their last run and the tasks still waiting on them.
    pub fn list_checks(&self, project_uid: &str) -> KomaResult<Vec<CheckSummary>> {
        let root = self.project_root(project_uid)?;
        let states = self.open_task_states(project_uid)?;
        Ok(read_checks(&root)
            .into_iter()
            .map(|check| CheckSummary {
                last_run: check.runs.last().cloned(),
                outstanding_for: Self::outstanding_tasks(&check, &states),
                check,
            })
            .collect())
    }

    /// Outstanding checks in every project (Needs Testing).
    pub fn outstanding_checks(&self) -> KomaResult<Vec<OutstandingCheck>> {
        let mut out = Vec::new();
        for project in self.list_projects_summary()? {
            for summary in self.list_checks(&project.uid)? {
                if !summary.outstanding_for.is_empty() {
                    out.push(OutstandingCheck {
                        project_uid: project.uid.clone(),
                        project_name: project.name.clone(),
                        check_id: summary.check.id.clone(),
                        title: summary.check.title.clone(),
                        task_ids: summary.outstanding_for,
                        last_run: summary.last_run,
                    });
                }
            }
        }
        Ok(out)
    }

    /// The checks linked to one task, with whether each is still outstanding for it.
    pub fn task_checks(&self, record: &TaskRecord) -> KomaResult<Vec<TaskCheckStatus>> {
        let root = self.project_root(&record.project_uid)?;
        let ids: Vec<&String> = std::iter::once(&record.task.id)
            .chain(&record.task.aliases)
            .collect();
        let is_done = record.status_group == StatusGroup::Done;
        Ok(read_checks(&root)
            .into_iter()
            .filter(|check| {
                check
                    .tasks
                    .iter()
                    .any(|t| ids.iter().any(|id| same_id(t, id)))
            })
            .map(|check| TaskCheckStatus {
                check_id: check.id.clone(),
                title: check.title.clone(),
                last_run: check.runs.last().cloned(),
                outstanding: !is_done
                    && !human_passed_since(&check, record.task.review_since.as_deref()),
            })
            .collect())
    }

    /// Creates a check (ID from its title, made unique) and links any given tasks.
    pub fn create_check(&self, project_uid: &str, input: CreateCheckInput) -> KomaResult<Check> {
        let root = self.project_root(project_uid)?;
        let title = input.title.trim().to_string();
        if title.is_empty() {
            return Err(KomaError::Validation(
                "Check title cannot be empty".to_string(),
            ));
        }
        let taken: HashSet<String> = read_checks(&root).into_iter().map(|c| c.id).collect();
        let base = slugify(&title);
        let mut id = base.clone();
        let mut n = 2;
        while taken.contains(&id) {
            id = format!("{base}-{n}");
            n += 1;
        }
        let now = now_rfc3339();
        let mut tasks = Vec::new();
        for task_id in input.tasks.unwrap_or_default() {
            let record = self.get_task(&task_id, Some(project_uid))?;
            if !tasks.iter().any(|t: &String| same_id(t, &record.task.id)) {
                tasks.push(record.task.id);
            }
        }
        let check = Check {
            schema_version: CHECK_SCHEMA_VERSION,
            id,
            title,
            steps: input.steps.unwrap_or_default(),
            expected: input.expected.unwrap_or_default(),
            tasks,
            runs: Vec::new(),
            created_at: now.clone(),
            updated_at: now,
        };
        write_check(&root, &check)?;
        Ok(check)
    }

    pub fn update_check(
        &self,
        project_uid: &str,
        check_id: &str,
        input: UpdateCheckInput,
    ) -> KomaResult<Check> {
        let (root, mut check) = self.load_check(project_uid, check_id)?;
        if let Some(title) = input
            .title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
        {
            check.title = title;
        }
        if let Some(steps) = input.steps {
            check.steps = steps;
        }
        if let Some(expected) = input.expected {
            check.expected = expected;
        }
        check.updated_at = now_rfc3339();
        write_check(&root, &check)?;
        Ok(check)
    }

    pub fn delete_check(&self, project_uid: &str, check_id: &str) -> KomaResult<()> {
        let (root, check) = self.load_check(project_uid, check_id)?;
        fs::remove_file(check_path(&root, &check.id))?;
        Ok(())
    }

    /// Links or unlinks a task (in the same project) to a check.
    pub fn link_check(
        &self,
        project_uid: &str,
        check_id: &str,
        task_id: &str,
        linked: bool,
    ) -> KomaResult<Check> {
        let (root, mut check) = self.load_check(project_uid, check_id)?;
        let record = self.get_task(task_id, Some(project_uid))?;
        check.tasks.retain(|t| !same_id(t, &record.task.id));
        if linked {
            check.tasks.push(record.task.id);
        }
        check.updated_at = now_rfc3339();
        write_check(&root, &check)?;
        Ok(check)
    }

    /// Records a run. Agent runs are kept as evidence; only human Passed runs clear a check.
    /// When `send_back_tasks` is set, atomically sends each listed task back to the project's New
    /// Task Status, strips `agent-ready`, and logs a **Sent Back by Check:** comment.
    pub fn record_check_run(
        &self,
        project_uid: &str,
        check_id: &str,
        input: RecordRunInput,
    ) -> KomaResult<Check> {
        let (root, mut check) = self.load_check(project_uid, check_id)?;
        let author = input.author.trim();
        let resolved_author = if author.is_empty() {
            match input.author_type {
                AuthorType::Human => "Human".to_string(),
                AuthorType::Agent => "Agent".to_string(),
            }
        } else {
            author.to_string()
        };
        let evidence = input.evidence.trim().to_string();
        let now = now_rfc3339();
        check.runs.push(CheckRun {
            id: Uuid::new_v4().to_string(),
            result: input.result,
            evidence: evidence.clone(),
            author: resolved_author.clone(),
            author_type: input.author_type,
            ran_at: now.clone(),
        });
        check.updated_at = now;
        write_check(&root, &check)?;
        if let Some(task_ids) = input.send_back_tasks.as_deref()
            && !task_ids.is_empty()
        {
            self.send_back_tasks_from_check(
                project_uid,
                &check,
                &input,
                &resolved_author,
                task_ids,
            )?;
        }
        Ok(check)
    }

    fn send_back_tasks_from_check(
        &self,
        project_uid: &str,
        check: &Check,
        input: &RecordRunInput,
        author: &str,
        task_ids: &[String],
    ) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let project = self.require_project(project_uid)?;
        let settings = self.db.load_settings()?;
        let (default_status, _) = new_task_defaults(&project.config, &settings);
        let (resolved_status, resolved_group) =
            resolve_status_def(&project.config, &default_status)?;

        let result_label = match input.result {
            CheckResult::Passed => "Passed",
            CheckResult::Partial => "Partial",
            CheckResult::Failed => "Failed",
        };
        let lead = format!("**Sent Back by Check:** {} ({result_label})", check.title);
        let evidence = input.evidence.trim();
        let comment_body = if evidence.is_empty() {
            lead
        } else {
            format!("{lead}\n\n{evidence}")
        };
        let comment_author =
            if author.eq_ignore_ascii_case("human") && input.author_type == AuthorType::Human {
                "human".to_string()
            } else {
                author.to_string()
            };

        let mut seen: Vec<String> = Vec::new();
        for task_id in task_ids {
            let trimmed = task_id.trim();
            if trimmed.is_empty()
                || seen
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(trimmed))
            {
                continue;
            }
            seen.push(trimmed.to_string());

            let row = self
                .db
                .find_task_by_id_or_alias(trimmed, Some(project_uid))?
                .ok_or_else(|| KomaError::NotFound(format!("Task '{trimmed}' not found")))?;
            let now = now_rfc3339();
            let mut task = row.task.clone();
            task.status = resolved_status.clone();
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
            task.labels
                .retain(|label| !label.eq_ignore_ascii_case(LABEL_AGENT_READY));
            task.comments.push(Comment {
                id: Uuid::new_v4().to_string(),
                author: comment_author.clone(),
                author_type: input.author_type,
                body: comment_body.clone(),
                created_at: now.clone(),
                updated_at: now.clone(),
                github_comment_id: None,
            });
            task.updated_at = now;
            task.validate()?;
            self.persist_task_mutation(&project, &row, &task, resolved_group)?;
        }
        Ok(())
    }

    /// One-time import of a TESTING.md "Pending Checks" table (`| Version | Area | Steps and
    /// Expected Result | Status |`). Each row becomes a check whose status text is kept as an
    /// agent run; rows are linked to the tasks named in that version's CHANGELOG.md section.
    pub fn import_testing_md(&self, project_uid: &str) -> KomaResult<ImportChecksResult> {
        let root = self.project_root(project_uid)?;
        let testing = fs::read_to_string(root.join("TESTING.md"))
            .map_err(|_| KomaError::NotFound("No TESTING.md in this project".to_string()))?;
        let changelog = fs::read_to_string(root.join("CHANGELOG.md")).unwrap_or_default();
        let prefix = self.require_project(project_uid)?.prefix;
        let existing: HashSet<String> = read_checks(&root)
            .into_iter()
            .map(|c| c.title.to_lowercase())
            .collect();
        let mut result = ImportChecksResult {
            created: Vec::new(),
            skipped: Vec::new(),
        };
        for line in testing.lines() {
            let cells: Vec<&str> = line
                .trim()
                .trim_matches('|')
                .split('|')
                .map(str::trim)
                .collect();
            if cells.len() < 4
                || cells[0].eq_ignore_ascii_case("version")
                || cells[0].starts_with("---")
            {
                continue;
            }
            let (version, area, steps, status) = (cells[0], cells[1], cells[2], cells[3]);
            if area.is_empty() || existing.contains(&area.to_lowercase()) {
                result.skipped.push(area.to_string());
                continue;
            }
            let tasks: Vec<String> = changelog_task_ids(&changelog, version, &prefix)
                .into_iter()
                .filter(|id| self.get_task(id, Some(project_uid)).is_ok())
                .collect();
            let check = self.create_check(
                project_uid,
                CreateCheckInput {
                    title: area.to_string(),
                    steps: Some(steps.to_string()),
                    expected: None,
                    tasks: Some(tasks),
                },
            )?;
            if !status.is_empty() {
                let result_kind = if status.to_lowercase().contains("pending") {
                    CheckResult::Partial
                } else {
                    CheckResult::Passed
                };
                self.record_check_run(
                    project_uid,
                    &check.id,
                    RecordRunInput {
                        result: result_kind,
                        evidence: format!("Imported from TESTING.md ({version}): {status}"),
                        author: "TESTING.md".to_string(),
                        author_type: AuthorType::Agent,
                        send_back_tasks: None,
                    },
                )?;
            }
            result.created.push(check.id);
        }
        Ok(result)
    }
}

/// Task IDs (`- KOMA-012.` style) listed under `## <version>` in a changelog.
fn changelog_task_ids(changelog: &str, version: &str, prefix: &str) -> Vec<String> {
    let heading = format!("## {version} ");
    let mut inside = false;
    let mut ids = Vec::new();
    for line in changelog.lines() {
        if line.starts_with("## ") {
            inside = line.starts_with(&heading) || line.trim() == format!("## {version}");
            continue;
        }
        if inside
            && let Some(rest) = line.trim_start().strip_prefix("- ")
            && rest.len() > prefix.len()
            && rest[..prefix.len()].eq_ignore_ascii_case(prefix)
        {
            let id: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-')
                .collect();
            if normalize_lookup_key(&id).is_ok() {
                ids.push(id);
            }
        }
    }
    ids
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::model::{CreateTaskInput, UpdateTaskInput};

    #[test]
    fn checks_are_outstanding_until_a_human_passes_them_after_review() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Tsundoku");
        let engine = Engine::open_in_memory().unwrap();
        let tsun = engine.init_project(&root, "Tsundoku", "TSUN").unwrap();
        let task = engine
            .create_task(CreateTaskInput {
                project_uid: tsun.uid.clone(),
                title: "Browser drop".to_string(),
                ..Default::default()
            })
            .unwrap();
        let check = engine
            .create_check(
                &tsun.uid,
                CreateCheckInput {
                    title: "Drag a link from Firefox".to_string(),
                    steps: Some("Drag a link onto the window.".to_string()),
                    tasks: Some(vec![task.task.id.clone()]),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(check.id, "drag-a-link-from-firefox");
        assert!(
            root.join(".tasks/checks/drag-a-link-from-firefox.json")
                .is_file()
        );

        // Not outstanding while the task is still pending.
        assert!(
            engine.list_checks(&tsun.uid).unwrap()[0]
                .outstanding_for
                .is_empty()
        );
        let reviewed = engine
            .update_task(
                &task.task.id,
                None,
                UpdateTaskInput {
                    status: Some("review".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(reviewed.task.review_since.is_some());
        assert_eq!(
            engine.list_checks(&tsun.uid).unwrap()[0].outstanding_for,
            vec![task.task.id.clone()]
        );

        // An agent run is evidence only.
        engine
            .record_check_run(
                &tsun.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Passed,
                    evidence: "Synthetic drop passed".to_string(),
                    author: "Claude".to_string(),
                    author_type: AuthorType::Agent,
                    send_back_tasks: None,
                },
            )
            .unwrap();
        assert!(engine.task_checks(&reviewed).unwrap()[0].outstanding);
        assert_eq!(engine.outstanding_checks().unwrap().len(), 1);

        engine
            .record_check_run(
                &tsun.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Passed,
                    evidence: "Firefox, Chrome and Edge".to_string(),
                    author: String::new(),
                    author_type: AuthorType::Human,
                    send_back_tasks: None,
                },
            )
            .unwrap();
        assert!(!engine.task_checks(&reviewed).unwrap()[0].outstanding);
        assert!(engine.outstanding_checks().unwrap().is_empty());

        let unlinked = engine
            .link_check(&tsun.uid, &check.id, &task.task.id, false)
            .unwrap();
        assert!(unlinked.tasks.is_empty());
        engine.delete_check(&tsun.uid, &check.id).unwrap();
        assert!(engine.list_checks(&tsun.uid).unwrap().is_empty());
    }

    #[test]
    fn testing_md_rows_import_as_checks_linked_through_the_changelog() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Koma");
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine.init_project(&root, "Koma", "KOMA").unwrap();
        let task = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Resize columns".to_string(),
                ..Default::default()
            })
            .unwrap();
        fs::write(
            root.join("CHANGELOG.md"),
            format!(
                "# Changelog\n\n## 0.1.28 - 2026-12-05\n\n### Added\n\n- {}. Resize.\n",
                task.task.id
            ),
        )
        .unwrap();
        fs::write(
            root.join("TESTING.md"),
            "| Version | Area | Steps and Expected Result | Status |\n| --- | --- | --- | --- |\n| 0.1.28 | Resize Columns | Drag an edge. It widens. | Passed in the browser preview. Windows app check pending. |\n",
        )
        .unwrap();
        let imported = engine.import_testing_md(&koma.uid).unwrap();
        assert_eq!(imported.created, vec!["resize-columns".to_string()]);
        let checks = engine.list_checks(&koma.uid).unwrap();
        assert_eq!(checks[0].check.tasks, vec![task.task.id.clone()]);
        assert_eq!(checks[0].check.runs[0].result, CheckResult::Partial);
        assert_eq!(checks[0].check.runs[0].author_type, AuthorType::Agent);
        // Importing again skips existing checks.
        assert_eq!(
            engine.import_testing_md(&koma.uid).unwrap().skipped.len(),
            1
        );
    }

    #[test]
    fn sending_back_a_task_from_a_check_strips_agent_ready_and_logs_comment() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Koma");
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine.init_project(&root, "Koma", "KOMA").unwrap();

        let with_label = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Verify tray restore".to_string(),
                status: Some("review".to_string()),
                labels: Some(vec!["agent-ready".to_string(), "quick-win".to_string()]),
                ..Default::default()
            })
            .unwrap();
        let without_label = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Verify tray menu".to_string(),
                status: Some("review".to_string()),
                labels: Some(vec!["quick-win".to_string()]),
                ..Default::default()
            })
            .unwrap();

        let check = engine
            .create_check(
                &koma.uid,
                CreateCheckInput {
                    title: "Tray Restore Check".to_string(),
                    tasks: Some(vec![
                        with_label.task.id.clone(),
                        without_label.task.id.clone(),
                    ]),
                    ..Default::default()
                },
            )
            .unwrap();

        // Recording a run without send_back_tasks leaves status and agent-ready intact.
        engine
            .record_check_run(
                &koma.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Failed,
                    evidence: "Agent check only".to_string(),
                    author: "Gemini".to_string(),
                    author_type: AuthorType::Agent,
                    send_back_tasks: None,
                },
            )
            .unwrap();
        let untouched = engine
            .get_task(&with_label.task.id, Some(&koma.uid))
            .unwrap();
        assert_eq!(untouched.task.status, "review");
        assert!(untouched.task.labels.contains(&"agent-ready".to_string()));

        // Failed and Partial send-backs move to pending, strip agent-ready, keep other labels, and comment.
        engine
            .record_check_run(
                &koma.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Partial,
                    evidence: "Needs another design pass".to_string(),
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    send_back_tasks: Some(vec![
                        with_label.task.id.clone(),
                        without_label.task.id.clone(),
                    ]),
                },
            )
            .unwrap();

        for id in [&with_label.task.id, &without_label.task.id] {
            let fetched = engine.get_task(id, Some(&koma.uid)).unwrap();
            assert_eq!(fetched.task.status, "pending");
            assert_eq!(fetched.task.labels, vec!["quick-win".to_string()]);
            assert_eq!(
                fetched.task.comments.last().unwrap().body,
                "**Sent Back by Check:** Tray Restore Check (Partial)\n\nNeeds another design pass"
            );
            let (on_disk, _) =
                crate::files::read_task_file(&root.join(".tasks").join(format!("{id}.json")))
                    .unwrap();
            assert_eq!(on_disk.status, "pending");
            assert_eq!(on_disk.labels, vec!["quick-win".to_string()]);
        }
    }
}

//! Compact replies for agents. An agent re-reads every reply on each later request, so a write
//! confirms what changed instead of sending the whole record back; `koma_get_task` and the check
//! tools return full records when asked.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::checks::{
    Check, CheckGroup, CheckItemStatus, CheckResult, CheckRun, CheckSections, CheckSummary,
};
use crate::error::KomaResult;
use crate::model::{AuthorType, ResolvedTaskFile, StatusGroup, Task, TaskRecord};
use crate::releases::{ReleaseKind, ReleaseRecord, ReleaseStatus, ReleaseWorkspace};
use crate::similar::{DuplicatePair, SimilarTask};

/// How many suspected duplicate pairs a scan returns unless a limit is passed.
pub const DEFAULT_DUPLICATE_LIMIT: usize = 20;

/// Task fields a caller clears by passing `null`; for any other field `null` means "not passed".
const CLEARABLE_TASK_FIELDS: [&str; 5] = [
    "parent",
    "effort",
    "subproject",
    "changelog_entry",
    "changelog_icon",
];

/// An open or done task that looks like the one just created.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpSimilarTask {
    pub id: String,
    pub title: String,
    pub project_name: String,
    pub status: String,
    pub status_group: StatusGroup,
    pub score: f64,
}

impl From<SimilarTask> for McpSimilarTask {
    fn from(similar: SimilarTask) -> Self {
        Self {
            id: similar.task.id,
            title: similar.task.title,
            project_name: similar.task.project_name,
            status: similar.task.status,
            status_group: similar.task.status_group,
            score: similar.score,
        }
    }
}

/// The most alike pairs of a duplicate scan, with how many there are in all.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpDuplicatePairs {
    pub total: usize,
    pub pairs: Vec<DuplicatePair>,
}

impl McpDuplicatePairs {
    /// Keeps the first `limit` pairs, which `find_duplicates` sorts most alike first; 0 keeps all.
    pub fn new(mut pairs: Vec<DuplicatePair>, limit: usize) -> Self {
        let total = pairs.len();
        if limit > 0 {
            pairs.truncate(limit);
        }
        Self { total, pairs }
    }
}

/// Reply to a task write: where the task stands now and what the call changed. Never carries a
/// description or a comment body.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpTaskConfirmation {
    pub id: String,
    pub project_uid: String,
    pub status: String,
    pub status_group: StatusGroup,
    pub labels: Vec<String>,
    pub updated_at: String,
    /// All comments on the task, so an agent notices one added by someone else.
    pub comment_count: usize,
    /// The comment this call added.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment_id: Option<String>,
    /// New value of each field the call set; a description is only named (`true`).
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub changed: Map<String, Value>,
    /// Files linked to the new comment, with the path to write a new one to.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<ResolvedTaskFile>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub structure_warnings: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outstanding_checks: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub similar_tasks: Vec<McpSimilarTask>,
}

impl McpTaskConfirmation {
    pub fn new(record: &TaskRecord) -> Self {
        let task = &record.task;
        Self {
            id: task.id.clone(),
            project_uid: record.project_uid.clone(),
            status: task.status.clone(),
            status_group: record.status_group,
            labels: task.labels.clone(),
            updated_at: task.updated_at.clone(),
            comment_count: task.comments.len(),
            comment_id: None,
            changed: Map::new(),
            files: Vec::new(),
            structure_warnings: Vec::new(),
            outstanding_checks: Vec::new(),
            similar_tasks: Vec::new(),
        }
    }

    /// Points at the task's newest comment, for a call that just added it.
    pub fn with_new_comment(mut self, record: &TaskRecord) -> Self {
        self.comment_id = record.task.comments.last().map(|c| c.id.clone());
        self
    }
}

/// The task fields named in a tool call's arguments, with the value each has now.
pub fn changed_task_fields(arguments: &Value, task: &Task) -> Map<String, Value> {
    let Some(passed) = arguments.as_object() else {
        return Map::new();
    };
    passed
        .iter()
        .filter(|(field, value)| {
            !value.is_null() || CLEARABLE_TASK_FIELDS.contains(&field.as_str())
        })
        .filter_map(|(field, _)| task_field(task, field))
        .map(|(field, value)| (field.to_string(), value))
        .collect()
}

/// What creating a task set: the fields passed plus those its template or the defaults filled in.
pub fn created_task_fields(arguments: &Value, task: &Task) -> Map<String, Value> {
    let mut fields = changed_task_fields(arguments, task);
    let mut add = |field: &str| {
        if let Some((name, value)) = task_field(task, field) {
            fields.insert(name.to_string(), value);
        }
    };
    add("type");
    add("priority");
    if task.subproject.is_some() {
        add("subproject");
    }
    if !task.description.trim().is_empty() {
        add("description");
    }
    fields
}

fn task_field(task: &Task, argument: &str) -> Option<(&'static str, Value)> {
    Some(match argument {
        "title" => ("title", json!(task.title)),
        "description" => ("description", json!(true)),
        "type" => ("type", json!(task.task_type)),
        "status" => ("status", json!(task.status)),
        "priority" => ("priority", json!(task.priority)),
        "labels" | "add_labels" | "remove_labels" => ("labels", json!(task.labels)),
        "template" => ("template", json!(task.template)),
        "parent" => ("parent", json!(task.parent)),
        "blocked_by" => ("blocked_by", json!(task.blocked_by)),
        "related" => ("related", json!(task.related)),
        "effort" => ("effort", json!(task.effort)),
        "subproject" => ("subproject", json!(task.subproject)),
        "changelog_entry" => ("changelog_entry", json!(task.changelog_entry)),
        "changelog_icon" => ("changelog_icon", json!(task.changelog_icon)),
        "include_in_changelog" => ("include_in_changelog", json!(task.include_in_changelog)),
        _ => return None,
    })
}

/// A check's run without its evidence or item snapshots.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpCheckRun {
    pub result: CheckResult,
    pub author_type: AuthorType,
    pub ran_at: String,
}

impl From<&CheckRun> for McpCheckRun {
    fn from(run: &CheckRun) -> Self {
        Self {
            result: run.result,
            author_type: run.author_type,
            ran_at: run.ran_at.clone(),
        }
    }
}

/// What a check listing leaves out unless details are asked for.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpCheckDetails {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sections: Option<CheckSections>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub steps: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub expected: String,
    /// Runs with their evidence, oldest first.
    pub runs: Vec<CheckRun>,
}

/// A manual check in a listing.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpCheckSummary {
    pub id: String,
    pub title: String,
    pub tasks: Vec<String>,
    pub outstanding_for: Vec<String>,
    pub last_run: Option<McpCheckRun>,
    pub run_count: usize,
    #[serde(flatten)]
    pub details: Option<McpCheckDetails>,
}

impl McpCheckSummary {
    pub fn new(summary: CheckSummary, include_details: bool) -> Self {
        let check = summary.check;
        Self {
            last_run: check.runs.last().map(McpCheckRun::from),
            run_count: check.runs.len(),
            id: check.id,
            title: check.title,
            tasks: check.tasks,
            outstanding_for: summary.outstanding_for,
            details: include_details.then_some(McpCheckDetails {
                sections: check.sections,
                steps: check.steps,
                expected: check.expected,
                runs: check.runs,
            }),
        }
    }
}

/// A structured check's item IDs in order, needed to record a result per item.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpCheckItemIds {
    pub main: Vec<String>,
    pub sub: Vec<String>,
}

/// How many items of a recorded run ended in each state; an unknown `item_id` shows as untested.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpCheckItemTally {
    pub passed: usize,
    pub failed: usize,
    pub untested: usize,
}

/// Reply to a check write. Never carries steps, expected outcomes or evidence.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpCheckConfirmation {
    pub id: String,
    pub updated_at: String,
    pub run_count: usize,
    /// New value of each field the call set; long text fields are only named (`true`).
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub changed: Map<String, Value>,
    /// Given when the check was created or updated.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item_ids: Option<McpCheckItemIds>,
    /// The run this call recorded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recorded_run: Option<McpCheckRun>,
    /// Item results of the recorded run, when it has any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item_results: Option<McpCheckItemTally>,
}

impl McpCheckConfirmation {
    /// `changed_fields` names the check fields the call set.
    pub fn new(check: &Check, changed_fields: &[&str]) -> Self {
        let changed = changed_fields
            .iter()
            .map(|field| {
                let value = match *field {
                    "title" => json!(check.title),
                    "tasks" => json!(check.tasks),
                    _ => json!(true),
                };
                (field.to_string(), value)
            })
            .collect();
        Self {
            id: check.id.clone(),
            updated_at: check.updated_at.clone(),
            run_count: check.runs.len(),
            changed,
            item_ids: None,
            recorded_run: None,
            item_results: None,
        }
    }

    pub fn with_item_ids(mut self, check: &Check) -> Self {
        let ids = |groups: &[CheckGroup]| {
            groups
                .iter()
                .flat_map(|group| &group.items)
                .map(|item| item.id.clone())
                .collect()
        };
        self.item_ids = check.sections.as_ref().map(|sections| McpCheckItemIds {
            main: ids(&sections.main),
            sub: ids(&sections.sub),
        });
        self
    }

    /// Describes the check's newest run, for a call that just recorded it.
    pub fn with_recorded_run(mut self, check: &Check) -> Self {
        let Some(run) = check.runs.last() else {
            return self;
        };
        self.recorded_run = Some(McpCheckRun::from(run));
        if !run.item_results.is_empty() {
            let mut tally = McpCheckItemTally::default();
            for item in &run.item_results {
                match item.status {
                    CheckItemStatus::Passed => tally.passed += 1,
                    CheckItemStatus::Failed => tally.failed += 1,
                    CheckItemStatus::Untested => tally.untested += 1,
                }
            }
            self.item_results = Some(tally);
        }
        self
    }
}

/// The names in `fields` that a tool call passed with a value.
pub fn passed_fields<'a>(arguments: &Value, fields: &[&'a str]) -> Vec<&'a str> {
    fields
        .iter()
        .copied()
        .filter(|field| arguments.get(field).is_some_and(|value| !value.is_null()))
        .collect()
}

/// A published release without its Markdown body.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpPublishedRelease {
    pub version: String,
    pub kind: ReleaseKind,
    pub status: ReleaseStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub superseded_by: Option<String>,
    pub source_task_count: usize,
}

impl From<&ReleaseRecord> for McpPublishedRelease {
    fn from(release: &ReleaseRecord) -> Self {
        Self {
            version: release.version.clone(),
            kind: release.kind,
            status: release.status,
            published_at: release.published_at.clone(),
            superseded_by: release.superseded_by.clone(),
            source_task_count: release.source_task_ids.len(),
        }
    }
}

/// The release workspace with past releases summarized, unless their full records were asked for.
pub fn release_workspace_reply(
    workspace: &ReleaseWorkspace,
    include_published_markdown: bool,
) -> KomaResult<Value> {
    let mut value = serde_json::to_value(workspace)?;
    if !include_published_markdown {
        let summaries: Vec<McpPublishedRelease> = workspace
            .published
            .iter()
            .map(McpPublishedRelease::from)
            .collect();
        value["published"] = serde_json::to_value(summaries)?;
    }
    Ok(value)
}

//! Compact replies for agents. An agent re-reads every reply on each later request, so a write
//! confirms what changed instead of sending the whole record back; `koma_get_task` and the check
//! tools return full records when asked.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::checks::{
    Check, CheckGroup, CheckItemStatus, CheckResult, CheckRun, CheckSections, CheckSummary,
    TaskCheckStatus,
};
use crate::error::KomaResult;
use crate::model::{AuthorType, ResolvedTaskFile, StatusGroup, Task, TaskDetail, TaskRecord};
use crate::releases::{ReleaseKind, ReleaseRecord, ReleaseStatus, ReleaseWorkspace};
use crate::similar::{DuplicatePair, SimilarTask};

/// How many suspected duplicate pairs a scan returns unless a limit is passed.
pub const DEFAULT_DUPLICATE_LIMIT: usize = 20;

/// Task fields a caller clears by passing `null`; for any other field `null` means "not passed".
const CLEARABLE_TASK_FIELDS: [&str; 6] = [
    "parent",
    "effort",
    "subproject",
    "changelog_entry",
    "changelog_icon",
    "notes",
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
        "notes" => ("notes", json!(task.notes.is_some())),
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
    /// Check template it follows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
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
            template: check.template,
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

/// A task's view of one linked check, without the evidence of its last run.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpTaskCheck {
    pub check_id: String,
    pub title: String,
    pub last_run: Option<McpCheckRun>,
    pub outstanding: bool,
}

impl From<&TaskCheckStatus> for McpTaskCheck {
    fn from(check: &TaskCheckStatus) -> Self {
        Self {
            check_id: check.check_id.clone(),
            title: check.title.clone(),
            last_run: check.last_run.as_ref().map(McpCheckRun::from),
            outstanding: check.outstanding,
        }
    }
}

/// Task details for an agent, or the untouched record with `full`. Nothing an agent needs to do an
/// open task is cut. On a task in Review or Done, comments by agents are reduced to their summary,
/// except the newest one.
pub fn task_detail_reply(detail: &TaskDetail, full: bool) -> KomaResult<Value> {
    let mut value = serde_json::to_value(detail)?;
    if full {
        return Ok(value);
    }

    let checks: Vec<McpTaskCheck> = detail.checks.iter().map(McpTaskCheck::from).collect();
    value["checks"] = serde_json::to_value(checks)?;
    if let Some(record) = value["record"].as_object_mut() {
        record.remove("internal_uid");
    }
    if let Some(task) = value["record"]["task"].as_object_mut() {
        task.remove("schema_version");
        task.remove("order");
    }

    let is_finished = matches!(
        detail.record.status_group,
        StatusGroup::Review | StatusGroup::Done
    );
    let comments = &detail.record.task.comments;
    let mut shortened_count = 0;
    if is_finished {
        let older = comments.len().saturating_sub(1);
        for (index, comment) in comments.iter().take(older).enumerate() {
            if comment.author_type == AuthorType::Human {
                continue;
            }
            if let Some(summary) = comment_summary(&comment.body) {
                let reply = &mut value["record"]["task"]["comments"][index];
                reply["body"] = json!(summary);
                reply["shortened"] = json!(true);
                shortened_count += 1;
            }
        }
    }

    drop_empty_fields(&mut value);
    if shortened_count > 0 {
        value["shortened_comments"] = json!(format!(
            "{shortened_count} older comments are summaries; full returns them whole"
        ));
    }
    Ok(value)
}

/// Removes `null`, empty text and empty lists from every object in `value`.
fn drop_empty_fields(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.retain(|_, field| {
                drop_empty_fields(field);
                match field {
                    Value::Null => false,
                    Value::String(text) => !text.is_empty(),
                    Value::Array(items) => !items.is_empty(),
                    _ => true,
                }
            });
        }
        Value::Array(items) => items.iter_mut().for_each(drop_empty_fields),
        _ => {}
    }
}

/// A comment's TL;DR callout, or its headings and first paragraph when it has none, after the
/// headings above it. `None` when that is already the whole comment.
fn comment_summary(body: &str) -> Option<String> {
    let body = body.trim();
    let lines: Vec<&str> = body.lines().collect();
    let first_text = lines
        .iter()
        .position(|line| !line.trim().is_empty() && !is_heading_line(line))?;

    let is_callout = |line: &str| line.trim_start().starts_with('>');
    let (start, end) = match lines.iter().position(|line| is_tldr_title(line)) {
        Some(start) => {
            let length = lines[start..].iter().take_while(|l| is_callout(l)).count();
            (start, start + length)
        }
        None => (first_text, paragraph_end(&lines, first_text)),
    };

    let headings = lines[..first_text.min(start)]
        .iter()
        .filter(|line| !line.trim().is_empty());
    let mut summary: Vec<String> = headings.map(|line| line.trim_end().to_string()).collect();
    summary.push(lines[start..end].join("\n"));
    let summary = summary.join("\n\n");
    (start > first_text || end < lines.len()).then_some(summary)
}

/// `## Title`, or a line holding only bold text such as `**Pass**`.
fn is_heading_line(line: &str) -> bool {
    let line = line.trim();
    let is_markdown_heading =
        line.trim_start_matches('#').starts_with(' ') && line.starts_with('#');
    let is_bold_line = line
        .strip_prefix("**")
        .and_then(|rest| rest.strip_suffix("**"))
        .is_some_and(|text| !text.is_empty() && !text.contains("**"));
    is_markdown_heading || is_bold_line
}

fn is_tldr_title(line: &str) -> bool {
    let line = line.trim_start().to_ascii_lowercase();
    line.starts_with('>') && line.contains("[!") && line.contains("tl;dr")
}

/// Where the paragraph starting at `start` ends; blank lines inside a code block don't end it.
fn paragraph_end(lines: &[&str], start: usize) -> usize {
    let mut is_in_code = false;
    for (index, line) in lines.iter().enumerate().skip(start) {
        if line.trim_start().starts_with("```") {
            is_in_code = !is_in_code;
        }
        if line.trim().is_empty() && !is_in_code {
            return index;
        }
    }
    lines.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_is_cut_to_its_tldr_under_its_heading() {
        let body = "## Design Decisions\n\n> [!abstract] TL;DR\n> Short version.\n\n1. **Look**: Plain.\n\n> [!tip] **Now:** Ready.";
        assert_eq!(
            comment_summary(body).as_deref(),
            Some("## Design Decisions\n\n> [!abstract] TL;DR\n> Short version.")
        );
        let late = "Shipped.\n\n> [!abstract] TL;DR\n> Short version.";
        assert_eq!(
            comment_summary(late).as_deref(),
            Some("> [!abstract] TL;DR\n> Short version.")
        );
    }

    #[test]
    fn a_comment_without_a_tldr_keeps_its_headings_and_first_paragraph() {
        assert_eq!(
            comment_summary("### Shipped\n\nIt works now.\nTested.\n\n- Details").as_deref(),
            Some("### Shipped\n\nIt works now.\nTested.")
        );
        assert_eq!(
            comment_summary("**Pass**\n\nChecked three pages.\n\nMore text.").as_deref(),
            Some("**Pass**\n\nChecked three pages.")
        );
        assert_eq!(
            comment_summary("```\none\n\ntwo\n```\n\nMore text.").as_deref(),
            Some("```\none\n\ntwo\n```")
        );
    }

    #[test]
    fn a_comment_that_is_already_short_is_left_alone() {
        for body in [
            "",
            "One line.",
            "## Only a Heading",
            "## Notes\n\n\nOne paragraph.\n",
            "> [!abstract] TL;DR\n> Short version.",
        ] {
            assert_eq!(comment_summary(body), None, "{body:?}");
        }
    }
}

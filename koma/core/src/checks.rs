//! Manual checks library: repeatable checks that need a person or a real environment, one JSON
//! file per check under `.tasks/checks/`, with their run history. Tasks link to the checks they
//! need before Done; a check is outstanding for a task until a human Passed run is recorded after
//! the task entered Review. On an ongoing task, each pass asks for its checks again.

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
    AuthorType, CheckReturnComment, CheckReturnItem, Comment, LABEL_AGENT_READY, LABEL_SENT_BACK,
    StatusGroup, Task, TaskRecord, is_ongoing, last_pass_at, new_task_defaults,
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

/// First-class tier of an item inside a structured check.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CheckTier {
    Main,
    Sub,
}

/// Execution state of one item during a check run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CheckItemStatus {
    Untested,
    Passed,
    Failed,
}

/// One repeatable verification step inside a structured check group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckItem {
    #[serde(default)]
    pub id: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub expected: Option<String>,
}

/// An optional subheader grouping items inside a `main` or `sub` tier.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckGroup {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub header: Option<String>,
    #[serde(default)]
    pub items: Vec<CheckItem>,
}

/// Enforced two-tier hierarchy (`main` core items + optional `sub` edge cases).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckSections {
    #[serde(default)]
    pub main: Vec<CheckGroup>,
    #[serde(default)]
    pub sub: Vec<CheckGroup>,
}

/// Immutable per-item snapshot recorded inside a `CheckRun`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckRunItemResult {
    pub item_id: String,
    pub tier: CheckTier,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub header: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub expected: Option<String>,
    pub status: CheckItemStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub note: Option<String>,
}

/// Caller-supplied outcome for a single item when recording a run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RecordRunItemInput {
    pub item_id: String,
    #[serde(default)]
    #[ts(optional)]
    pub tier: Option<CheckTier>,
    #[serde(default)]
    #[ts(optional)]
    pub header: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub text: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub expected: Option<String>,
    pub status: CheckItemStatus,
    #[serde(default)]
    #[ts(optional)]
    pub note: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// One run of a check: who ran it, the result, the evidence, and optional item snapshots.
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<CheckRunItemResult>>", optional)]
    pub item_results: Vec<CheckRunItemResult>,
    #[serde(default, skip_serializing_if = "is_false")]
    #[ts(as = "Option<bool>", optional)]
    pub quick_validated: bool,
}

/// A repeatable manual check stored at `.tasks/checks/<id>.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Check {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    /// Structured two-tier hierarchy (`main` and `sub` groups with optional subheaders).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sections: Option<CheckSections>,
    /// Legacy freeform Markdown steps (kept for backwards compatibility with v1 checks).
    #[serde(default)]
    pub steps: String,
    /// Legacy or shared expected outcome Markdown.
    #[serde(default)]
    pub expected: String,
    /// Check template this check follows: its title and sections are then the template's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub template: Option<String>,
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
    /// Linked tasks that ask for this check now: those in Review without a human Passed run since
    /// they entered it, and ongoing ones without any since their latest pass.
    pub outstanding_for: Vec<String>,
    /// Latest pass logged on a linked ongoing task: the check starts over from there, so an
    /// unrecorded run begun before it no longer counts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pass_at: Option<String>,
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

/// Narrows a check listing; filters combine.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CheckFilter {
    /// Only checks linked to this task (ID or alias).
    pub task: Option<String>,
    /// Only this check.
    pub check: Option<String>,
    pub outstanding_only: bool,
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
    #[serde(default)]
    pub title: String,
    /// Check template to make it from, instead of a title, sections, steps and expected.
    #[serde(default)]
    #[ts(optional)]
    pub template: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sections: Option<CheckSections>,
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

/// Partial update of a check's text or structure; omitted fields stay.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpdateCheckInput {
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sections: Option<CheckSections>,
    #[serde(default)]
    #[ts(optional)]
    pub steps: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub expected: Option<String>,
    /// Stops following the check template, before the other changes.
    #[serde(default)]
    #[ts(optional)]
    pub unlink_template: Option<bool>,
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
    /// Optional per-item outcomes snapshotted into the run history.
    #[serde(default)]
    #[ts(optional)]
    pub item_results: Option<Vec<RecordRunItemInput>>,
    /// True when recorded via the Done Gate quick-validation shortcut (items saved as Untested).
    #[serde(default)]
    #[ts(optional)]
    pub quick_validated: Option<bool>,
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

pub(crate) fn slugify(title: &str) -> String {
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

/// An ID for a check titled `title` that none of `existing` has.
pub(crate) fn unused_check_id(title: &str, existing: &[Check]) -> String {
    let base = slugify(title);
    let mut id = base.clone();
    let mut n = 2;
    while existing.iter().any(|check| check.id == id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

pub(crate) fn same_id(a: &str, b: &str) -> bool {
    match (normalize_lookup_key(a), normalize_lookup_key(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => a.eq_ignore_ascii_case(b),
    }
}

fn trim_non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn normalize_group_list(
    groups: Vec<CheckGroup>,
    prefix: &str,
    next_index: &mut usize,
    used_ids: &mut HashSet<String>,
) -> Vec<CheckGroup> {
    let mut normalized = Vec::new();
    for group in groups {
        let header = trim_non_empty(group.header);
        let mut items = Vec::new();
        for item in group.items {
            let text = item.text.trim().to_string();
            if text.is_empty() {
                continue;
            }
            let expected = trim_non_empty(item.expected);
            let candidate = item.id.trim();
            let id = if !candidate.is_empty() && used_ids.insert(candidate.to_lowercase()) {
                candidate.to_string()
            } else {
                loop {
                    let generated = format!("{prefix}-{}", *next_index);
                    *next_index += 1;
                    if used_ids.insert(generated.to_lowercase()) {
                        break generated;
                    }
                }
            };
            items.push(CheckItem { id, text, expected });
        }
        if !items.is_empty() {
            normalized.push(CheckGroup { header, items });
        }
    }
    normalized
}

/// Validates and normalizes structured check sections (trimming text, dropping empty items/groups,
/// and assigning stable unique IDs where missing or duplicated).
pub fn normalize_sections(sections: CheckSections) -> KomaResult<CheckSections> {
    let mut used_ids = HashSet::new();
    let mut main_idx = 1;
    let mut sub_idx = 1;
    let main = normalize_group_list(sections.main, "m", &mut main_idx, &mut used_ids);
    let sub = normalize_group_list(sections.sub, "s", &mut sub_idx, &mut used_ids);
    if main.is_empty() && sub.is_empty() {
        return Err(KomaError::Validation(
            "Structured check must include at least one item".to_string(),
        ));
    }
    Ok(CheckSections { main, sub })
}

/// Extracts checkable step lines from legacy freeform Markdown outside fenced code blocks.
pub fn parse_legacy_step_lines(steps: &str) -> Vec<String> {
    let mut items = Vec::new();
    let mut active_fence: Option<(char, usize)> = None;

    for raw in steps.lines() {
        let trimmed = raw.trim_start();
        if let Some(first @ ('`' | '~')) = trimmed.chars().next() {
            let count = trimmed.chars().take_while(|c| *c == first).count();
            if count >= 3 {
                match active_fence {
                    None => active_fence = Some((first, count)),
                    Some((ch, len)) if ch == first && count >= len => active_fence = None,
                    _ => {}
                }
                continue;
            }
        }
        if active_fence.is_some() {
            continue;
        }
        let line = trimmed.trim_end();
        if line.is_empty() {
            continue;
        }
        let extracted = strip_list_prefix(line);
        if let Some(text) = extracted {
            let cleaned = text.trim();
            if !cleaned.is_empty() {
                items.push(cleaned.to_string());
            }
        }
    }

    if items.is_empty() {
        let fallback = steps.trim();
        if !fallback.is_empty() {
            items.push(fallback.to_string());
        }
    }
    items
}

fn strip_list_prefix(line: &str) -> Option<&str> {
    // GFM task list or bullet item: `- [ ] ...`, `- [x] ...`, `- ...`, `* ...`, `+ ...`
    if let Some(rest) = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .or_else(|| line.strip_prefix("+ "))
    {
        if let Some(after_box) = rest
            .strip_prefix("[ ] ")
            .or_else(|| rest.strip_prefix("[x] "))
            .or_else(|| rest.strip_prefix("[X] "))
        {
            return Some(after_box);
        }
        if matches!(rest.trim(), "[ ]" | "[x]" | "[X]") {
            return None;
        }
        return Some(rest);
    }
    // Numbered list item: `1. ...`, `1) ...` (optionally with `[ ]` box)
    let digit_count = line.chars().take_while(|c| c.is_ascii_digit()).count();
    if digit_count > 0 {
        let rest = &line[digit_count..];
        if let Some(after_num) = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")) {
            if let Some(after_box) = after_num
                .strip_prefix("[ ] ")
                .or_else(|| after_num.strip_prefix("[x] "))
                .or_else(|| after_num.strip_prefix("[X] "))
            {
                return Some(after_box);
            }
            return Some(after_num);
        }
    }
    None
}

fn build_run_item_snapshots(
    check: &Check,
    input: &RecordRunInput,
    quick_validated: bool,
) -> Vec<CheckRunItemResult> {
    let mut by_id: HashMap<String, &RecordRunItemInput> = HashMap::new();
    if let Some(entries) = input.item_results.as_deref() {
        for entry in entries {
            let key = entry.item_id.trim().to_lowercase();
            if !key.is_empty() {
                by_id.insert(key, entry);
            }
        }
    }

    if let Some(sections) = check.sections.as_ref() {
        let should_snapshot = input.item_results.is_some()
            || input.author_type == AuthorType::Human
            || quick_validated;
        if !should_snapshot {
            return Vec::new();
        }
        let mut out = Vec::new();
        for (tier, groups) in [
            (CheckTier::Main, &sections.main),
            (CheckTier::Sub, &sections.sub),
        ] {
            for group in groups {
                for item in &group.items {
                    let provided = by_id.get(&item.id.to_lowercase()).copied();
                    let status = if quick_validated {
                        CheckItemStatus::Untested
                    } else {
                        provided
                            .map(|p| p.status)
                            .unwrap_or(CheckItemStatus::Untested)
                    };
                    let note = if quick_validated {
                        None
                    } else {
                        provided.and_then(|p| trim_non_empty(p.note.clone()))
                    };
                    out.push(CheckRunItemResult {
                        item_id: item.id.clone(),
                        tier,
                        header: group.header.clone(),
                        text: item.text.clone(),
                        expected: item.expected.clone(),
                        status,
                        note,
                    });
                }
            }
        }
        return out;
    }

    if let Some(entries) = input.item_results.as_deref() {
        return entries
            .iter()
            .filter_map(|entry| {
                let item_id = entry.item_id.trim();
                let text = trim_non_empty(entry.text.clone()).unwrap_or_default();
                if item_id.is_empty() || text.is_empty() {
                    return None;
                }
                Some(CheckRunItemResult {
                    item_id: item_id.to_string(),
                    tier: entry.tier.unwrap_or(CheckTier::Main),
                    header: trim_non_empty(entry.header.clone()),
                    text,
                    expected: trim_non_empty(entry.expected.clone()),
                    status: if quick_validated {
                        CheckItemStatus::Untested
                    } else {
                        entry.status
                    },
                    note: if quick_validated {
                        None
                    } else {
                        trim_non_empty(entry.note.clone())
                    },
                })
            })
            .collect();
    }

    if quick_validated {
        return parse_legacy_step_lines(&check.steps)
            .into_iter()
            .enumerate()
            .map(|(idx, text)| CheckRunItemResult {
                item_id: format!("legacy-{}", idx + 1),
                tier: CheckTier::Main,
                header: None,
                text,
                expected: None,
                status: CheckItemStatus::Untested,
                note: None,
            })
            .collect();
    }

    Vec::new()
}

/// Reads legacy check JSON files from `<project>/.tasks/checks/` during one-time upgrade import.
pub fn read_legacy_checks_from_disk(project_root: &Path) -> Vec<Check> {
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

/// Whether the check is linked to the task, under its current ID or a previous one.
pub(crate) fn is_linked_to(check: &Check, record: &TaskRecord) -> bool {
    check.tasks.iter().any(|linked| {
        std::iter::once(&record.task.id)
            .chain(&record.task.aliases)
            .any(|id| same_id(linked, id))
    })
}

/// The latest pass of an ongoing task, while it is open: each one asks for its checks again.
fn open_pass_at(task: &Task, group: StatusGroup) -> Option<&str> {
    if !is_ongoing(task) || matches!(group, StatusGroup::Done | StatusGroup::Parked) {
        return None;
    }
    last_pass_at(task)
}

/// Since when a task asks for a human Passed run of its checks.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Asks {
    No,
    /// `None` when that moment is unknown: any run counts.
    Since(Option<String>),
}

impl Asks {
    /// What an ongoing task asks for, or `None` when it has no pass yet or isn't ongoing.
    fn after_pass(task: &Task, group: StatusGroup) -> Option<Self> {
        let pass = open_pass_at(task, group)?;
        let review_since = task
            .review_since
            .as_deref()
            .filter(|_| group == StatusGroup::Review);
        Some(Self::Since(Some(
            review_since.unwrap_or(pass).max(pass).to_string(),
        )))
    }

    /// For listings across tasks: only what waits on a person right now.
    fn now(task: &Task, group: StatusGroup) -> Self {
        Self::after_pass(task, group).unwrap_or_else(|| {
            if group == StatusGroup::Review {
                Self::Since(task.review_since.clone())
            } else {
                Self::No
            }
        })
    }

    /// In the task's own details, where a check is also outstanding before Review. An ongoing task
    /// has no such moment: its checks wait for the first pass.
    fn in_details(task: &Task, group: StatusGroup) -> Self {
        if is_ongoing(task) {
            return Self::now(task, group);
        }
        if group == StatusGroup::Done {
            Self::No
        } else {
            Self::Since(task.review_since.clone())
        }
    }

    fn for_check(&self, check: &Check) -> bool {
        match self {
            Self::No => false,
            Self::Since(since) => !human_passed_since(check, since.as_deref()),
        }
    }
}

/// A task's own view of a linked check (see `Asks::in_details`).
fn is_outstanding_for(check: &Check, record: &TaskRecord) -> bool {
    Asks::in_details(&record.task, record.status_group).for_check(check)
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

    fn load_check(&self, project_uid: &str, check_id: &str) -> KomaResult<Check> {
        let _ = self.require_project(project_uid)?;
        self.db()
            .get_project_check(project_uid, check_id)?
            .ok_or_else(|| KomaError::NotFound(format!("Check '{check_id}' not found")))
    }

    /// The project's checks with their last run and the tasks still waiting on them.
    pub fn list_checks(&self, project_uid: &str) -> KomaResult<Vec<CheckSummary>> {
        let _ = self.require_project(project_uid)?;
        let tasks = self.db().list_project_tasks(project_uid)?;
        let mut rows_by_id = HashMap::new();
        for row in &tasks {
            for id in std::iter::once(&row.task.id).chain(&row.task.aliases) {
                if let Ok(key) = normalize_lookup_key(id) {
                    rows_by_id.insert(key, row);
                }
            }
        }
        let find = |id: &String| {
            normalize_lookup_key(id)
                .ok()
                .and_then(|key| rows_by_id.get(&key).copied())
        };
        Ok(self
            .db()
            .list_project_checks(project_uid)?
            .into_iter()
            .map(|check| CheckSummary {
                last_run: check.runs.last().cloned(),
                outstanding_for: check
                    .tasks
                    .iter()
                    .filter(|id| {
                        find(id).is_some_and(|row| {
                            Asks::now(&row.task, row.status_group).for_check(&check)
                        })
                    })
                    .cloned()
                    .collect(),
                pass_at: check
                    .tasks
                    .iter()
                    .filter_map(find)
                    .filter_map(|row| open_pass_at(&row.task, row.status_group))
                    .max()
                    .map(str::to_string),
                check,
            })
            .collect())
    }

    /// The project's checks that match `filter`. Filtered by task, `outstanding_for` holds that task
    /// when the check is outstanding in its details (see `task_checks`); otherwise it lists the
    /// tasks that wait on a person now, as in `list_checks`.
    pub fn find_checks(
        &self,
        project_uid: &str,
        filter: &CheckFilter,
    ) -> KomaResult<Vec<CheckSummary>> {
        let mut found = self.list_checks(project_uid)?;
        if let Some(check_id) = &filter.check {
            let check = self.load_check(project_uid, check_id)?;
            found.retain(|summary| summary.check.id == check.id);
        }
        if let Some(task_id) = &filter.task {
            let record = self.get_task(task_id, Some(project_uid))?;
            found.retain(|summary| is_linked_to(&summary.check, &record));
            for summary in &mut found {
                summary.outstanding_for = is_outstanding_for(&summary.check, &record)
                    .then(|| record.task.id.clone())
                    .into_iter()
                    .collect();
            }
        }
        if filter.outstanding_only {
            found.retain(|summary| !summary.outstanding_for.is_empty());
        }
        Ok(found)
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
        Ok(self
            .db()
            .list_project_checks(&record.project_uid)?
            .into_iter()
            .filter(|check| is_linked_to(check, record))
            .map(|check| TaskCheckStatus {
                check_id: check.id.clone(),
                title: check.title.clone(),
                last_run: check.runs.last().cloned(),
                outstanding: is_outstanding_for(&check, record),
            })
            .collect())
    }

    /// Creates a check (ID from its title, made unique) and links any given tasks.
    pub fn create_check(&self, project_uid: &str, input: CreateCheckInput) -> KomaResult<Check> {
        let _ = self.require_project(project_uid)?;
        let template_id = input
            .template
            .as_deref()
            .map(str::trim)
            .filter(|id| !id.is_empty());
        let template =
            match template_id {
                Some(id) => Some(self.find_check_template(project_uid, id)?.ok_or_else(|| {
                    KomaError::NotFound(format!("Check template '{id}' not found"))
                })?),
                None => None,
            };
        if template.is_some()
            && (!input.title.trim().is_empty()
                || input.sections.is_some()
                || input.steps.is_some()
                || input.expected.is_some())
        {
            return Err(KomaError::Validation(
                "A check made from a template takes its title and items from it: pass only the template and tasks"
                    .to_string(),
            ));
        }
        let title = template
            .as_ref()
            .map_or(input.title.trim(), |template| &template.name)
            .to_string();
        if title.is_empty() {
            return Err(KomaError::Validation(
                "Check title cannot be empty".to_string(),
            ));
        }
        let existing = self.db().list_project_checks(project_uid)?;
        let id = unused_check_id(&title, &existing);
        let now = now_rfc3339();
        let mut tasks = Vec::new();
        for task_id in input.tasks.unwrap_or_default() {
            let record = self.get_task(&task_id, Some(project_uid))?;
            if let Some(template) = &template
                && existing.iter().any(|check| {
                    check.template.as_ref() == Some(&template.id) && is_linked_to(check, &record)
                })
            {
                return Err(KomaError::Validation(format!(
                    "{} already has a check made from '{}'",
                    record.task.id, template.name
                )));
            }
            if !tasks.iter().any(|t: &String| same_id(t, &record.task.id)) {
                tasks.push(record.task.id);
            }
        }
        let sections = match &template {
            Some(template) => Some(template.sections.clone()),
            None => input.sections.map(normalize_sections).transpose()?,
        };
        let check = Check {
            schema_version: CHECK_SCHEMA_VERSION,
            id,
            title,
            sections,
            steps: input.steps.unwrap_or_default(),
            expected: input.expected.unwrap_or_default(),
            template: template.map(|template| template.id),
            tasks,
            runs: Vec::new(),
            created_at: now.clone(),
            updated_at: now,
        };
        self.db().upsert_project_check(project_uid, &check)?;
        Ok(check)
    }

    pub fn update_check(
        &self,
        project_uid: &str,
        check_id: &str,
        input: UpdateCheckInput,
    ) -> KomaResult<Check> {
        let mut check = self.load_check(project_uid, check_id)?;
        if input.unlink_template.unwrap_or(false) {
            check.template = None;
        }
        // One whose template is gone, as after loading an older backup, is a check of its own.
        if let Some(template_id) = &check.template {
            match self.find_check_template(project_uid, template_id)? {
                Some(template) => {
                    return Err(KomaError::Validation(format!(
                        "This check follows the check template '{}', so its title and items can't be changed here. \
                         The user can edit the template or unlink the check in Koma.",
                        template.name
                    )));
                }
                None => check.template = None,
            }
        }
        if let Some(title) = input
            .title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
        {
            check.title = title;
        }
        if let Some(sections) = input.sections {
            check.sections = Some(normalize_sections(sections)?);
        }
        if let Some(steps) = input.steps {
            check.steps = steps;
        }
        if let Some(expected) = input.expected {
            check.expected = expected;
        }
        check.updated_at = now_rfc3339();
        self.db().upsert_project_check(project_uid, &check)?;
        Ok(check)
    }

    pub fn delete_check(&self, project_uid: &str, check_id: &str) -> KomaResult<()> {
        let check = self.load_check(project_uid, check_id)?;
        self.db().delete_project_check(project_uid, &check.id)?;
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
        let mut check = self.load_check(project_uid, check_id)?;
        let record = self.get_task(task_id, Some(project_uid))?;
        check.tasks.retain(|t| !same_id(t, &record.task.id));
        if linked {
            check.tasks.push(record.task.id);
        }
        check.updated_at = now_rfc3339();
        self.db().upsert_project_check(project_uid, &check)?;
        Ok(check)
    }

    /// Records a run. Agent runs are kept as evidence; only human Passed runs clear a check.
    /// When `send_back_tasks` is set, atomically sends each listed task back to the project's New
    /// Task Status, swaps `agent-ready` for `sent-back`, and logs a **Sent Back by Check:** comment.
    pub fn record_check_run(
        &self,
        project_uid: &str,
        check_id: &str,
        input: RecordRunInput,
    ) -> KomaResult<Check> {
        let mut check = self.load_check(project_uid, check_id)?;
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
        let quick_validated = input.quick_validated.unwrap_or(false);
        let item_results = build_run_item_snapshots(&check, &input, quick_validated);
        let now = now_rfc3339();
        let recorded_run = CheckRun {
            id: Uuid::new_v4().to_string(),
            result: input.result,
            evidence: evidence.clone(),
            author: resolved_author.clone(),
            author_type: input.author_type,
            ran_at: now.clone(),
            item_results,
            quick_validated,
        };
        check.runs.push(recorded_run.clone());
        check.updated_at = now;
        self.db().upsert_project_check(project_uid, &check)?;
        if let Some(task_ids) = input.send_back_tasks.as_deref()
            && !task_ids.is_empty()
        {
            self.send_back_tasks_from_check(
                project_uid,
                &check,
                &recorded_run,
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
        recorded_run: &CheckRun,
        author: &str,
        task_ids: &[String],
    ) -> KomaResult<()> {
        let _guard = self.lock_io()?;
        let project = self.require_project(project_uid)?;
        let settings = self.db.load_settings()?;
        let (default_status, _) = new_task_defaults(&project.config, &settings);
        let (resolved_status, resolved_group) =
            resolve_status_def(&project.config, &default_status)?;

        let result_label = match recorded_run.result {
            CheckResult::Passed => "Passed",
            CheckResult::Partial => "Partial",
            CheckResult::Failed => "Failed",
        };
        let mut sections_out = vec![format!(
            "**Sent Back by Check:** {} ({result_label})",
            check.title
        )];
        let evidence = recorded_run.evidence.trim();
        if !evidence.is_empty() {
            sections_out.push(evidence.to_string());
        }
        let mut failed_items_md: Vec<String> = Vec::new();
        let mut failed_return_items: Vec<CheckReturnItem> = Vec::new();
        for item in recorded_run
            .item_results
            .iter()
            .filter(|item| item.status == CheckItemStatus::Failed)
        {
            let tier_label = match item.tier {
                CheckTier::Main => "Main",
                CheckTier::Sub => "Sub",
            };
            let header = item
                .header
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            let note = item
                .note
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            let line_prefix = match header.as_deref() {
                Some(h) => format!("- [{tier_label}] [{h}] {}", item.text),
                None => format!("- [{tier_label}] {}", item.text),
            };
            let line = match note.as_deref() {
                Some(n) => format!("{line_prefix}\n  > {}", n.replace('\n', "\n  > ")),
                None => line_prefix,
            };
            failed_items_md.push(line);
            failed_return_items.push(CheckReturnItem {
                tier: item.tier,
                header,
                text: item.text.clone(),
                note,
            });
        }
        if !failed_items_md.is_empty() {
            sections_out.push(format!("**Failed items:**\n{}", failed_items_md.join("\n")));
        }
        let check_return = CheckReturnComment {
            check_id: check.id.clone(),
            check_title: check.title.clone(),
            run_id: recorded_run.id.clone(),
            result: recorded_run.result,
            evidence: (!evidence.is_empty()).then(|| evidence.to_string()),
            failed_items: failed_return_items,
        };
        let comment_body = sections_out.join("\n\n");
        let comment_author = if author.eq_ignore_ascii_case("human")
            && recorded_run.author_type == AuthorType::Human
        {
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
            task.labels.retain(|label| {
                !label.eq_ignore_ascii_case(LABEL_AGENT_READY)
                    && !label.eq_ignore_ascii_case(LABEL_SENT_BACK)
            });
            task.labels.push(LABEL_SENT_BACK.to_string());
            task.comments.push(Comment {
                id: Uuid::new_v4().to_string(),
                author: comment_author.clone(),
                author_type: recorded_run.author_type,
                body: comment_body.clone(),
                created_at: now.clone(),
                updated_at: now.clone(),
                github_comment_id: None,
                reasoning_effort: None,
                check_return: Some(check_return.clone()),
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
        let existing: HashSet<String> = self
            .db()
            .list_project_checks(project_uid)?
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
                    template: None,
                    sections: None,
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
                        item_results: None,
                        quick_validated: None,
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
    use crate::model::{CreateTaskInput, MoveTaskInput, UpdateTaskInput};

    #[test]
    fn an_ongoing_task_asks_for_its_checks_again_after_each_pass() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let uid = engine
            .init_project(&temp.path().join("Kotodama"), "Kotodama", "KOTO")
            .unwrap()
            .uid;
        let task_id = engine
            .create_task(CreateTaskInput {
                project_uid: uid.clone(),
                title: "Audit".to_string(),
                labels: Some(vec!["ongoing".to_string()]),
                ..Default::default()
            })
            .unwrap()
            .task
            .id;
        let check_id = engine
            .create_check(
                &uid,
                CreateCheckInput {
                    title: "After a pass".to_string(),
                    steps: Some("Look.".to_string()),
                    tasks: Some(vec![task_id.clone()]),
                    ..Default::default()
                },
            )
            .unwrap()
            .id;
        // Koma records whole seconds, so the test sets the times itself.
        let log_pass = |at: &str| {
            let row = engine
                .db()
                .find_task_by_id_or_alias(&task_id, Some(&uid))
                .unwrap()
                .unwrap();
            let mut task = row.task.clone();
            task.comments.push(Comment {
                id: Uuid::new_v4().to_string(),
                author: "Claude".to_string(),
                author_type: AuthorType::Agent,
                body: "**Pass**\n\nThree pages.".to_string(),
                created_at: at.to_string(),
                updated_at: at.to_string(),
                github_comment_id: None,
                reasoning_effort: None,
                check_return: None,
            });
            let project = engine.require_project(&uid).unwrap();
            engine
                .persist_task_mutation(&project, &row, &task, row.status_group)
                .unwrap();
        };
        let run = |at: &str, result: CheckResult, author_type: AuthorType| {
            let mut check = engine.load_check(&uid, &check_id).unwrap();
            check.runs.push(CheckRun {
                id: Uuid::new_v4().to_string(),
                result,
                evidence: String::new(),
                author: String::new(),
                author_type,
                ran_at: at.to_string(),
                item_results: Vec::new(),
                quick_validated: false,
            });
            engine.db().upsert_project_check(&uid, &check).unwrap();
        };
        let waits = || {
            let listed = !engine.outstanding_checks().unwrap().is_empty();
            let record = engine.get_task(&task_id, Some(&uid)).unwrap();
            assert_eq!(engine.task_checks(&record).unwrap()[0].outstanding, listed);
            listed
        };

        assert!(!waits(), "nothing to check before the first pass");
        log_pass("2026-01-01T10:00:00Z");
        assert!(waits());
        run(
            "2026-01-01T11:00:00Z",
            CheckResult::Passed,
            AuthorType::Agent,
        );
        run(
            "2026-01-01T12:00:00Z",
            CheckResult::Partial,
            AuthorType::Human,
        );
        assert!(waits(), "only a human Passed run clears it");
        run(
            "2026-01-01T13:00:00Z",
            CheckResult::Passed,
            AuthorType::Human,
        );
        assert!(!waits());
        log_pass("2026-01-08T10:00:00Z");
        assert!(waits());
        assert_eq!(
            engine.list_checks(&uid).unwrap()[0].pass_at.as_deref(),
            Some("2026-01-08T10:00:00Z")
        );

        for status in ["parked", "done"] {
            engine
                .update_task(
                    &task_id,
                    Some(&uid),
                    UpdateTaskInput {
                        status: Some(status.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap();
            assert!(!waits(), "{status}");
        }
    }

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
            engine
                .db()
                .get_project_check(&tsun.uid, "drag-a-link-from-firefox")
                .unwrap()
                .is_some()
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
                    item_results: None,
                    quick_validated: None,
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
                    item_results: None,
                    quick_validated: None,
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
    fn check_filters_match_old_task_ids_and_follow_each_meaning_of_outstanding() {
        let temp = TempDir::new().unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine
            .init_project(&temp.path().join("Koma"), "Koma", "KOMA")
            .unwrap();
        let tsun = engine
            .init_project(&temp.path().join("Tsundoku"), "Tsundoku", "TSUN")
            .unwrap();
        let started_elsewhere = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Browser drop".to_string(),
                ..Default::default()
            })
            .unwrap();
        let old_id = started_elsewhere.task.id;
        let task_id = engine
            .move_task(MoveTaskInput {
                task_id: old_id.clone(),
                target_project_uid: tsun.uid.clone(),
                rewrite_mentions: false,
            })
            .unwrap()
            .new_id;
        for (title, tasks) in [
            ("Drag a Link", vec![task_id.clone()]),
            ("Resize the Window", Vec::new()),
        ] {
            engine
                .create_check(
                    &tsun.uid,
                    CreateCheckInput {
                        title: title.to_string(),
                        steps: Some("Try it.".to_string()),
                        tasks: Some(tasks),
                        ..Default::default()
                    },
                )
                .unwrap();
        }
        let find = |filter: CheckFilter| {
            engine
                .find_checks(&tsun.uid, &filter)
                .unwrap()
                .into_iter()
                .map(|summary| (summary.check.id, summary.outstanding_for))
                .collect::<Vec<_>>()
        };
        let for_task = |outstanding_only: bool| CheckFilter {
            task: Some(old_id.clone()),
            outstanding_only,
            ..Default::default()
        };
        let all_outstanding = CheckFilter {
            outstanding_only: true,
            ..Default::default()
        };
        let waiting = vec![("drag-a-link".to_string(), vec![task_id.clone()])];

        assert_eq!(find(CheckFilter::default()).len(), 2);
        assert_eq!(
            find(CheckFilter {
                check: Some("Resize-The-Window".to_string()),
                ..Default::default()
            }),
            vec![("resize-the-window".to_string(), Vec::new())]
        );

        // The task isn't in Review yet: its own view already waits for a person, the project's
        // list doesn't.
        assert_eq!(find(for_task(false)), waiting);
        assert_eq!(find(for_task(true)), waiting);
        assert!(find(all_outstanding.clone()).is_empty());

        let set_status = |status: &str| {
            engine
                .update_task(
                    &task_id,
                    None,
                    UpdateTaskInput {
                        status: Some(status.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap()
        };
        let reviewed = set_status("review");
        assert!(engine.task_checks(&reviewed).unwrap()[0].outstanding);
        assert_eq!(find(for_task(true)), waiting);
        assert_eq!(find(all_outstanding.clone()), waiting);

        // A Done task keeps its checks but waits for none.
        set_status("done");
        assert_eq!(
            find(for_task(false)),
            vec![("drag-a-link".to_string(), Vec::new())]
        );
        assert!(find(for_task(true)).is_empty());
        assert!(find(all_outstanding).is_empty());

        assert!(
            engine
                .find_checks(
                    &tsun.uid,
                    &CheckFilter {
                        check: Some("missing".to_string()),
                        ..Default::default()
                    },
                )
                .is_err()
        );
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
                    item_results: None,
                    quick_validated: None,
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
                    item_results: None,
                    quick_validated: None,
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
            assert_eq!(fetched.task.labels, ["quick-win", "sent-back"]);
            assert_eq!(
                fetched.task.comments.last().unwrap().body,
                "**Sent Back by Check:** Tray Restore Check (Partial)\n\nNeeds another design pass"
            );
        }

        // Returning to Review, or closing the task, drops the Sent Back label.
        for (id, status) in [
            (&with_label.task.id, "review"),
            (&without_label.task.id, "done"),
        ] {
            let returned = engine
                .update_task(
                    id,
                    Some(&koma.uid),
                    UpdateTaskInput {
                        status: Some(status.to_string()),
                        ..Default::default()
                    },
                )
                .unwrap();
            assert_eq!(returned.task.labels, ["quick-win"]);
        }
    }

    #[test]
    fn structured_checks_snapshot_runs_immutably_and_clear_on_main_only_pass() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Koma");
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine.init_project(&root, "Koma", "KOMA").unwrap();
        let task = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Verify structured checks".to_string(),
                status: Some("review".to_string()),
                ..Default::default()
            })
            .unwrap();

        // Empty structured sections are rejected.
        let err = engine
            .create_check(
                &koma.uid,
                CreateCheckInput {
                    title: "Empty".to_string(),
                    sections: Some(CheckSections {
                        main: vec![CheckGroup {
                            header: Some("   ".to_string()),
                            items: vec![CheckItem {
                                id: String::new(),
                                text: "   ".to_string(),
                                expected: None,
                            }],
                        }],
                        sub: vec![],
                    }),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert!(err.to_string().contains("at least one item"));

        // Normalization assigns deterministic unique IDs and drops blank groups.
        let check = engine
            .create_check(
                &koma.uid,
                CreateCheckInput {
                    title: "Split Inbox Check".to_string(),
                    sections: Some(CheckSections {
                        main: vec![CheckGroup {
                            header: Some(" Core Flow ".to_string()),
                            items: vec![
                                CheckItem {
                                    id: "custom-a".to_string(),
                                    text: " Click row ".to_string(),
                                    expected: Some(" Toggles passed ".to_string()),
                                },
                                CheckItem {
                                    id: "custom-a".to_string(), // duplicate -> gets auto ID
                                    text: "Right-click row".to_string(),
                                    expected: None,
                                },
                            ],
                        }],
                        sub: vec![CheckGroup {
                            header: Some("Edge Cases".to_string()),
                            items: vec![CheckItem {
                                id: String::new(),
                                text: "Resize narrow".to_string(),
                                expected: Some("No overlap".to_string()),
                            }],
                        }],
                    }),
                    tasks: Some(vec![task.task.id.clone()]),
                    ..Default::default()
                },
            )
            .unwrap();

        let secs = check.sections.as_ref().unwrap();
        assert_eq!(secs.main[0].header.as_deref(), Some("Core Flow"));
        assert_eq!(secs.main[0].items[0].id, "custom-a");
        assert_eq!(secs.main[0].items[0].text, "Click row");
        assert_eq!(
            secs.main[0].items[0].expected.as_deref(),
            Some("Toggles passed")
        );
        assert_eq!(secs.main[0].items[1].id, "m-1");
        assert_eq!(secs.sub[0].items[0].id, "s-1");

        // Record a Failed run with a per-item note and send_back_tasks.
        let after_fail = engine
            .record_check_run(
                &koma.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Failed,
                    evidence: "One chord misfired.".to_string(),
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    item_results: Some(vec![
                        RecordRunItemInput {
                            item_id: "custom-a".to_string(),
                            status: CheckItemStatus::Passed,
                            tier: None,
                            header: None,
                            text: None,
                            expected: None,
                            note: None,
                        },
                        RecordRunItemInput {
                            item_id: "m-1".to_string(),
                            status: CheckItemStatus::Failed,
                            tier: None,
                            header: None,
                            text: None,
                            expected: None,
                            note: Some("Context menu still opened".to_string()),
                        },
                    ]),
                    quick_validated: None,
                    send_back_tasks: Some(vec![task.task.id.clone()]),
                },
            )
            .unwrap();
        let fail_run = &after_fail.runs[0];
        assert_eq!(fail_run.item_results.len(), 3);
        assert_eq!(fail_run.item_results[0].status, CheckItemStatus::Passed);
        assert_eq!(fail_run.item_results[1].status, CheckItemStatus::Failed);
        assert_eq!(
            fail_run.item_results[1].note.as_deref(),
            Some("Context menu still opened")
        );
        assert_eq!(fail_run.item_results[2].status, CheckItemStatus::Untested);
        let bounced = engine.get_task(&task.task.id, Some(&koma.uid)).unwrap();
        assert!(
            bounced
                .task
                .comments
                .last()
                .unwrap()
                .body
                .contains("- [Main] [Core Flow] Right-click row\n  > Context menu still opened")
        );

        // Editing the check later does NOT mutate the historical run snapshot.
        engine
            .update_check(
                &koma.uid,
                &check.id,
                UpdateCheckInput {
                    sections: Some(CheckSections {
                        main: vec![CheckGroup {
                            header: None,
                            items: vec![CheckItem {
                                id: "m-new".to_string(),
                                text: "Completely rewritten step".to_string(),
                                expected: None,
                            }],
                        }],
                        sub: vec![CheckGroup {
                            header: None,
                            items: vec![CheckItem {
                                id: "s-new".to_string(),
                                text: "Skipped edge case".to_string(),
                                expected: None,
                            }],
                        }],
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        let reloaded = engine.list_checks(&koma.uid).unwrap();
        assert_eq!(
            reloaded[0].check.runs[0].item_results[1].text,
            "Right-click row"
        );

        // Move back to review and record a Main-only Passed run -> clears outstanding_for while keeping Sub Untested.
        engine
            .update_task(
                &task.task.id,
                Some(&koma.uid),
                UpdateTaskInput {
                    status: Some("review".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let after_pass = engine
            .record_check_run(
                &koma.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Passed,
                    evidence: String::new(),
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    item_results: Some(vec![RecordRunItemInput {
                        item_id: "m-new".to_string(),
                        status: CheckItemStatus::Passed,
                        tier: None,
                        header: None,
                        text: None,
                        expected: None,
                        note: None,
                    }]),
                    quick_validated: None,
                    send_back_tasks: None,
                },
            )
            .unwrap();
        let pass_run = after_pass.runs.last().unwrap();
        assert_eq!(pass_run.item_results[0].status, CheckItemStatus::Passed);
        assert_eq!(pass_run.item_results[1].status, CheckItemStatus::Untested);
        assert!(
            engine.list_checks(&koma.uid).unwrap()[0]
                .outstanding_for
                .is_empty()
        );
    }

    #[test]
    fn legacy_v1_check_deserializes_and_quick_validate_marks_items_untested() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Koma");
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine.init_project(&root, "Koma", "KOMA").unwrap();

        let legacy: Check = serde_json::from_str(
            r#"{
              "schema_version": 1,
              "id": "legacy-check",
              "title": "Legacy Check",
              "steps": "1. Open settings.\n2. Toggle dark mode.",
              "expected": "Theme switches cleanly.",
              "tasks": [],
              "runs": [
                {
                  "id": "r1",
                  "result": "passed",
                  "evidence": "Old run",
                  "author": "Fuzen",
                  "author_type": "human",
                  "ran_at": "2026-12-01T00:00:00Z"
                }
              ],
              "created_at": "2026-12-01T00:00:00Z",
              "updated_at": "2026-12-01T00:00:00Z"
            }"#,
        )
        .unwrap();
        engine
            .db()
            .upsert_project_check(&koma.uid, &legacy)
            .unwrap();

        let list = engine.list_checks(&koma.uid).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].check.sections.is_none());
        assert!(list[0].check.runs[0].item_results.is_empty());
        assert!(!list[0].check.runs[0].quick_validated);

        let updated = engine
            .record_check_run(
                &koma.uid,
                "legacy-check",
                RecordRunInput {
                    result: CheckResult::Passed,
                    evidence: "Validated when marking the task Done.".to_string(),
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    item_results: None,
                    quick_validated: Some(true),
                    send_back_tasks: None,
                },
            )
            .unwrap();
        let latest = updated.runs.last().unwrap();
        assert!(latest.quick_validated);
        assert_eq!(latest.item_results.len(), 2);
        assert_eq!(latest.item_results[0].text, "Open settings.");
        assert_eq!(latest.item_results[0].status, CheckItemStatus::Untested);
        assert_eq!(latest.item_results[1].text, "Toggle dark mode.");
        assert_eq!(latest.item_results[1].status, CheckItemStatus::Untested);
    }

    #[test]
    fn send_back_attaches_structured_check_return_and_indented_markdown() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("Koma");
        let engine = Engine::open_in_memory().unwrap();
        let koma = engine.init_project(&root, "Koma", "KOMA").unwrap();
        let task = engine
            .create_task(CreateTaskInput {
                project_uid: koma.uid.clone(),
                title: "Verify landscape sidebar".to_string(),
                status: Some("review".to_string()),
                ..Default::default()
            })
            .unwrap();
        let check = engine
            .create_check(
                &koma.uid,
                CreateCheckInput {
                    title: "Landscape Sidebar Check".to_string(),
                    sections: Some(CheckSections {
                        main: vec![CheckGroup {
                            header: Some("Sidebar".to_string()),
                            items: vec![CheckItem {
                                id: "m1".to_string(),
                                text: "Collapse on entry.".to_string(),
                                expected: None,
                            }],
                        }],
                        sub: vec![CheckGroup {
                            header: None,
                            items: vec![CheckItem {
                                id: "s1".to_string(),
                                text: "Reverse landscape.".to_string(),
                                expected: None,
                            }],
                        }],
                    }),
                    tasks: Some(vec![task.task.id.clone()]),
                    ..Default::default()
                },
            )
            .unwrap();

        let updated_check = engine
            .record_check_run(
                &koma.uid,
                &check.id,
                RecordRunInput {
                    result: CheckResult::Failed,
                    evidence: "Needs polish.".to_string(),
                    author: "Fuzen".to_string(),
                    author_type: AuthorType::Human,
                    item_results: Some(vec![
                        RecordRunItemInput {
                            item_id: "m1".to_string(),
                            tier: Some(CheckTier::Main),
                            header: Some("Sidebar".to_string()),
                            text: Some("Collapse on entry.".to_string()),
                            expected: None,
                            status: CheckItemStatus::Failed,
                            note: Some("Line 1\nLine 2".to_string()),
                        },
                        RecordRunItemInput {
                            item_id: "s1".to_string(),
                            tier: Some(CheckTier::Sub),
                            header: None,
                            text: Some("Reverse landscape.".to_string()),
                            expected: None,
                            status: CheckItemStatus::Failed,
                            note: Some("   ".to_string()),
                        },
                    ]),
                    quick_validated: None,
                    send_back_tasks: Some(vec![task.task.id.clone()]),
                },
            )
            .unwrap();

        let fetched = engine.get_task(&task.task.id, Some(&koma.uid)).unwrap();
        let comment = fetched.task.comments.last().unwrap();
        let meta = comment
            .check_return
            .as_ref()
            .expect("check_return metadata");
        assert_eq!(meta.check_id, check.id);
        assert_eq!(meta.check_title, "Landscape Sidebar Check");
        assert_eq!(meta.run_id, updated_check.runs.last().unwrap().id);
        assert_eq!(meta.result, CheckResult::Failed);
        assert_eq!(meta.evidence.as_deref(), Some("Needs polish."));
        assert_eq!(meta.failed_items.len(), 2);
        assert_eq!(meta.failed_items[0].tier, CheckTier::Main);
        assert_eq!(meta.failed_items[0].header.as_deref(), Some("Sidebar"));
        assert_eq!(meta.failed_items[0].note.as_deref(), Some("Line 1\nLine 2"));
        assert_eq!(meta.failed_items[1].tier, CheckTier::Sub);
        assert_eq!(meta.failed_items[1].header, None);
        assert_eq!(meta.failed_items[1].note, None);
        assert_eq!(
            comment.body,
            "**Sent Back by Check:** Landscape Sidebar Check (Failed)\n\nNeeds polish.\n\n**Failed items:**\n- [Main] [Sidebar] Collapse on entry.\n  > Line 1\n  > Line 2\n- [Sub] Reverse landscape."
        );
    }
}

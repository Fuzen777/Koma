//! Domain structs, enums, defaults, and validation rules exported to TypeScript via `ts-rs`.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;

use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use crate::checks::{CheckResult, CheckTier};
use crate::error::{KomaError, KomaResult};
use crate::id::{parse_id, validate_prefix};
use crate::inheritance::{GlobalTaxonomy, InheritanceState, ProjectOverrides};

pub const CURRENT_SCHEMA_VERSION: u32 = 1;
pub const MIN_PRIORITY: u8 = 1;
pub const MAX_PRIORITY: u8 = 10;
pub const DEFAULT_PRIORITY: u8 = 5;
pub const DEFAULT_DONE_BOARD_DAYS: u32 = 14;
pub const DEFAULT_DONE_BOARD_LIMIT: u32 = 15;
/// Lines of a task title shown on board cards before it is cut off.
pub const DEFAULT_CARD_TITLE_LINES: u32 = 4;
pub const DEFAULT_NEW_TASK_SHORTCUT: &str = "ctrl+n";

fn default_card_title_lines() -> u32 {
    DEFAULT_CARD_TITLE_LINES
}

fn default_sidebar_badge_groups() -> Vec<StatusGroup> {
    vec![StatusGroup::Review]
}

fn default_new_task_shortcut() -> String {
    DEFAULT_NEW_TASK_SHORTCUT.to_string()
}

pub const LABEL_QUICK_WIN: &str = "quick-win";
/// Type ID of concerns: observations to watch, kept off the board and out of the ready queue.
pub const CONCERN_TYPE_ID: &str = "concern";
/// Filter value matching tasks that belong to no subproject.
pub const SUBPROJECT_NONE: &str = "none";
/// Worth doing only once something proves it necessary (formerly If Necessary).
pub const LABEL_CONDITIONAL: &str = "conditional";
/// Not decided yet whether it is worth doing (formerly the In Consideration status and label).
pub const LABEL_MAYBE: &str = "maybe";
/// Decided, but not now (formerly the Later status).
pub const LABEL_LATER: &str = "later";
/// The task has open design decisions.
pub const LABEL_DESIGN: &str = "design";
/// Design is settled: an agent can pick the task up without a talk.
pub const LABEL_AGENT_READY: &str = "agent-ready";
pub const LABEL_BREAKING_CHANGE: &str = "breaking-change";
pub const LABEL_EPIC: &str = "epic";
pub const LABEL_MILESTONE: &str = "milestone";
/// The task's goal keeps moving, so it is worked on in passes and never finished. Kept out of the
/// ready queue; a pass is a comment starting with `**Pass**` (`koma/src/ongoing.ts`).
pub const LABEL_ONGOING: &str = "ongoing";
/// First line of a comment that records a pass.
const PASS_COMMENT_HEADING: &str = "**Pass**";

/// True for a task worked on in passes, which is never finished.
pub(crate) fn is_ongoing(task: &Task) -> bool {
    task.labels
        .iter()
        .any(|label| label.eq_ignore_ascii_case(LABEL_ONGOING))
}

/// When the latest pass was logged on a task.
pub(crate) fn last_pass_at(task: &Task) -> Option<&str> {
    task.comments
        .iter()
        .filter(|comment| {
            comment.body.trim_start().lines().next().map(str::trim) == Some(PASS_COMMENT_HEADING)
        })
        .map(|comment| comment.created_at.as_str())
        .max()
}
/// Set by Send Back and dropped when the task returns to Review or is Done. Never offered in label
/// lists: it only shows on a task that has it.
pub const LABEL_SENT_BACK: &str = "sent-back";
/// The one built-in parked status: "not now"; a label says why.
pub const PARKED_STATUS_ID: &str = "parked";

/// Who authored a task comment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AuthorType {
    Human,
    Agent,
}

/// One failed step snapshot carried on a `Sent Back by Check` comment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckReturnItem {
    pub tier: CheckTier,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub header: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub note: Option<String>,
}

/// Structured payload attached to a `Sent Back by Check` comment for rich Task Drawer rendering.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CheckReturnComment {
    pub check_id: String,
    pub check_title: String,
    pub run_id: String,
    pub result: CheckResult,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub evidence: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<CheckReturnItem>>", optional)]
    pub failed_items: Vec<CheckReturnItem>,
}

/// Linear-style chronological comment stored inside a task JSON file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Comment {
    pub id: String,
    pub author: String,
    pub author_type: AuthorType,
    pub body: String,
    pub created_at: String,
    pub updated_at: String,
    /// GitHub comment ID once this comment was posted to the linked issue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub github_comment_id: Option<u64>,
    /// Reasoning effort the agent ran at (`low`, `high`, `xhigh`…), when its environment states it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reasoning_effort: Option<String>,
    /// Structured metadata when this comment was generated by sending a task back from a check.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub check_return: Option<CheckReturnComment>,
}

/// Longest reasoning effort name accepted.
const REASONING_EFFORT_MAX_LEN: usize = 24;

/// Cleans up a reported reasoning effort: trimmed and lowercase, `None` when blank. Any single
/// word is accepted, since each harness names its own levels.
pub fn normalize_reasoning_effort(value: Option<&str>) -> KomaResult<Option<String>> {
    let effort = value.unwrap_or_default().trim().to_lowercase();
    if effort.is_empty() {
        return Ok(None);
    }
    let is_word = effort
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !is_word || effort.len() > REASONING_EFFORT_MAX_LEN {
        return Err(KomaError::Validation(format!(
            "Reasoning effort must be one word such as low, medium, high, xhigh or max (got '{effort}')"
        )));
    }
    Ok(Some(effort))
}

/// Fixed semantic bucket enabling global views and agent logic across custom project statuses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum StatusGroup {
    Triage,
    Pending,
    Active,
    Review,
    Done,
    Parked,
}

/// Per-project workflow status definition mapped to a fixed semantic group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct StatusDef {
    pub id: String,
    pub label: String,
    pub group: StatusGroup,
    pub visible_on_board: bool,
    pub order: u32,
    /// Optional color: a palette key (e.g. `blue`) or `#rrggbb` hex; omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<String>,
}

/// Task category definition (e.g., `bug`, `feature`, `improvement`, `task`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TypeDef {
    pub id: String,
    pub label: String,
    /// Optional color: a palette key (e.g. `blue`) or `#rrggbb` hex; omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<String>,
}

/// Tag label definition.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LabelDef {
    pub id: String,
    pub label: String,
    /// Optional color: a palette key (e.g. `blue`) or `#rrggbb` hex; omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<String>,
    /// Ephemeral labels stay visible in task rows/pickers only while at least one non-Done task carries them.
    /// Omitted from JSON when false.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ephemeral: bool,
}

/// Prefix marking a project or subproject icon as a project-relative file path (`file:<relpath>`).
pub const FILE_ICON_PREFIX: &str = "file:";

/// Supported file extensions for custom project and subproject icons.
pub const SUPPORTED_ICON_EXTENSIONS: [&str; 4] = ["ico", "exe", "png", "svg"];

/// Validates an optional Lucide icon name (PascalCase) or project-relative file icon (`file:<relpath>`).
pub(crate) fn validate_optional_icon(what: &str, icon: Option<&str>) -> KomaResult<()> {
    let Some(icon) = icon else {
        return Ok(());
    };
    if let Some(rel) = icon.strip_prefix(FILE_ICON_PREFIX) {
        if rel.is_empty()
            || rel.len() > 512
            || rel.contains('\\')
            || rel.contains('\0')
            || rel.contains(':')
            || rel.starts_with('/')
        {
            return Err(KomaError::Validation(format!(
                "{what} file icon must be a clean project-relative path starting with '{FILE_ICON_PREFIX}', got '{icon}'"
            )));
        }
        let segments: Vec<&str> = rel.split('/').collect();
        if segments
            .iter()
            .any(|s| s.is_empty() || *s == "." || *s == "..")
        {
            return Err(KomaError::Validation(format!(
                "{what} file icon path cannot contain empty segments or traversal ('..'), got '{icon}'"
            )));
        }
        let path = std::path::Path::new(rel);
        if path.components().any(|c| {
            matches!(
                c,
                std::path::Component::ParentDir
                    | std::path::Component::RootDir
                    | std::path::Component::Prefix(_)
                    | std::path::Component::CurDir
            )
        }) {
            return Err(KomaError::Validation(format!(
                "{what} file icon must be a project-relative path without traversal, got '{icon}'"
            )));
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if !SUPPORTED_ICON_EXTENSIONS.contains(&ext.as_str()) {
            return Err(KomaError::Validation(format!(
                "{what} file icon must be one of {}, got '{icon}'",
                SUPPORTED_ICON_EXTENSIONS.join(", ")
            )));
        }
        return Ok(());
    }
    if icon.is_empty() || icon.len() > 64 || !icon.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(KomaError::Validation(format!(
            "{what} icon must be a Lucide icon name or '{FILE_ICON_PREFIX}<path>', got '{icon}'"
        )));
    }
    Ok(())
}

/// Part of a project (e.g. a main app, an Android app, a companion script) that a task can belong to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SubprojectDef {
    pub id: String,
    pub name: String,
    /// Folder relative to the project root, given to agents as context.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folder: Option<String>,
    /// Short description given to agents as context.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub description: Option<String>,
    /// Lucide icon name (PascalCase) or project-relative file icon (`file:<relpath>`); omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<String>,
    /// Archived subprojects leave the sidebar, new-task pickers, and `koma prime`, while tasks keep their tag.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub archived: bool,
}

/// Generates a unique slugified subproject ID from `name`, avoiding the reserved `"none"` ID
/// and any existing IDs (case-insensitive). Mirrors `subprojectIdFromName` in the frontend.
pub fn subproject_id_from_name(name: &str, existing: &[SubprojectDef]) -> String {
    let mut base = String::new();
    let mut prev_dash = false;
    for ch in name.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            base.push(ch);
            prev_dash = false;
        } else if !base.is_empty() && !prev_dash {
            base.push('-');
            prev_dash = true;
        }
    }
    while base.ends_with('-') {
        base.pop();
    }
    if base.is_empty() {
        base = "subproject".to_string();
    }
    let safe_base = if base.eq_ignore_ascii_case(SUBPROJECT_NONE) {
        format!("{base}-1")
    } else {
        base
    };
    let mut candidate = safe_base.clone();
    let mut suffix = 2_u32;
    while existing
        .iter()
        .any(|sub| sub.id.eq_ignore_ascii_case(&candidate))
    {
        candidate = format!("{safe_base}-{suffix}");
        suffix += 1;
    }
    candidate
}

/// Input entry for adding a subproject through `Engine::update_project`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AddSubprojectInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
}

/// Explicit policy for tasks still assigned to a subproject being removed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubprojectTaskHandling {
    Clear,
}

/// Input entry for editing an existing subproject (`id` stays immutable).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateSubprojectInput {
    #[serde(alias = "target")]
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub folder: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub icon: Option<Option<String>>,
    #[serde(default)]
    pub archived: Option<bool>,
}

/// Input entry for removing a subproject, with explicit task reassignment/clearing options.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RemoveSubprojectInput {
    #[serde(alias = "target")]
    pub id: String,
    #[serde(default)]
    pub on_tasks: Option<SubprojectTaskHandling>,
    #[serde(default)]
    pub move_to: Option<String>,
}

/// Batch patch for adding, updating, and removing a project's subprojects atomically.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubprojectsPatch {
    #[serde(default)]
    pub add: Vec<AddSubprojectInput>,
    #[serde(default)]
    pub update: Vec<UpdateSubprojectInput>,
    #[serde(default)]
    pub remove: Vec<RemoveSubprojectInput>,
}

impl SubprojectsPatch {
    pub fn is_empty(&self) -> bool {
        self.add.is_empty() && self.update.is_empty() && self.remove.is_empty()
    }

    pub fn has_removals(&self) -> bool {
        !self.remove.is_empty()
    }
}

/// Patch input for `Engine::update_project` and the `koma_update_project` MCP tool.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateProjectInput {
    #[serde(default)]
    pub subprojects: Option<SubprojectsPatch>,
}

/// Summary returned by `Engine::update_project`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateProjectResult {
    pub project_uid: String,
    pub project_name: String,
    pub project_prefix: String,
    pub subprojects: Vec<SubprojectDef>,
    pub added: Vec<String>,
    pub updated: Vec<String>,
    pub removed: Vec<String>,
    pub tasks_updated: usize,
    pub templates_updated: usize,
}

/// Task and file-folder counts for a subproject about to be deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SubprojectDeletePreview {
    pub subproject_id: String,
    pub total_tasks: u32,
    pub open_tasks: u32,
    pub parked_tasks: u32,
    pub done_tasks: u32,
    pub non_done_files_count: u32,
    pub done_files_count: u32,
}

/// How tasks assigned to a deleted subproject should be handled (UI & CLI only).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum DeleteSubprojectTasks {
    Clear,
    Move {
        target: String,
    },
    Delete {
        #[serde(default)]
        include_done: bool,
        #[serde(default)]
        delete_files: bool,
    },
}

/// Input for deleting a subproject through the desktop app or CLI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DeleteSubprojectInput {
    pub subproject_id: String,
    pub tasks: DeleteSubprojectTasks,
}

/// Summary returned by `Engine::delete_subproject`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DeleteSubprojectResult {
    pub project: ProjectSummary,
    pub removed_subproject_id: String,
    pub tasks_reassigned: u32,
    pub tasks_deleted: u32,
    pub task_files_deleted: u32,
    pub templates_updated: u32,
}

/// Where a project's version lives: a file relative to the project folder and an optional regex
/// whose first capture group is the version (known files need none).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct VersionSource {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pattern: Option<String>,
}

/// One changelog publish: the version written (if known) and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ChangelogPublish {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub version: Option<String>,
    pub published_at: String,
}

/// Reusable task template (global or project-specific).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Template {
    pub id: String,
    pub name: String,
    pub title_prefix: Option<String>,
    pub default_type: Option<String>,
    pub default_status: Option<String>,
    pub default_priority: Option<u8>,
    #[serde(default)]
    pub default_labels: Vec<String>,
    pub body: String,
    /// Creates the task with an empty description when the body was left exactly as the template wrote it.
    /// Omitted from files when off, so existing templates keep their stored shape.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub discard_untouched_body: bool,
    /// Turns the body's Markdown headings into fixed sections filled like a form (see `template_structure`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub enforce_structure: bool,
    /// With Enforce Structure, sections left empty are not written into the task.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub allow_empty_headers: bool,
    /// Subproject ID set on tasks created from this template (project templates only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub default_subproject: Option<String>,
    /// Check templates each task created from this one starts with a check from, by ID.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub checks: Vec<String>,
}

/// Project configuration persisted at `<project>/.tasks/project.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ProjectConfig {
    pub schema_version: u32,
    pub name: String,
    pub prefix: String,
    pub next_id: u32,
    pub default_template: Option<String>,
    /// Template for follow-ups to done tasks; wins over the global one. Left out of the file when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub follow_up_template: Option<String>,
    /// Status a new task gets when neither the request nor its template sets one; wins over the
    /// global setting. Left out of the file when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub new_task_status: Option<String>,
    /// Type a new task gets when neither the request nor its template sets one; wins over the
    /// global setting. Left out of the file when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub new_task_type: Option<String>,
    pub types: Vec<TypeDef>,
    pub statuses: Vec<StatusDef>,
    pub labels: Vec<LabelDef>,
    #[serde(default)]
    pub templates: Vec<Template>,
    /// Reusable checklists only this project uses (see `check_templates`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<crate::check_templates::CheckTemplate>>")]
    pub check_templates: Vec<crate::check_templates::CheckTemplate>,
    /// Parts of the project a task can belong to; omitted from the file when empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<SubprojectDef>>")]
    pub subprojects: Vec<SubprojectDef>,
    /// Lucide icon name (PascalCase, e.g. `BookOpen`) or project-relative file icon (`file:<relpath>`); omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<String>,
    /// Project color: a palette key (e.g. `blue`) or a `#rrggbb` hex; omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<String>,
    /// GitHub Issues sync; off while unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub github: Option<crate::github::GithubSettings>,
    /// Version file read to stamp tasks; the Changelog feature stays inactive while unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub version_source: Option<VersionSource>,
    /// Past changelog publishes, oldest first; the next one defaults to everything done since the last.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<ChangelogPublish>>")]
    pub changelog_publishes: Vec<ChangelogPublish>,
    /// Relative path to the project's user-facing changelog file; defaults to `CHANGELOG.md` when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub changelog_path: Option<String>,
    /// Project-specific instructions for agents, in Markdown, written at the end of Koma's
    /// section in the project's `AGENTS.md`; omitted when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub agent_notes: Option<String>,
    /// Opts this project out of `AppSettings.global_agent_notes`; omitted from `project.json` when false.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub skip_global_agent_notes: bool,
    /// How this project follows the global configuration (KOMA-061). Absent until the project is
    /// reviewed; then `statuses`, `types` and `labels` above are a generated snapshot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub overrides: Option<ProjectOverrides>,
    /// A project template: a board that new projects are copied from, kept out of every listing of
    /// projects and tasks (see `project_templates`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub is_template: bool,
}

/// Named hues of the shared app palette a project color may use (besides a `#rrggbb` hex).
pub const PALETTE_COLORS: [&str; 12] = [
    "red", "orange", "amber", "yellow", "lime", "green", "teal", "cyan", "blue", "indigo",
    "violet", "pink",
];

pub(crate) fn is_valid_color(color: &str) -> bool {
    PALETTE_COLORS.contains(&color)
        || (color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|c| c.is_ascii_hexdigit()))
}

pub(crate) fn validate_optional_color(what: &str, color: Option<&str>) -> KomaResult<()> {
    if let Some(color) = color
        && !is_valid_color(color)
    {
        return Err(KomaError::Validation(format!(
            "{what} color must be a palette name ({}) or #rrggbb, got '{color}'",
            PALETTE_COLORS.join(", ")
        )));
    }
    Ok(())
}

impl ProjectConfig {
    /// Builds a valid default project configuration with standard types, 7 statuses across 6 groups, and built-in labels.
    pub fn default_for(name: impl Into<String>, prefix: impl Into<String>) -> KomaResult<Self> {
        let name = name.into().trim().to_string();
        let prefix = prefix.into().trim().to_string();
        let config = Self {
            schema_version: CURRENT_SCHEMA_VERSION,
            name,
            prefix,
            next_id: 1,
            default_template: None,
            follow_up_template: None,
            new_task_status: None,
            new_task_type: None,
            types: default_types(),
            statuses: default_statuses(),
            labels: default_labels(),
            templates: Vec::new(),
            check_templates: Vec::new(),
            subprojects: Vec::new(),
            icon: None,
            color: None,
            github: None,
            version_source: None,
            changelog_publishes: Vec::new(),
            changelog_path: None,
            agent_notes: None,
            skip_global_agent_notes: false,
            overrides: None,
            is_template: false,
        };
        config.validate()?;
        Ok(config)
    }

    /// Validates project config schema version, identity fields, statuses, and templates.
    pub fn validate(&self) -> KomaResult<()> {
        if self.schema_version == 0 || self.schema_version > CURRENT_SCHEMA_VERSION {
            return Err(KomaError::UnsupportedSchemaVersion {
                found: self.schema_version,
                max_supported: CURRENT_SCHEMA_VERSION,
            });
        }
        if self.name.trim().is_empty() {
            return Err(KomaError::Validation(
                "Project name cannot be empty".to_string(),
            ));
        }
        validate_prefix(&self.prefix)?;
        validate_optional_icon("Project", self.icon.as_deref())?;
        validate_optional_color("Project", self.color.as_deref())?;
        if self.next_id == 0 {
            return Err(KomaError::Validation(
                "Project next_id must be at least 1".to_string(),
            ));
        }
        if self.types.is_empty() {
            return Err(KomaError::Validation(
                "Project must define at least one task type".to_string(),
            ));
        }
        if self.statuses.is_empty() {
            return Err(KomaError::Validation(
                "Project must define at least one status".to_string(),
            ));
        }

        let mut seen_types = HashSet::new();
        for item in &self.types {
            if item.id.trim().is_empty() || item.label.trim().is_empty() {
                return Err(KomaError::Validation(
                    "Project type id and label cannot be empty".to_string(),
                ));
            }
            validate_optional_color("Project type", item.color.as_deref())?;
            if !seen_types.insert(item.id.to_ascii_lowercase()) {
                return Err(KomaError::Validation(format!(
                    "Duplicate project type id: {}",
                    item.id
                )));
            }
        }

        let mut seen_statuses = HashSet::new();
        for status in &self.statuses {
            if status.id.trim().is_empty() || status.label.trim().is_empty() {
                return Err(KomaError::Validation(
                    "Project status id and label cannot be empty".to_string(),
                ));
            }
            validate_optional_color("Project status", status.color.as_deref())?;
            if !seen_statuses.insert(status.id.to_ascii_lowercase()) {
                return Err(KomaError::Validation(format!(
                    "Duplicate project status id: {}",
                    status.id
                )));
            }
        }

        for label in &self.labels {
            validate_optional_color("Project label", label.color.as_deref())?;
        }

        for template in &self.templates {
            if let Some(priority) = template.default_priority {
                validate_priority(priority)?;
            }
        }

        let mut seen_subprojects = HashSet::new();
        for sub in &self.subprojects {
            if sub.id.trim().is_empty() || sub.name.trim().is_empty() {
                return Err(KomaError::Validation(
                    "Subproject id and name cannot be empty".to_string(),
                ));
            }
            if sub.id.eq_ignore_ascii_case(SUBPROJECT_NONE) {
                return Err(KomaError::Validation(format!(
                    "'{SUBPROJECT_NONE}' is reserved and cannot be a subproject id"
                )));
            }
            if !seen_subprojects.insert(sub.id.to_ascii_lowercase()) {
                return Err(KomaError::Validation(format!(
                    "Duplicate subproject id: {}",
                    sub.id
                )));
            }
            validate_optional_icon("Subproject", sub.icon.as_deref())?;
        }

        if let Some(path) = self.changelog_path.as_deref() {
            let trimmed = path.trim();
            if trimmed.is_empty() {
                return Err(KomaError::Validation(
                    "Changelog path cannot be empty".to_string(),
                ));
            }
            let rel = std::path::Path::new(trimmed);
            if rel.is_absolute()
                || rel.components().any(|c| {
                    matches!(
                        c,
                        std::path::Component::ParentDir
                            | std::path::Component::Prefix(_)
                            | std::path::Component::RootDir
                    )
                })
            {
                return Err(KomaError::Validation(format!(
                    "Changelog path must be a relative path inside the project: {trimmed}"
                )));
            }
        }

        Ok(())
    }

    /// Looks up a status definition by ID (case-insensitive).
    pub fn status_def(&self, status_id: &str) -> Option<&StatusDef> {
        self.statuses
            .iter()
            .find(|s| s.id.eq_ignore_ascii_case(status_id.trim()))
    }

    /// Resolves the semantic group for a status ID (case-insensitive).
    pub fn status_group_of(&self, status_id: &str) -> Option<StatusGroup> {
        self.status_def(status_id).map(|s| s.group)
    }

    /// Finds a subproject by ID or name (case-insensitive).
    pub fn subproject(&self, id_or_name: &str) -> Option<&SubprojectDef> {
        let needle = id_or_name.trim();
        self.subprojects
            .iter()
            .find(|s| s.id.eq_ignore_ascii_case(needle) || s.name.eq_ignore_ascii_case(needle))
    }

    /// Checks whether a task type ID exists in this project (case-insensitive).
    pub fn has_type(&self, type_id: &str) -> bool {
        self.types
            .iter()
            .any(|t| t.id.eq_ignore_ascii_case(type_id.trim()))
    }
}

/// Validates a priority rating on the 1..=10 scale (`10 = Highest`, `1 = Lowest`).
pub fn validate_priority(priority: u8) -> KomaResult<()> {
    if !(MIN_PRIORITY..=MAX_PRIORITY).contains(&priority) {
        return Err(KomaError::Validation(format!(
            "Priority must be between {MIN_PRIORITY} and {MAX_PRIORITY}, got {priority}"
        )));
    }
    Ok(())
}

/// Returns the default task type definitions seeded into newly initialized projects.
pub fn default_types() -> Vec<TypeDef> {
    [
        ("feature", "Feature"),
        ("bug", "Bug"),
        ("improvement", "Improvement"),
        ("task", "Task"),
        ("chore", "Chore"),
        ("docs", "Docs"),
        ("idea", "Idea"),
        ("concern", "Concern"),
    ]
    .into_iter()
    .map(|(id, label)| TypeDef {
        id: id.to_string(),
        label: label.to_string(),
        color: None,
    })
    .collect()
}

/// Status a new task gets when nothing else sets one.
pub const DEFAULT_NEW_TASK_STATUS: &str = "pending";
/// Type a new task gets when nothing else sets one.
pub const DEFAULT_NEW_TASK_TYPE: &str = "feature";

/// The status and type a new task gets when neither the request nor its template sets them: the
/// project's choice, else the global one, else Pending and Feature; a choice the project doesn't
/// have falls through to its first Pending status and first type.
pub fn new_task_defaults(config: &ProjectConfig, settings: &AppSettings) -> (String, String) {
    let status = [
        config.new_task_status.as_deref(),
        settings.new_task_status.as_deref(),
        Some(DEFAULT_NEW_TASK_STATUS),
    ]
    .into_iter()
    .flatten()
    .find_map(|id| {
        config
            .statuses
            .iter()
            .find(|s| s.id.eq_ignore_ascii_case(id))
    })
    .or_else(|| {
        config
            .statuses
            .iter()
            .find(|s| s.group == StatusGroup::Pending)
    })
    .or_else(|| config.statuses.first())
    .map_or_else(|| DEFAULT_NEW_TASK_STATUS.to_string(), |s| s.id.clone());
    let task_type = [
        config.new_task_type.as_deref(),
        settings.new_task_type.as_deref(),
        Some(DEFAULT_NEW_TASK_TYPE),
    ]
    .into_iter()
    .flatten()
    .find_map(|id| config.types.iter().find(|t| t.id.eq_ignore_ascii_case(id)))
    .or_else(|| config.types.first())
    .map_or_else(|| DEFAULT_NEW_TASK_TYPE.to_string(), |t| t.id.clone());
    (status, task_type)
}

/// Returns the 6 default statuses, one per semantic group.
pub fn default_statuses() -> Vec<StatusDef> {
    vec![
        StatusDef {
            id: "triage".to_string(),
            label: "Triage".to_string(),
            group: StatusGroup::Triage,
            visible_on_board: true,
            order: 0,
            color: None,
        },
        StatusDef {
            id: "pending".to_string(),
            label: "Pending".to_string(),
            group: StatusGroup::Pending,
            visible_on_board: true,
            order: 1,
            color: None,
        },
        StatusDef {
            id: "current".to_string(),
            label: "In Progress".to_string(),
            group: StatusGroup::Active,
            visible_on_board: true,
            order: 2,
            color: None,
        },
        StatusDef {
            id: "review".to_string(),
            label: "Review".to_string(),
            group: StatusGroup::Review,
            visible_on_board: true,
            order: 3,
            color: None,
        },
        StatusDef {
            id: "done".to_string(),
            label: "Done".to_string(),
            group: StatusGroup::Done,
            visible_on_board: true,
            order: 4,
            color: None,
        },
        StatusDef {
            id: PARKED_STATUS_ID.to_string(),
            label: "Parked".to_string(),
            group: StatusGroup::Parked,
            visible_on_board: false,
            order: 5,
            color: None,
        },
    ]
}

/// Returns the built-in labels seeded into newly initialized projects.
pub fn default_labels() -> Vec<LabelDef> {
    [
        (LABEL_QUICK_WIN, "Quick Win"),
        (LABEL_CONDITIONAL, "Conditional"),
        (LABEL_MAYBE, "Maybe"),
        (LABEL_LATER, "Later"),
        (LABEL_DESIGN, "Design"),
        (LABEL_AGENT_READY, "Agent Ready"),
        (LABEL_BREAKING_CHANGE, "Breaking Change"),
        (LABEL_EPIC, "Epic"),
        (LABEL_MILESTONE, "Milestone"),
        (LABEL_ONGOING, "Ongoing"),
        (LABEL_SENT_BACK, "Sent Back"),
    ]
    .into_iter()
    .map(|(id, label)| LabelDef {
        id: id.to_string(),
        label: label.to_string(),
        color: None,
        ephemeral: false,
    })
    .collect()
}

/// Agent-estimated size of a task, smallest first. Not numeric so it never reads as a second priority.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Effort {
    Xs,
    S,
    M,
    L,
    Xl,
}

impl Effort {
    pub const ALL: [Effort; 5] = [Effort::Xs, Effort::S, Effort::M, Effort::L, Effort::Xl];

    /// Short uppercase label (`XS` … `XL`) used by the CLI and the UI.
    pub fn label(self) -> &'static str {
        match self {
            Effort::Xs => "XS",
            Effort::S => "S",
            Effort::M => "M",
            Effort::L => "L",
            Effort::Xl => "XL",
        }
    }

    /// Parses `xs`, `s`, `m`, `l` or `xl` (case-insensitive).
    pub fn parse(raw: &str) -> KomaResult<Self> {
        let needle = raw.trim();
        Self::ALL
            .into_iter()
            .find(|effort| effort.label().eq_ignore_ascii_case(needle))
            .ok_or_else(|| {
                KomaError::Validation(format!(
                    "Effort must be one of XS, S, M, L, XL, got '{needle}'"
                ))
            })
    }
}

/// Parses an effort filter: sizes plus `none` for tasks without an estimate. Empty means no filter.
pub fn parse_effort_filter(values: &[String]) -> KomaResult<Vec<Option<Effort>>> {
    values
        .iter()
        .map(|raw| raw.trim())
        .filter(|raw| !raw.is_empty())
        .map(|raw| {
            if raw.eq_ignore_ascii_case("none") || raw.eq_ignore_ascii_case("unset") {
                Ok(None)
            } else {
                Effort::parse(raw).map(Some)
            }
        })
        .collect()
}

/// File linked to a task (optionally scoped to one comment): a path relative to the project
/// folder, with an optional display title.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskFile {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub comment_id: Option<String>,
}

/// A task's linked file with its absolute location, for opening it or handing it to an agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ResolvedTaskFile {
    pub path: String,
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub comment_id: Option<String>,
    pub absolute_path: String,
    pub exists: bool,
}

/// Links an existing file (`path`) or creates a new one in `.tasks/files/<ID>/` (`new_file`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AddTaskFileInput {
    /// Existing file, relative to the project folder or absolute inside it.
    #[serde(default)]
    #[ts(optional)]
    pub path: Option<String>,
    /// Name of a new file created in the task's own folder; `.md` is added when it has no extension.
    #[serde(default)]
    #[ts(optional)]
    pub new_file: Option<String>,
    /// Contents for `new_file`, base64-encoded (a pasted screenshot or file). The new file then
    /// never replaces an existing one: a number is added to its name instead.
    #[serde(default)]
    #[ts(optional)]
    pub content_base64: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
    /// Optional comment ID to link this file to for context.
    #[serde(default)]
    #[ts(optional)]
    pub comment_id: Option<String>,
}

/// Task record serialized to `<project>/.tasks/<ID>.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Task {
    pub schema_version: u32,
    pub id: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    pub title: String,
    pub description: String,
    #[serde(rename = "type")]
    pub task_type: String,
    pub status: String,
    pub priority: u8,
    #[serde(default)]
    pub labels: Vec<String>,
    pub order: f64,
    pub parent: Option<String>,
    #[serde(default)]
    pub blocked_by: Vec<String>,
    /// Tasks to handle together with this one. Stored on one side only and omitted from the
    /// file when empty, so tasks without links keep their existing canonical hash.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub related: Vec<String>,
    #[serde(default)]
    pub comments: Vec<Comment>,
    /// Agent-estimated size; omitted from the file when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub effort: Option<Effort>,
    /// Template the task was created from, so a structured template's sections can be restored when editing.
    /// Omitted from the file when absent, so older tasks keep their canonical hash.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub template: Option<String>,
    /// Subproject ID within the task's project; omitted from the file when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subproject: Option<String>,
    /// Synced template this task follows, by ID (see `synced_tasks`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub synced: Option<String>,
    /// Notes for This Task: what only concerns this one among the synced tasks, in Markdown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub notes: Option<String>,
    /// The project template's task this one was copied from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub from_template: Option<crate::project_templates::TemplateOrigin>,
    /// Tasks marked Not a Duplicate of this one in the duplicates audit; stored on one side only.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub not_duplicates: Vec<String>,
    /// Project version when the task was created (when a version file is configured).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub created_version: Option<String>,
    /// Project version when the task last moved to Done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub done_version: Option<String>,
    /// When the task last entered the Review group; manual checks must pass after it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub review_since: Option<String>,
    /// Line for the changelog, written by agents when moving to Review; empty leaves the task out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub changelog_entry: Option<String>,
    /// Optional Lucide icon slug (kebab-case, e.g. `app-window`) emitted as `<!-- icon: <name> -->` in user-facing changelogs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub changelog_icon: Option<String>,
    /// Whether this task's `changelog_entry` is included in user-facing `CHANGELOG.md` output.
    /// Defaults to `true` and is omitted from JSON when `true` so existing task hashes stay untouched.
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    #[ts(optional, as = "Option<bool>")]
    pub include_in_changelog: bool,
    /// The GitHub issue this task is linked to (published or pulled).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub github: Option<crate::github::GithubLink>,
    /// Comments of the linked issue, mirrored read-only.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<crate::github::GithubComment>>", optional)]
    pub github_comments: Vec<crate::github::GithubComment>,
    /// Linked files; omitted from the file when empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<TaskFile>>", optional)]
    pub files: Vec<TaskFile>,
    pub created_at: String,
    pub updated_at: String,
    pub closed_at: Option<String>,
}

impl Default for Task {
    fn default() -> Self {
        Self {
            schema_version: 0,
            id: String::new(),
            aliases: Vec::new(),
            title: String::new(),
            description: String::new(),
            task_type: String::new(),
            status: String::new(),
            priority: 0,
            labels: Vec::new(),
            order: 0.0,
            parent: None,
            blocked_by: Vec::new(),
            related: Vec::new(),
            comments: Vec::new(),
            effort: None,
            template: None,
            subproject: None,
            synced: None,
            notes: None,
            from_template: None,
            not_duplicates: Vec::new(),
            created_version: None,
            done_version: None,
            review_since: None,
            changelog_entry: None,
            changelog_icon: None,
            include_in_changelog: true,
            github: None,
            github_comments: Vec::new(),
            files: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            closed_at: None,
        }
    }
}

impl Task {
    /// Validates task schema version, identifier, non-empty title, priority bounds, and finite ordering rank.
    pub fn validate(&self) -> KomaResult<()> {
        if self.schema_version == 0 || self.schema_version > CURRENT_SCHEMA_VERSION {
            return Err(KomaError::UnsupportedSchemaVersion {
                found: self.schema_version,
                max_supported: CURRENT_SCHEMA_VERSION,
            });
        }
        parse_id(&self.id)?;
        for alias in &self.aliases {
            parse_id(alias)?;
        }
        if self.title.trim().is_empty() {
            return Err(KomaError::Validation(
                "Task title cannot be empty".to_string(),
            ));
        }
        if self.task_type.trim().is_empty() {
            return Err(KomaError::Validation(
                "Task type cannot be empty".to_string(),
            ));
        }
        if self.status.trim().is_empty() {
            return Err(KomaError::Validation(
                "Task status cannot be empty".to_string(),
            ));
        }
        validate_priority(self.priority)?;
        if !self.order.is_finite() {
            return Err(KomaError::Validation(
                "Task order must be a finite number".to_string(),
            ));
        }
        if let Some(parent) = &self.parent {
            parse_id(parent)?;
        }
        for blocker in &self.blocked_by {
            parse_id(blocker)?;
        }
        for related_id in self.related.iter().chain(&self.not_duplicates) {
            parse_id(related_id)?;
        }
        if let Some(ref icon) = self.changelog_icon
            && normalize_changelog_icon(icon)?.as_deref() != Some(icon.as_str())
        {
            return Err(KomaError::Validation(format!(
                "Invalid changelog_icon '{icon}': expected lowercase kebab-case Lucide icon name (e.g. 'app-window')"
            )));
        }
        Ok(())
    }
}

/// Normalizes and validates a changelog icon slug (`^[a-z0-9]+(?:-[a-z0-9]+)*$`).
/// Empty or whitespace-only input returns `Ok(None)`.
pub fn normalize_changelog_icon(raw: &str) -> KomaResult<Option<String>> {
    let slug = raw.trim().to_ascii_lowercase();
    if slug.is_empty() {
        return Ok(None);
    }
    let valid = !slug.starts_with('-')
        && !slug.ends_with('-')
        && !slug.contains("--")
        && slug
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
    if !valid {
        return Err(KomaError::Validation(format!(
            "Invalid changelog_icon '{raw}': expected lowercase kebab-case Lucide icon name (e.g. 'app-window')"
        )));
    }
    Ok(Some(slug))
}

/// Compact summary returned for hover preview cards and `@ID-###` links.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskPreview {
    pub id: String,
    pub project_uid: String,
    pub project_name: String,
    pub title: String,
    #[serde(rename = "type")]
    pub task_type: String,
    pub status: String,
    pub status_group: StatusGroup,
    pub priority: u8,
    pub labels: Vec<String>,
    pub is_blocked: bool,
    pub description_excerpt: String,
}

/// Legacy sync status column value retained in SQLite `tasks` rows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SyncState {
    Synced,
    UntrackedOnDisk,
    MissingOnDisk,
    DivergedAppNewer,
    DivergedRepoNewer,
    DivergedConflict,
    DivergedDeletedInApp,
}

/// Query filter used across List view, Command Center, CLI, and MCP.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskFilter {
    pub project_uid: Option<String>,
    pub status: Option<String>,
    pub group: Option<StatusGroup>,
    #[serde(rename = "type")]
    pub task_type: Option<String>,
    pub label: Option<String>,
    pub quick_win_only: Option<bool>,
    pub min_priority: Option<u8>,
    pub search: Option<String>,
    pub include_archived: Option<bool>,
    pub limit: Option<u32>,
    /// Effort sizes to keep (`xs` … `xl`, or `none` for unestimated tasks); empty or omitted keeps all.
    #[serde(default)]
    #[ts(optional)]
    pub effort: Option<Vec<String>>,
    /// Subproject ID (or `none` for tasks without one).
    #[serde(default)]
    #[ts(optional)]
    pub subproject: Option<String>,
}

/// Input payload for creating a task through `Engine`, CLI, MCP, or Tauri commands.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CreateTaskInput {
    pub project_uid: String,
    pub title: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub task_type: Option<String>,
    pub status: Option<String>,
    pub priority: Option<u8>,
    pub labels: Option<Vec<String>>,
    pub template_id: Option<String>,
    pub parent: Option<String>,
    pub blocked_by: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub related: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub effort: Option<Effort>,
    /// Subproject ID or name; omitted uses the template's default.
    #[serde(default)]
    #[ts(optional)]
    pub subproject: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub changelog_entry: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub changelog_icon: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub include_in_changelog: Option<bool>,
}

/// Deserializes `Option<Option<T>>` so omitted fields stay `None` and explicit `null` becomes `Some(None)`.
fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// Partial update payload where omitted fields keep their existing values.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct UpdateTaskInput {
    pub title: Option<String>,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub task_type: Option<String>,
    pub status: Option<String>,
    pub priority: Option<u8>,
    pub labels: Option<Vec<String>>,
    #[ts(type = "string | null | undefined")]
    pub parent: Option<Option<String>>,
    pub blocked_by: Option<Vec<String>>,
    #[ts(optional)]
    pub related: Option<Vec<String>>,
    /// Labels to add while keeping the others; cannot be combined with `labels`.
    #[ts(optional)]
    pub add_labels: Option<Vec<String>>,
    /// Labels to remove while keeping the others; cannot be combined with `labels`.
    #[ts(optional)]
    pub remove_labels: Option<Vec<String>>,
    /// `null` clears the estimate; omitted keeps it.
    #[ts(optional)]
    pub effort: Option<Option<Effort>>,
    /// Subproject ID or name; `null` clears it, omitted keeps it.
    #[ts(optional)]
    pub subproject: Option<Option<String>>,
    /// Changelog line; `null` or empty clears it, omitted keeps it.
    #[ts(optional)]
    pub changelog_entry: Option<Option<String>>,
    /// Changelog Lucide icon slug (kebab-case); `null` or empty clears it, omitted keeps it.
    #[ts(optional)]
    pub changelog_icon: Option<Option<String>>,
    /// Whether this task's `changelog_entry` is included in user-facing `CHANGELOG.md`.
    #[ts(optional)]
    pub include_in_changelog: Option<bool>,
    /// A synced task's own notes; `null` or empty clears them, omitted keeps them.
    #[ts(optional)]
    pub notes: Option<Option<String>>,
}

#[derive(Deserialize)]
struct RawUpdateTaskInput {
    title: Option<String>,
    description: Option<String>,
    #[serde(rename = "type")]
    task_type: Option<String>,
    status: Option<String>,
    priority: Option<u8>,
    labels: Option<Vec<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    parent: Option<Option<String>>,
    blocked_by: Option<Vec<String>>,
    #[serde(default)]
    related: Option<Vec<String>>,
    #[serde(default)]
    add_labels: Option<Vec<String>>,
    #[serde(default)]
    remove_labels: Option<Vec<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    effort: Option<Option<Effort>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    subproject: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    changelog_entry: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    changelog_icon: Option<Option<String>>,
    #[serde(default)]
    include_in_changelog: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    notes: Option<Option<String>>,
}

impl<'de> Deserialize<'de> for UpdateTaskInput {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let raw = RawUpdateTaskInput::deserialize(deserializer)?;
        Ok(Self {
            title: raw.title,
            description: raw.description,
            task_type: raw.task_type,
            status: raw.status,
            priority: raw.priority,
            labels: raw.labels,
            parent: raw.parent,
            blocked_by: raw.blocked_by,
            related: raw.related,
            add_labels: raw.add_labels,
            remove_labels: raw.remove_labels,
            effort: raw.effort,
            subproject: raw.subproject,
            changelog_entry: raw.changelog_entry,
            changelog_icon: raw.changelog_icon,
            include_in_changelog: raw.include_in_changelog,
            notes: raw.notes,
        })
    }
}

/// Input payload for moving a task across projects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct MoveTaskInput {
    pub task_id: String,
    pub target_project_uid: String,
    #[serde(default)]
    pub rewrite_mentions: bool,
}

/// Result returned after moving a task into another project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct MoveTaskResult {
    pub old_id: String,
    pub new_id: String,
    pub task: Task,
    pub rewritten_task_ids: Vec<String>,
    pub warnings: Vec<String>,
}

/// How the sidebar and the Projects page order projects (pinned projects always come first).
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ProjectSort {
    /// The order set by dragging.
    #[default]
    Manual,
    /// Most recently changed task first.
    LastActivity,
    /// Project name A–Z (case-insensitive).
    Alphabetical,
}

/// Status-group scope used by the sidebar project activity sort and filter popover.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SidebarActivityScope {
    /// All tasks for `last_activity`; never hides projects.
    #[default]
    All,
    /// Non-Done, non-Parked non-concern tasks.
    Open,
    Triage,
    Pending,
    Active,
    Review,
}

/// App color theme: follow Windows, or force dark or light.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ThemeMode {
    #[default]
    Auto,
    Dark,
    Light,
}

/// Window material chosen before Fuzen-Kit saved one per theme. The app only reads it, once, to carry it over.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum BackdropMode {
    Mica,
    Acrylic,
    #[default]
    Off,
}

/// What a board's columns, or the sub-groups inside them, are split by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum BoardGrouping {
    Status,
    Type,
    /// The user's own column layout ([`CustomBoardColumn`]); never a sub-grouping.
    Custom,
}

/// Whether a custom board column shows one status or one type.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CustomColumnKind {
    Status,
    Type,
}

/// One column of the Custom board layout.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CustomBoardColumn {
    pub kind: CustomColumnKind,
    /// Status or type ID.
    pub id: String,
    /// Type columns only: the statuses shown, as sub-groups in this order. Empty shows every
    /// open board status without sub-groups. Status columns claim their tasks first.
    #[serde(default)]
    pub statuses: Vec<String>,
    /// Status columns only: split the column into Type sub-groups.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub sub_group_by_type: bool,
    /// Status columns only: optional ordered list of type IDs to show (and order sub-groups by).
    /// Empty includes all project types.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub types: Vec<String>,
    /// Hides the column while it has no tasks (during a drag it is offered as a floating drop target).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hide_when_empty: bool,
}

/// What the Board and List order tasks by.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SortKey {
    /// The order cards were dragged into.
    #[default]
    Manual,
    /// Latest of created, edited, or commented.
    Activity,
    Priority,
    Id,
    Effort,
    Created,
    Title,
    /// An ordered list of [`SortRule`]s.
    Custom,
}

/// One rule of a Custom sort.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SortRule {
    pub key: SortKey,
    #[serde(default)]
    pub descending: bool,
}

/// A project's Sort By choice, shared by its Board and List.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SortPrefs {
    #[serde(default)]
    pub key: SortKey,
    #[serde(default)]
    pub descending: bool,
    /// Puts unblocked tasks before blocked ones, on top of the chosen sort (not under Manual).
    #[serde(default)]
    pub ready_first: bool,
    /// The rules applied in order when `key` is Custom.
    #[serde(default)]
    pub custom_rules: Vec<SortRule>,
}

/// One project's personal board view choices, remembered on this PC. Only what was changed on the
/// project is set; everything else follows the global `default_board_view` (KOMA-180).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BoardViewPrefs {
    /// What the board's columns show; `None` falls back to `board_type_view_projects`, then the
    /// global view.
    #[serde(default)]
    pub group_by: Option<BoardGrouping>,
    /// This project's own Custom layout; `None` uses the global `board_custom_layout`.
    #[serde(default)]
    pub custom_layout: Option<Vec<CustomBoardColumn>>,
    /// Groupings whose columns are split into sub-groups (the Status board by type, the Type
    /// board by status); `None` follows the global view.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sub_grouped: Option<Vec<BoardGrouping>>,
    /// Sub-group order per column grouping (`"status"` or `"type"`), by status or type ID.
    /// Sub-groups missing from the list follow in their default order.
    #[serde(default)]
    pub sub_group_order: BTreeMap<String, Vec<String>>,
    /// Collapsed sub-groups, as `"<grouping>:<column id>:<sub-group id>"`.
    #[serde(default)]
    pub collapsed_sub_groups: Vec<String>,
    /// Sort By, shared by the Board and the List; `None` follows the global view.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort: Option<SortPrefs>,
    /// Per-column Sort By overrides, keyed by `"<grouping>:<column id>"` (lowercase).
    /// Columns absent from this map follow the board-wide `sort`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, SortPrefs>>")]
    pub column_sorts: BTreeMap<String, SortPrefs>,
    /// Per-project override for hiding empty Triage columns on the Status board; `None` follows the global setting.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hide_empty_triage_column: Option<bool>,
}

/// Kind of dashboard section shown in the Command Center (KOMA-022).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CommandCenterSectionKind {
    #[default]
    Tasks,
    NeedsTesting,
}

/// User-configured section shown in the Command Center dashboard (KOMA-022).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CommandCenterSection {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub kind: CommandCenterSectionKind,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<StatusGroup>>")]
    pub status_groups: Vec<StatusGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub task_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub project_uid: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub min_priority: Option<u8>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unblocked_only: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub stale_days: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub recent_done_days: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort: Option<SortPrefs>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub limit: Option<u32>,
}

/// Desktop notification delivery style (`Settings → Notifications`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum DesktopNotificationMode {
    #[default]
    Custom,
    Native,
    Off,
}

/// Grouping mode for the left queue rail on the Checks tab (PC-local).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ChecksGroupBy {
    #[default]
    None,
    Status,
    Tasks,
}

/// Screen corner anchoring the custom stacking desktop notification overlay.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum NotificationCorner {
    #[default]
    Br,
    Tr,
    Bl,
    Tl,
}

/// Global application settings stored in SQLite (`app_settings`).
/// Global-only: how Koma checks for, downloads, and applies app updates.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UpdateMode {
    Manual,
    #[default]
    Notify,
    Download,
    Auto,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AppSettings {
    #[serde(default)]
    pub backdrop: BackdropMode,
    /// Color theme override; Auto follows the Windows app theme.
    #[serde(default)]
    #[ts(as = "Option<ThemeMode>", optional)]
    pub theme: ThemeMode,
    pub watched_roots: Vec<String>,
    pub pinned_projects: Vec<String>,
    pub global_templates: Vec<Template>,
    /// Reusable checklists for every project (see `check_templates`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<crate::check_templates::CheckTemplate>>")]
    pub check_templates: Vec<crate::check_templates::CheckTemplate>,
    /// Templates of the tasks shared by several projects (see `synced_tasks`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<crate::synced_tasks::SyncedTemplate>>")]
    pub synced_templates: Vec<crate::synced_tasks::SyncedTemplate>,
    /// Which set of Koma's built-in defaults this PC's configuration has been brought up to; older
    /// configurations are upgraded once (see `builtin_defaults`). Missing means before any.
    #[serde(default)]
    pub builtin_defaults_version: u32,
    pub done_board_days: u32,
    pub done_board_limit: u32,
    #[serde(default = "default_new_task_shortcut")]
    pub new_task_shortcut: String,
    #[serde(default = "default_card_title_lines")]
    pub card_title_lines: u32,
    /// Author name for comments written in the desktop app; empty uses the generic "Human".
    #[serde(default)]
    pub comment_author_name: String,
    /// Project UIDs in the order the sidebar and pickers show them; unlisted projects follow.
    #[serde(default)]
    pub project_order: Vec<String>,
    /// Refresh out-of-date Koma sections in every project's AGENTS.md (each backed up first) when
    /// Koma starts on a new version.
    #[serde(default)]
    pub auto_refresh_agents_md: bool,
    /// Refresh already-installed bundled skills (each backed up first) when Koma starts on a new
    /// version. Never auto-installs targets that are not already installed.
    #[serde(default)]
    pub auto_refresh_skills: bool,
    /// The Koma version that last ran, to notice an update. Empty before the first run.
    #[serde(default)]
    pub last_run_version: String,
    /// Newest Koma version whose What's New notes were opened or dismissed. Empty before first run.
    #[serde(default)]
    pub whats_new_seen_version: String,
    /// Open What's New automatically after upgrading to a newer Koma version.
    #[serde(default = "default_true")]
    pub whats_new_auto_open: bool,
    /// Global-only: how Koma checks for, downloads, and applies app updates.
    #[serde(default)]
    pub update_mode: UpdateMode,
    /// Hide empty Triage columns on the Status board by default (projects can override via `BoardViewPrefs`).
    #[serde(default = "default_true")]
    pub hide_empty_triage_column: bool,
    /// Subprojects without a chosen icon show one matching a word of their name (global only).
    #[serde(default = "default_true")]
    pub subproject_icons_from_names: bool,
    /// Projects kept at the top of the sidebar and the Projects page, whatever the sort.
    #[serde(default)]
    pub top_pinned_projects: Vec<String>,
    /// Global-only: subproject IDs per project UID, in the order the sidebar shows them; unlisted
    /// subprojects follow in the project's order.
    #[serde(default)]
    pub subproject_order: BTreeMap<String, Vec<String>>,
    /// Global-only: subproject IDs per project UID kept above their project's other subprojects.
    #[serde(default)]
    pub pinned_subprojects: BTreeMap<String, Vec<String>>,
    /// How the sidebar and the Projects page order projects; the sidebar's subprojects follow it.
    #[serde(default)]
    pub project_sort: ProjectSort,
    /// Global-only: keep pinned projects and subprojects in manual order while sorting the rest.
    #[serde(default = "default_true")]
    pub project_sort_exclude_pinned: bool,
    /// Global-only: status-group scope for sidebar project activity sorting and filtering.
    #[serde(default)]
    pub sidebar_activity_scope: SidebarActivityScope,
    /// Global-only: hide projects with zero tasks in the active non-`All` sidebar scope.
    #[serde(default = "default_true")]
    pub sidebar_hide_empty_projects: bool,
    /// Project UIDs whose board is grouped by type instead of status (a personal view choice).
    #[serde(default)]
    pub board_type_view_projects: Vec<String>,
    /// Board column minimum widths in px, keyed by project UID, then by `"<grouping>:<column id>"`.
    /// A missing column is auto width. A personal view choice tuned to this PC's monitor.
    #[serde(default)]
    pub board_column_widths: BTreeMap<String, BTreeMap<String, u32>>,
    /// Per-project board view choices (sub-groups and their order), keyed by project UID.
    #[serde(default)]
    pub board_views: BTreeMap<String, BoardViewPrefs>,
    /// Project UIDs hidden from the app's navigation and from "all projects" listings (a per-PC
    /// view choice; nothing in the project's `.tasks/` folder changes).
    #[serde(default)]
    pub archived_projects: Vec<String>,
    /// Global template for follow-ups to done tasks; a project's own follow-up template wins.
    /// Without either, follow-ups use the regular default template.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub follow_up_template: Option<String>,
    /// The Custom board layout every project uses unless it has its own.
    #[serde(default)]
    pub board_custom_layout: Vec<CustomBoardColumn>,
    /// Status groups that get a count badge beside every project in the sidebar (Review by default).
    #[serde(default = "default_sidebar_badge_groups")]
    pub sidebar_badge_groups: Vec<StatusGroup>,
    /// Show the Agent Ready / Needs Grilling badge beside projects and subprojects in the sidebar.
    #[serde(default = "default_true")]
    pub sidebar_show_agent_ready_badge: bool,
    /// Global-only: apply soft 4 px rounded corners to custom file icons in the sidebar.
    #[serde(default = "default_true")]
    pub sidebar_round_file_icons: bool,
    /// Whether the sidebar rail is collapsed to icon-only mode.
    #[serde(default)]
    pub sidebar_collapsed: bool,
    /// Project UIDs whose subproject list is collapsed in the sidebar.
    #[serde(default)]
    pub sidebar_collapsed_projects: Vec<String>,
    /// Expanded sidebar width in px; unset uses the default 240 px width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sidebar_width: Option<u32>,
    /// Global-only: show a Koma icon in the Windows notification area.
    #[serde(default)]
    pub tray_enabled: bool,
    /// Global-only: hide the main window to the system tray on close while the tray icon is enabled.
    #[serde(default = "default_true")]
    pub minimize_to_tray_on_close: bool,
    /// Global-only: launch Koma automatically when signing in to Windows (release builds only).
    #[serde(default)]
    pub start_with_windows: bool,
    /// Global-only: pass `--minimized` when launching via Windows startup so Koma starts in the tray.
    #[serde(default = "default_true")]
    pub start_minimized_to_tray: bool,
    /// Desktop notification delivery style (`custom`, `native`, or `off`).
    #[serde(default)]
    pub desktop_notification_mode: DesktopNotificationMode,
    /// Corner anchoring the custom stacking desktop notification overlay.
    #[serde(default)]
    pub notification_corner: NotificationCorner,
    /// Show the 2 px countdown rail on timed toast cards.
    #[serde(default = "default_true")]
    pub notification_show_countdown: bool,
    /// Play a subtle Web Audio chime when a toast appears.
    #[serde(default)]
    pub notification_sound: bool,
    /// Show the title-bar Notifications bell and keep missed/in-app alert history.
    #[serde(default = "default_true")]
    pub notification_keep_history: bool,
    /// Notify when a task enters Review while Koma is unfocused.
    #[serde(default = "default_true")]
    pub notify_review_ready: bool,
    /// Global default: notify when an autonomous work cycle finishes.
    #[serde(default = "default_true")]
    pub notify_work_complete: bool,
    /// Global-only: play the ascending 3-note completion chime independently of general toast sound.
    #[serde(default = "default_true")]
    pub notify_work_complete_sound: bool,
    /// Per-project PC-local override for work-cycle completion alerts (omitted = use global default).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, bool>>")]
    pub notify_work_complete_projects: BTreeMap<String, bool>,
    /// Global-only: grouping mode for the Checks queue rail (`none`, `status`, or `tasks`).
    #[serde(default)]
    pub checks_group_by: ChecksGroupBy,
    /// Global-only: collapsed Checks queue section keys (e.g. `none:waiting`, `status:passed`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub checks_collapsed_groups: Vec<String>,
    /// Global-only: width of the Checks queue rail in px; unset uses the default 380 px width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub checks_rail_width: Option<u32>,
    /// Statuses, types and labels every project inherits (KOMA-061).
    #[serde(default)]
    pub global_taxonomy: GlobalTaxonomy,
    /// Fingerprints of earlier global configurations on this PC, so a project last refreshed
    /// from one of them is refreshed again instead of being sent to review.
    #[serde(default)]
    pub global_fingerprint_history: Vec<String>,
    /// Template New Task starts from in a project that has no default template of its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub default_template: Option<String>,
    /// Status a new task gets when neither the request, its template nor its project sets one.
    /// Unset means Pending.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub new_task_status: Option<String>,
    /// Type a new task gets when neither the request, its template nor its project sets one.
    /// Unset means Feature.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub new_task_type: Option<String>,
    /// Board view (Group By, sub-groups, Sort By) for projects whose view was never changed.
    /// A project that has its own view keeps it when this changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub default_board_view: Option<BoardViewPrefs>,
    /// Global instructions appended inside Koma's `AGENTS.md` section across tracked projects.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub global_agent_notes: Option<String>,
    /// Previously saved global addendum lines kept so editing or opting out never leaks old global
    /// lines into a project's own `agent_notes` during Update All.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub retired_global_agent_notes: Vec<String>,
    /// The user's own instructions added to the end of each bundled skill, by skill ID (global only).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, String>>")]
    pub skill_addenda: BTreeMap<String, String>,
    /// Action IDs whose button was learned by a hover, before clicks were counted. They stay icon-only.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub learned_icon_actions: Vec<String>,
    /// Clicks counted per action ID, until its button is learned and collapses to its icon.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, u32>>")]
    pub icon_action_uses: BTreeMap<String, u32>,
    /// Keeps ExpandingIconButton labels permanently visible across the app.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub always_show_button_labels: bool,
    /// Global-only: built-in labels shown as icons in a task card's header, by label ID.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub icon_only_labels: Vec<String>,
    /// Custom Command Center sections; unset uses Koma's built-in layout (KOMA-022).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub command_center_sections: Option<Vec<CommandCenterSection>>,
    /// Selected project UIDs in the Command Center project chip filter; empty means All Projects.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<String>>")]
    pub command_center_projects: Vec<String>,
    /// Global-only: what happened up to this moment is left out of the Command Center's Catch Up. Set at the
    /// first launch that has it, then by Mark as Seen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub command_center_seen_at: Option<String>,
    /// Later Mark as Seen moments of single projects, by project UID, when only some were shown.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, String>>")]
    pub command_center_seen_projects: BTreeMap<String, String>,
    /// Custom keyboard shortcuts keyed by action ID; empty string unbinds, omitted uses default (KOMA-023).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(optional, as = "Option<BTreeMap<String, String>>")]
    pub keybinds: BTreeMap<String, String>,
}

pub(crate) fn default_true() -> bool {
    true
}

fn is_true(value: &bool) -> bool {
    *value
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            backdrop: BackdropMode::default(),
            theme: ThemeMode::default(),
            watched_roots: Vec::new(),
            pinned_projects: Vec::new(),
            global_templates: crate::builtin_defaults::default_global_templates(),
            check_templates: Vec::new(),
            synced_templates: Vec::new(),
            builtin_defaults_version: crate::builtin_defaults::BUILTIN_DEFAULTS_VERSION,
            done_board_days: DEFAULT_DONE_BOARD_DAYS,
            done_board_limit: DEFAULT_DONE_BOARD_LIMIT,
            new_task_shortcut: default_new_task_shortcut(),
            card_title_lines: DEFAULT_CARD_TITLE_LINES,
            comment_author_name: String::new(),
            project_order: Vec::new(),
            top_pinned_projects: Vec::new(),
            subproject_order: BTreeMap::new(),
            pinned_subprojects: BTreeMap::new(),
            auto_refresh_agents_md: false,
            auto_refresh_skills: false,
            last_run_version: String::new(),
            whats_new_seen_version: String::new(),
            whats_new_auto_open: true,
            update_mode: UpdateMode::default(),
            hide_empty_triage_column: true,
            subproject_icons_from_names: true,
            project_sort: ProjectSort::default(),
            project_sort_exclude_pinned: true,
            sidebar_activity_scope: SidebarActivityScope::default(),
            sidebar_hide_empty_projects: true,
            board_type_view_projects: Vec::new(),
            board_column_widths: BTreeMap::new(),
            board_views: BTreeMap::new(),
            archived_projects: Vec::new(),
            follow_up_template: None,
            board_custom_layout: Vec::new(),
            sidebar_badge_groups: default_sidebar_badge_groups(),
            sidebar_show_agent_ready_badge: true,
            sidebar_round_file_icons: true,
            sidebar_collapsed: false,
            sidebar_collapsed_projects: Vec::new(),
            sidebar_width: None,
            tray_enabled: false,
            minimize_to_tray_on_close: true,
            start_with_windows: false,
            start_minimized_to_tray: true,
            desktop_notification_mode: DesktopNotificationMode::default(),
            notification_corner: NotificationCorner::default(),
            notification_show_countdown: true,
            notification_sound: false,
            notification_keep_history: true,
            notify_review_ready: true,
            notify_work_complete: true,
            notify_work_complete_sound: true,
            notify_work_complete_projects: BTreeMap::new(),
            checks_group_by: ChecksGroupBy::default(),
            checks_collapsed_groups: Vec::new(),
            checks_rail_width: None,
            global_taxonomy: GlobalTaxonomy::default(),
            global_fingerprint_history: Vec::new(),
            default_template: None,
            new_task_status: None,
            new_task_type: None,
            default_board_view: None,
            global_agent_notes: None,
            retired_global_agent_notes: Vec::new(),
            skill_addenda: BTreeMap::new(),
            learned_icon_actions: Vec::new(),
            icon_action_uses: BTreeMap::new(),
            always_show_button_labels: false,
            icon_only_labels: Vec::new(),
            command_center_sections: None,
            command_center_projects: Vec::new(),
            command_center_seen_at: None,
            command_center_seen_projects: BTreeMap::new(),
            keybinds: BTreeMap::new(),
        }
    }
}

impl AppSettings {
    /// Resolves whether work-cycle completion alerts should fire for `project_uid`
    /// (PC-local override wins over global default).
    pub fn should_notify_work_complete(&self, project_uid: &str) -> bool {
        self.notify_work_complete_projects
            .get(project_uid)
            .copied()
            .unwrap_or(self.notify_work_complete)
    }
}

/// Result of scanning watched parent folders for `.tasks/project.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DiscoveredProject {
    #[ts(type = "string")]
    pub root_path: PathBuf,
    #[ts(type = "string")]
    pub tasks_dir: PathBuf,
    pub config: ProjectConfig,
}

/// Registered project overview with live task counts and local folder status for navigation and CLI/MCP.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ProjectSummary {
    pub uid: String,
    pub path: String,
    /// Whether `path` currently exists as a directory on this PC.
    #[serde(default = "default_true")]
    pub path_exists: bool,
    pub name: String,
    pub prefix: String,
    pub next_id: u32,
    pub is_pinned: bool,
    /// Hidden from navigation and "all projects" listings; still readable when named explicitly.
    pub is_archived: bool,
    pub last_branch: Option<String>,
    pub config: ProjectConfig,
    pub open_count: u32,
    pub review_count: u32,
    pub triage_count: u32,
    #[serde(default)]
    pub pending_count: u32,
    pub active_count: u32,
    /// Unblocked Triage/Pending non-concern tasks labeled `agent-ready`.
    #[serde(default)]
    pub agent_ready_count: u32,
    /// Unblocked Triage/Pending non-concern tasks without `agent-ready`.
    #[serde(default)]
    pub agent_unready_count: u32,
    /// Open-task counts for each of the project's subprojects, in the project's order.
    pub subproject_counts: Vec<SubprojectCounts>,
    /// Latest `updated_at` among the project's tasks, if it has any.
    pub last_activity: Option<String>,
    /// Latest `updated_at` among open (non-Done, non-Parked) non-concern tasks.
    #[serde(default)]
    pub open_last_activity: Option<String>,
    /// Latest `updated_at` among Triage non-concern tasks.
    #[serde(default)]
    pub triage_last_activity: Option<String>,
    /// Latest `updated_at` among Pending non-concern tasks.
    #[serde(default)]
    pub pending_last_activity: Option<String>,
    /// Latest `updated_at` among Active non-concern tasks.
    #[serde(default)]
    pub active_last_activity: Option<String>,
    /// Latest `updated_at` among Review non-concern tasks.
    #[serde(default)]
    pub review_last_activity: Option<String>,
    /// How the project follows the global configuration on this PC.
    pub inheritance: InheritanceState,
}

/// Open-task counts per status group for one subproject.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SubprojectCounts {
    /// The subproject's ID, as in the project's `subprojects`.
    pub subproject: String,
    pub triage: u32,
    pub pending: u32,
    pub active: u32,
    pub review: u32,
    #[serde(default)]
    pub agent_ready: u32,
    #[serde(default)]
    pub agent_unready: u32,
    /// Latest `updated_at` among all the subproject's tasks, if it has any.
    #[serde(default)]
    pub last_activity: Option<String>,
}

/// Full task record paired with project metadata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskRecord {
    pub internal_uid: String,
    pub project_uid: String,
    pub project_name: String,
    pub project_prefix: String,
    pub status_group: StatusGroup,
    pub task: Task,
}

/// Expanded task payload returned for the detail drawer, CLI `show`, and MCP `koma_get_task`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskDetail {
    pub record: TaskRecord,
    pub mentions: Vec<TaskPreview>,
    pub blockers: Vec<TaskPreview>,
    /// The task's subproject with its folder and description, for agent context.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subproject: Option<SubprojectDef>,
    /// Manual checks linked to the task and whether each still needs a human Passed run.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<crate::checks::TaskCheckStatus>>", optional)]
    pub checks: Vec<crate::checks::TaskCheckStatus>,
    /// Linked files with absolute paths, so an agent can read them directly.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<ResolvedTaskFile>>", optional)]
    pub files: Vec<ResolvedTaskFile>,
}

/// Input payload for moving or reordering a task card within or across Kanban columns.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReorderTaskInput {
    pub project_uid: String,
    pub task_id: String,
    pub target_status: String,
    pub prev_order: Option<f64>,
    pub next_order: Option<f64>,
}

/// Input payload for appending a Linear-style comment to a task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AddCommentInput {
    pub author: String,
    pub author_type: AuthorType,
    pub body: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<AddTaskFileInput>>")]
    pub files: Vec<AddTaskFileInput>,
    /// Reasoning effort of the agent writing the comment; ignored for human comments.
    #[serde(default)]
    #[ts(optional)]
    pub reasoning_effort: Option<String>,
}

/// Why a task was parked and what would justify picking it back up, saved as a structured comment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DeferralNoteInput {
    pub why_deferred: Option<String>,
    pub trigger: Option<String>,
    pub author: String,
    pub author_type: AuthorType,
    /// Reasoning effort of the agent parking the task.
    #[serde(default)]
    #[ts(optional)]
    pub reasoning_effort: Option<String>,
}

/// Event emitted by the local `data_dir` watcher when another process commits to `koma.db`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct WatchEvent {
    pub project_uid: String,
    pub task_ids: Vec<String>,
    pub projects_changed: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reasoning_effort_is_one_lowercase_word_or_nothing() {
        let normalize = |value| normalize_reasoning_effort(Some(value));
        assert_eq!(normalize(" XHigh ").unwrap().as_deref(), Some("xhigh"));
        assert_eq!(normalize("minimal").unwrap().as_deref(), Some("minimal"));
        assert_eq!(normalize("  ").unwrap(), None);
        assert_eq!(normalize_reasoning_effort(None).unwrap(), None);
        assert!(normalize("probably high").is_err());
        assert!(normalize(&"x".repeat(25)).is_err());
    }

    #[test]
    fn new_tasks_default_to_pending_and_feature_unless_a_setting_says_otherwise() {
        let mut config = ProjectConfig::default_for("Kotodama", "KOTO").unwrap();
        let mut settings = AppSettings::default();
        assert_eq!(
            new_task_defaults(&config, &settings),
            ("pending".to_string(), "feature".to_string())
        );
        settings.new_task_status = Some("triage".to_string());
        settings.new_task_type = Some("bug".to_string());
        assert_eq!(
            new_task_defaults(&config, &settings),
            ("triage".to_string(), "bug".to_string())
        );
        config.new_task_type = Some("task".to_string());
        // A status the project doesn't have falls through to the next choice.
        config.new_task_status = Some("missing".to_string());
        assert_eq!(
            new_task_defaults(&config, &settings),
            ("triage".to_string(), "task".to_string())
        );
    }

    #[test]
    fn default_project_config_seeds_expected_taxonomies() {
        let config = ProjectConfig::default_for("Kotodama", "KOTO").expect("valid default config");
        assert_eq!(config.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(config.next_id, 1);
        assert_eq!(config.types.len(), 8);
        assert_eq!(config.statuses.len(), 6);
        assert_eq!(
            config
                .statuses
                .iter()
                .filter(|s| s.visible_on_board)
                .count(),
            5
        );
        assert_eq!(
            config
                .statuses
                .iter()
                .filter(|s| s.group == StatusGroup::Parked && !s.visible_on_board)
                .count(),
            1
        );
        assert!(config.labels.iter().any(|l| l.id == LABEL_QUICK_WIN));
    }

    #[test]
    fn project_identity_accepts_palette_or_hex_and_stays_out_of_the_file_when_unset() {
        let mut config = ProjectConfig::default_for("Kotodama", "KOTO").unwrap();
        let json = serde_json::to_string(&config).unwrap();
        assert!(!json.contains("\"icon\"") && !json.contains("\"color\""));

        config.icon = Some("BookOpen".to_string());
        for ok in ["blue", "#1A2b3c"] {
            config.color = Some(ok.to_string());
            assert!(config.validate().is_ok(), "{ok}");
        }
        for bad in ["navy", "#12345", "1a2b3c", "#12345g"] {
            config.color = Some(bad.to_string());
            assert!(config.validate().is_err(), "{bad}");
        }
        config.color = None;
        config.icon = Some("Book Open".to_string());
        assert!(config.validate().is_err());
    }

    #[test]
    fn task_validation_enforces_schema_title_priority_and_order() {
        let base = Task {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: "KOTO-001".to_string(),
            aliases: vec![],
            title: "Implement schema".to_string(),
            description: String::new(),
            task_type: "feature".to_string(),
            status: "pending".to_string(),
            priority: DEFAULT_PRIORITY,
            labels: vec![],
            order: 1000.0,
            parent: None,
            blocked_by: vec![],
            related: vec![],
            comments: vec![],
            created_at: "2026-11-27T16:00:00Z".to_string(),
            updated_at: "2026-11-27T16:00:00Z".to_string(),
            closed_at: None,
            ..Default::default()
        };
        assert!(base.validate().is_ok());

        let mut low_prio = base.clone();
        low_prio.priority = 0;
        assert!(matches!(low_prio.validate(), Err(KomaError::Validation(_))));

        let mut high_prio = base.clone();
        high_prio.priority = 11;
        assert!(matches!(
            high_prio.validate(),
            Err(KomaError::Validation(_))
        ));

        let mut empty_title = base.clone();
        empty_title.title = "   ".to_string();
        assert!(matches!(
            empty_title.validate(),
            Err(KomaError::Validation(_))
        ));

        let mut future_schema = base.clone();
        future_schema.schema_version = 2;
        assert!(matches!(
            future_schema.validate(),
            Err(KomaError::UnsupportedSchemaVersion {
                found: 2,
                max_supported: 1
            })
        ));

        let mut nan_order = base;
        nan_order.order = f64::NAN;
        assert!(matches!(
            nan_order.validate(),
            Err(KomaError::Validation(_))
        ));
    }

    #[test]
    fn update_task_input_distinguishes_omitted_and_explicit_null_parent() {
        let omitted: UpdateTaskInput = serde_json::from_str("{}").expect("valid omitted payload");
        assert_eq!(omitted.parent, None);

        let cleared: UpdateTaskInput =
            serde_json::from_str(r#"{"parent":null}"#).expect("valid null payload");
        assert_eq!(cleared.parent, Some(None));

        let set: UpdateTaskInput =
            serde_json::from_str(r#"{"parent":"KOTO-002"}"#).expect("valid string payload");
        assert_eq!(set.parent, Some(Some("KOTO-002".to_string())));
    }

    #[test]
    fn older_settings_fill_new_fields_with_defaults() {
        let settings: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":15}"#,
        )
        .expect("valid settings payload");
        assert_eq!(settings.backdrop, BackdropMode::Off);
        assert_eq!(settings.card_title_lines, DEFAULT_CARD_TITLE_LINES);
        assert!(settings.comment_author_name.is_empty());
        assert!(settings.project_order.is_empty());
        assert!(settings.board_type_view_projects.is_empty());
        assert!(settings.board_column_widths.is_empty());
        assert!(settings.board_views.is_empty());
        assert!(settings.board_custom_layout.is_empty());
        assert_eq!(settings.global_agent_notes, None);
        assert!(settings.retired_global_agent_notes.is_empty());
        assert!(settings.learned_icon_actions.is_empty());
        assert!(settings.icon_action_uses.is_empty());
        assert!(!settings.always_show_button_labels);
        assert!(settings.icon_only_labels.is_empty());
        assert_eq!(settings.command_center_sections, None);
        assert!(settings.command_center_projects.is_empty());
        assert!(settings.keybinds.is_empty());
        assert_eq!(settings.new_task_shortcut, "ctrl+n");
        assert_eq!(settings.update_mode, UpdateMode::Notify);
        assert_eq!(AppSettings::default().backdrop, BackdropMode::Off);
    }

    #[test]
    fn update_mode_round_trips_all_variants() {
        for mode in [
            UpdateMode::Manual,
            UpdateMode::Notify,
            UpdateMode::Download,
            UpdateMode::Auto,
        ] {
            let settings = AppSettings {
                update_mode: mode,
                ..AppSettings::default()
            };
            let json = serde_json::to_string(&settings).expect("serialize settings");
            let decoded: AppSettings = serde_json::from_str(&json).expect("deserialize settings");
            assert_eq!(decoded.update_mode, mode);
        }
    }

    #[test]
    fn keybinds_omit_empty_and_round_trip_overrides_including_unbound() {
        assert_eq!(default_new_task_shortcut(), "ctrl+n");
        let empty = AppSettings::default();
        let encoded_empty = serde_json::to_string(&empty).expect("serialize empty settings");
        assert!(!encoded_empty.contains("\"keybinds\""));

        let custom = AppSettings {
            keybinds: BTreeMap::from([
                ("nav-board".to_string(), "alt+b".to_string()),
                ("card-mark-done".to_string(), String::new()),
            ]),
            ..Default::default()
        };
        let encoded = serde_json::to_string(&custom).expect("serialize custom keybinds");
        assert!(encoded.contains("\"keybinds\""));
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert_eq!(decoded.keybinds, custom.keybinds);
    }

    #[test]
    fn command_center_settings_omit_empty_and_round_trip() {
        let empty = AppSettings::default();
        let encoded_empty = serde_json::to_string(&empty).expect("serialize empty settings");
        assert!(!encoded_empty.contains("command_center_sections"));
        assert!(!encoded_empty.contains("command_center_projects"));
        assert!(!encoded_empty.contains("command_center_seen"));

        let custom = AppSettings {
            command_center_sections: Some(vec![
                CommandCenterSection {
                    id: "ready".to_string(),
                    title: "Ready to Start".to_string(),
                    kind: CommandCenterSectionKind::Tasks,
                    status_groups: vec![StatusGroup::Pending],
                    task_type: Some("feature".to_string()),
                    label: Some("quick-win".to_string()),
                    project_uid: Some("proj-1".to_string()),
                    min_priority: Some(7),
                    unblocked_only: true,
                    stale_days: Some(30),
                    recent_done_days: Some(7),
                    sort: Some(SortPrefs {
                        key: SortKey::Priority,
                        descending: true,
                        ready_first: true,
                        custom_rules: Vec::new(),
                    }),
                    limit: Some(15),
                },
                CommandCenterSection {
                    id: "testing".to_string(),
                    title: "Needs Testing".to_string(),
                    kind: CommandCenterSectionKind::NeedsTesting,
                    status_groups: Vec::new(),
                    task_type: None,
                    label: None,
                    project_uid: None,
                    min_priority: None,
                    unblocked_only: false,
                    stale_days: None,
                    recent_done_days: None,
                    sort: None,
                    limit: None,
                },
            ]),
            command_center_projects: vec!["proj-1".to_string(), "proj-2".to_string()],
            command_center_seen_at: Some("2027-01-01T08:00:00Z".to_string()),
            command_center_seen_projects: BTreeMap::from([(
                "proj-1".to_string(),
                "2027-01-01T09:00:00Z".to_string(),
            )]),
            ..Default::default()
        };
        let encoded = serde_json::to_string(&custom).expect("serialize custom command center");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert_eq!(
            decoded.command_center_sections,
            custom.command_center_sections
        );
        assert_eq!(
            decoded.command_center_projects,
            custom.command_center_projects
        );
        assert_eq!(
            decoded.command_center_seen_at,
            custom.command_center_seen_at
        );
        assert_eq!(
            decoded.command_center_seen_projects,
            custom.command_center_seen_projects
        );
    }

    #[test]
    fn skip_global_agent_notes_and_taxonomy_colors_are_omitted_when_unset_and_validated() {
        let mut config = ProjectConfig::default_for("Kotodama", "KOTO").unwrap();
        let json = serde_json::to_string(&config).unwrap();
        assert!(!json.contains("skip_global_agent_notes"));
        assert!(!json.contains("\"color\""));
        assert!(!json.contains("\"ephemeral\""));

        config.types.push(TypeDef {
            id: "spike".to_string(),
            label: "Spike".to_string(),
            color: Some("teal".to_string()),
        });
        config.statuses.push(StatusDef {
            id: "qa".to_string(),
            label: "QA".to_string(),
            group: StatusGroup::Review,
            visible_on_board: true,
            order: 6,
            color: Some("#12ab34".to_string()),
        });
        config.labels.push(LabelDef {
            id: "ux".to_string(),
            label: "UX".to_string(),
            color: Some("pink".to_string()),
            ephemeral: true,
        });
        assert!(config.validate().is_ok());
        assert!(
            serde_json::to_string(&config)
                .unwrap()
                .contains("\"ephemeral\":true")
        );

        config.labels.last_mut().unwrap().color = Some("chartreuse".to_string());
        assert!(matches!(config.validate(), Err(KomaError::Validation(_))));
        config.labels.last_mut().unwrap().color = None;
        config.types.last_mut().unwrap().color = Some("#12345".to_string());
        assert!(matches!(config.validate(), Err(KomaError::Validation(_))));
        config.types.last_mut().unwrap().color = None;
        config.statuses.last_mut().unwrap().color = Some("nope".to_string());
        assert!(matches!(config.validate(), Err(KomaError::Validation(_))));

        let active_sub = SubprojectDef {
            id: "desktop".to_string(),
            name: "Desktop".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        };
        let active_sub_json = serde_json::to_string(&active_sub).unwrap();
        assert!(!active_sub_json.contains("archived"));
        assert!(!active_sub_json.contains("icon"));

        let parsed_sub: SubprojectDef =
            serde_json::from_str(r#"{"id":"desktop","name":"Desktop"}"#).unwrap();
        assert!(!parsed_sub.archived);
        assert!(parsed_sub.icon.is_none());

        let archived_sub = SubprojectDef {
            archived: true,
            icon: Some("file:assets/desktop.ico".to_string()),
            ..active_sub
        };
        let archived_sub_json = serde_json::to_string(&archived_sub).unwrap();
        assert!(archived_sub_json.contains("\"archived\":true"));
        assert!(archived_sub_json.contains("\"icon\":\"file:assets/desktop.ico\""));
        let roundtrip_sub: SubprojectDef = serde_json::from_str(&archived_sub_json).unwrap();
        assert!(roundtrip_sub.archived);
        assert_eq!(
            roundtrip_sub.icon.as_deref(),
            Some("file:assets/desktop.ico")
        );

        // Validate project & subproject file icon rules.
        for valid in [
            "BookOpen",
            "file:icon.ico",
            "file:assets/app.exe",
            "file:icons/logo.png",
            "file:icons/mark.SVG",
            "file:.tasks/icons/project-deadbeef.png",
        ] {
            assert!(
                validate_optional_icon("Project", Some(valid)).is_ok(),
                "expected valid icon: {valid}"
            );
        }
        for invalid in [
            "",
            "file:",
            "file:/icon.ico",
            "file:../icon.ico",
            "file:a/../icon.ico",
            "file:./icon.ico",
            "file:a//icon.ico",
            "file:assets\\icon.ico",
            "file:C:/icon.ico",
            "file:icon.jpg",
            "file:icon.bmp",
            "file:icon",
            "Book Open",
        ] {
            assert!(
                validate_optional_icon("Project", Some(invalid)).is_err(),
                "expected invalid icon: {invalid}"
            );
        }
        config.subprojects.push(SubprojectDef {
            id: "bad-icon".to_string(),
            name: "Bad Icon".to_string(),
            folder: None,
            description: None,
            icon: Some("file:../evil.ico".to_string()),
            archived: false,
        });
        assert!(matches!(config.validate(), Err(KomaError::Validation(_))));
        config.subprojects.pop();

        let empty_prefs = BoardViewPrefs::default();
        assert!(
            !serde_json::to_string(&empty_prefs)
                .unwrap()
                .contains("column_sorts")
        );
        let with_override = BoardViewPrefs {
            column_sorts: BTreeMap::from([(
                "status:pending".to_string(),
                SortPrefs {
                    key: SortKey::Priority,
                    descending: true,
                    ready_first: true,
                    custom_rules: Vec::new(),
                },
            )]),
            ..Default::default()
        };
        let encoded = serde_json::to_string(&with_override).unwrap();
        assert!(encoded.contains("column_sorts"));
        let decoded: BoardViewPrefs = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded, with_override);
    }

    #[test]
    fn effort_parses_sizes_and_stays_out_of_files_when_unset() {
        assert_eq!(Effort::parse("xl").unwrap(), Effort::Xl);
        assert_eq!(Effort::parse(" S ").unwrap(), Effort::S);
        assert!(Effort::parse("huge").is_err());
        assert_eq!(
            parse_effort_filter(&["XS".to_string(), "none".to_string()]).unwrap(),
            vec![Some(Effort::Xs), None]
        );
        assert!(Effort::Xs < Effort::Xl);

        let mut task: Task = serde_json::from_str(
            r#"{"schema_version":1,"id":"KOTO-001","title":"Size me","description":"","type":"task","status":"pending","priority":5,"order":1000.0,"parent":null,"created_at":"2026-11-27T16:00:00Z","updated_at":"2026-11-27T16:00:00Z","closed_at":null}"#,
        )
        .expect("task without effort");
        assert!(serde_json::to_value(&task).unwrap().get("effort").is_none());
        task.effort = Some(Effort::M);
        assert_eq!(serde_json::to_value(&task).unwrap()["effort"], "m");

        let cleared: UpdateTaskInput = serde_json::from_str(r#"{"effort":null}"#).unwrap();
        assert_eq!(cleared.effort, Some(None));
        let kept: UpdateTaskInput = serde_json::from_str("{}").unwrap();
        assert_eq!(kept.effort, None);
    }

    #[test]
    fn related_links_are_omitted_from_task_files_when_empty() {
        let mut task: Task = serde_json::from_str(
            r#"{"schema_version":1,"id":"KOTO-001","title":"Link me","description":"","type":"task","status":"pending","priority":5,"order":1000.0,"parent":null,"created_at":"2026-11-27T16:00:00Z","updated_at":"2026-11-27T16:00:00Z","closed_at":null}"#,
        )
        .expect("task without related field");
        assert!(task.related.is_empty());
        let without_links = serde_json::to_value(&task).expect("serializes");
        assert!(without_links.get("related").is_none());

        task.related = vec!["KOTO-002".to_string()];
        assert!(task.validate().is_ok());
        let with_links = serde_json::to_value(&task).expect("serializes");
        assert_eq!(with_links["related"], serde_json::json!(["KOTO-002"]));

        task.related = vec!["not an id".to_string()];
        assert!(matches!(task.validate(), Err(KomaError::Validation(_))));
    }

    #[test]
    fn whats_new_settings_default_when_missing_from_legacy_json() {
        let settings: AppSettings =
            serde_json::from_str(r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#)
                .expect("deserialize legacy AppSettings without whats_new fields");
        assert_eq!(settings.whats_new_seen_version, "");
        assert!(settings.whats_new_auto_open);
        assert!(settings.hide_empty_triage_column);
        assert!(settings.subproject_icons_from_names);
    }

    #[test]
    fn sidebar_collapse_settings_default_and_round_trip() {
        let legacy: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#,
        )
        .expect("deserialize legacy AppSettings without sidebar collapse fields");
        assert!(!legacy.sidebar_collapsed);
        assert!(legacy.sidebar_collapsed_projects.is_empty());

        let configured = AppSettings {
            sidebar_collapsed: true,
            sidebar_collapsed_projects: vec!["proj-1".to_string()],
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&configured).expect("serialize");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert!(decoded.sidebar_collapsed);
        assert_eq!(
            decoded.sidebar_collapsed_projects,
            vec!["proj-1".to_string()]
        );
    }

    #[test]
    fn sidebar_width_omits_none_and_round_trips() {
        let default_settings = AppSettings::default();
        assert_eq!(default_settings.sidebar_width, None);
        assert!(
            !serde_json::to_string(&default_settings)
                .unwrap()
                .contains("sidebar_width")
        );

        let configured = AppSettings {
            sidebar_width: Some(300),
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&configured).expect("serialize");
        assert!(encoded.contains("sidebar_width"));
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert_eq!(decoded.sidebar_width, Some(300));
    }

    #[test]
    fn sidebar_show_agent_ready_badge_defaults_true_and_round_trips() {
        let legacy: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#,
        )
        .expect("deserialize legacy AppSettings without sidebar_show_agent_ready_badge");
        assert!(legacy.sidebar_show_agent_ready_badge);

        let hidden = AppSettings {
            sidebar_show_agent_ready_badge: false,
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&hidden).expect("serialize");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert!(!decoded.sidebar_show_agent_ready_badge);
    }

    #[test]
    fn sidebar_round_file_icons_defaults_true_and_round_trips() {
        let legacy: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#,
        )
        .expect("deserialize legacy AppSettings without sidebar_round_file_icons");
        assert!(legacy.sidebar_round_file_icons);

        let unclipped = AppSettings {
            sidebar_round_file_icons: false,
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&unclipped).expect("serialize");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert!(!decoded.sidebar_round_file_icons);
    }

    #[test]
    fn project_sort_exclude_pinned_defaults_true_and_round_trips() {
        let legacy: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#,
        )
        .expect("deserialize legacy AppSettings without project_sort_exclude_pinned");
        assert!(legacy.project_sort_exclude_pinned);

        let sort_all = AppSettings {
            project_sort_exclude_pinned: false,
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&sort_all).expect("serialize");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert!(!decoded.project_sort_exclude_pinned);
    }

    #[test]
    fn subproject_order_and_pins_default_empty_and_round_trip() {
        let legacy: AppSettings = serde_json::from_str(
            r#"{"watched_roots":[],"pinned_projects":[],"global_templates":[],"done_board_days":14,"done_board_limit":25}"#,
        )
        .expect("deserialize legacy AppSettings without subproject order");
        assert!(legacy.subproject_order.is_empty());
        assert!(legacy.pinned_subprojects.is_empty());

        let arranged = AppSettings {
            subproject_order: BTreeMap::from([(
                "project".to_string(),
                vec!["cli".to_string(), "core".to_string()],
            )]),
            pinned_subprojects: BTreeMap::from([("project".to_string(), vec!["core".to_string()])]),
            ..AppSettings::default()
        };
        let encoded = serde_json::to_string(&arranged).expect("serialize");
        let decoded: AppSettings = serde_json::from_str(&encoded).expect("deserialize");
        assert_eq!(decoded.subproject_order, arranged.subproject_order);
        assert_eq!(decoded.pinned_subprojects, arranged.pinned_subprojects);
    }

    #[test]
    fn hide_empty_triage_column_prefs_omit_none_and_round_trip() {
        let empty_prefs = BoardViewPrefs::default();
        assert!(
            !serde_json::to_string(&empty_prefs)
                .unwrap()
                .contains("hide_empty_triage_column")
        );
        for value in [true, false] {
            let prefs = BoardViewPrefs {
                hide_empty_triage_column: Some(value),
                ..Default::default()
            };
            let json = serde_json::to_string(&prefs).unwrap();
            assert!(json.contains("hide_empty_triage_column"));
            let roundtrip: BoardViewPrefs = serde_json::from_str(&json).unwrap();
            assert_eq!(roundtrip.hide_empty_triage_column, Some(value));
        }
    }

    #[test]
    fn custom_board_column_type_subgroup_fields_default_and_round_trip() {
        let legacy: CustomBoardColumn =
            serde_json::from_str(r#"{"kind":"status","id":"pending","statuses":[]}"#)
                .expect("deserialize legacy CustomBoardColumn");
        assert!(!legacy.sub_group_by_type);
        assert!(legacy.types.is_empty());

        let legacy_json = serde_json::to_string(&legacy).unwrap();
        assert!(!legacy_json.contains("sub_group_by_type"));
        assert!(!legacy_json.contains("\"types\""));

        let configured = CustomBoardColumn {
            kind: CustomColumnKind::Status,
            id: "pending".to_string(),
            statuses: Vec::new(),
            sub_group_by_type: true,
            types: vec!["bug".to_string(), "feature".to_string()],
            hide_when_empty: false,
        };
        let encoded = serde_json::to_string(&configured).unwrap();
        assert!(encoded.contains("sub_group_by_type"));
        assert!(encoded.contains("\"types\""));
        let decoded: CustomBoardColumn = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded, configured);
    }

    #[test]
    fn work_complete_notification_settings_default_omit_empty_and_resolve_overrides() {
        let mut settings = AppSettings::default();
        assert!(settings.notify_work_complete);
        assert!(settings.notify_work_complete_sound);
        assert!(settings.notify_work_complete_projects.is_empty());
        assert!(settings.should_notify_work_complete("proj-a"));

        let encoded = serde_json::to_string(&settings).unwrap();
        assert!(!encoded.contains("notify_work_complete_projects"));

        settings
            .notify_work_complete_projects
            .insert("proj-muted".to_string(), false);
        settings
            .notify_work_complete_projects
            .insert("proj-forced".to_string(), true);

        assert!(settings.should_notify_work_complete("proj-default"));
        assert!(!settings.should_notify_work_complete("proj-muted"));
        assert!(settings.should_notify_work_complete("proj-forced"));

        settings.notify_work_complete = false;
        assert!(!settings.should_notify_work_complete("proj-default"));
        assert!(!settings.should_notify_work_complete("proj-muted"));
        assert!(settings.should_notify_work_complete("proj-forced"));
    }

    #[test]
    fn checks_queue_prefs_default_and_omit_empty_collapsed_groups() {
        let mut settings = AppSettings::default();
        assert_eq!(settings.checks_group_by, ChecksGroupBy::None);
        assert!(settings.checks_collapsed_groups.is_empty());
        let encoded = serde_json::to_string(&settings).unwrap();
        assert!(!encoded.contains("checks_collapsed_groups"));

        settings.checks_group_by = ChecksGroupBy::Status;
        settings.checks_collapsed_groups = vec!["none:library".to_string()];
        let roundtrip: AppSettings =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(roundtrip.checks_group_by, ChecksGroupBy::Status);
        assert_eq!(
            roundtrip.checks_collapsed_groups,
            vec!["none:library".to_string()]
        );
    }

    #[test]
    fn checks_rail_width_omits_none_and_round_trips() {
        let mut settings = AppSettings::default();
        assert_eq!(settings.checks_rail_width, None);
        let encoded = serde_json::to_string(&settings).unwrap();
        assert!(!encoded.contains("checks_rail_width"));

        settings.checks_rail_width = Some(440);
        let roundtrip: AppSettings =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(roundtrip.checks_rail_width, Some(440));
    }

    #[test]
    fn comment_check_return_omits_none_and_round_trips() {
        let mut comment = Comment {
            id: "c-1".to_string(),
            author: "Fuzen".to_string(),
            author_type: AuthorType::Human,
            body: "**Sent Back by Check:** Sidebar (Failed)".to_string(),
            created_at: "2026-12-27T00:00:00Z".to_string(),
            updated_at: "2026-12-27T00:00:00Z".to_string(),
            github_comment_id: None,
            reasoning_effort: None,
            check_return: None,
        };
        let encoded = serde_json::to_string(&comment).unwrap();
        assert!(!encoded.contains("check_return"));

        comment.check_return = Some(CheckReturnComment {
            check_id: "sidebar-check".to_string(),
            check_title: "Sidebar".to_string(),
            run_id: "run-1".to_string(),
            result: CheckResult::Failed,
            evidence: Some("Summary note".to_string()),
            failed_items: vec![CheckReturnItem {
                tier: CheckTier::Main,
                header: Some("Layout".to_string()),
                text: "Verify width.".to_string(),
                note: Some("Too narrow.".to_string()),
            }],
        });
        let roundtrip: Comment =
            serde_json::from_str(&serde_json::to_string(&comment).unwrap()).unwrap();
        assert_eq!(roundtrip.check_return, comment.check_return);
    }
}

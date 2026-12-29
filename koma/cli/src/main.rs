//! Standalone `koma` CLI and stdio MCP server entrypoint.

mod mcp_stdio;

use std::path::{Path, PathBuf};
use std::process;

use clap::{Args, Parser, Subcommand, ValueEnum};
use koma_core::agents_md::AgentsMdAction;
use koma_core::backup::{BackupResultKind, BackupStatus, BackupTrigger};
use koma_core::changelog::ChangelogRange;
use koma_core::checks::{
    CheckFilter, CheckGroup, CheckItem, CheckResult, CheckSections, CreateCheckInput,
    RecordRunInput, UpdateCheckInput,
};
use koma_core::config::{BuildKind, resolve_data_dir};
use koma_core::db::StoredProject;
use koma_core::engine::Engine;
use koma_core::error::{KomaError, KomaResult};
use koma_core::mcp_core::McpTaskSummary;
use koma_core::mcp_replies::{DEFAULT_DUPLICATE_LIMIT, McpCheckSummary, McpDuplicatePairs};
use koma_core::model::{
    AddCommentInput, AddSubprojectInput, AddTaskFileInput, AuthorType, CreateTaskInput,
    DeferralNoteInput, DeleteSubprojectInput, DeleteSubprojectTasks, Effort, MoveTaskInput,
    MoveTaskResult, ProjectSummary, ProjectSyncDirection, ProjectSyncStatus, RemoveSubprojectInput,
    StatusGroup, SubprojectTaskHandling, SubprojectsPatch, SyncResolutionSummary, TaskDetail,
    TaskFilter, TaskRecord, TaskSyncResolution, Template, UpdateProjectInput,
    UpdateSubprojectInput, UpdateTaskInput, normalize_reasoning_effort,
};
use koma_core::prime::CompactProjectEntry;
use koma_core::signals::{NotifyInput, NotifyKind, WorkStopReason};
use koma_core::similar::SimilarTasksQuery;
use koma_core::skills::{BundledSkillId, SkillInstallState, SkillTargetId};
use serde::Serialize;

const DB_FILE_NAME: &str = "koma.db";

#[derive(Debug, Parser)]
#[command(
    name = "koma",
    about = "Local-first project management and issue triage for humans and agents"
)]
struct Cli {
    /// Emit machine-readable JSON envelope on stdout.
    #[arg(long, global = true)]
    json: bool,

    /// Select project by UID, exact name, or ID prefix.
    #[arg(long, global = true, value_name = "PROJECT")]
    project: Option<String>,

    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Print Koma name and version.
    Version,

    /// Initialize `.tasks/project.json` in the current directory and register the project.
    Init {
        /// Task ID prefix (e.g. KOTO, TSUN). Derived from directory name if omitted.
        #[arg(long)]
        prefix: Option<String>,

        /// Human-readable project display name. Defaults to directory name.
        #[arg(long)]
        name: Option<String>,
    },

    /// Manage tracked projects and watched root directories.
    Projects {
        #[command(subcommand)]
        action: Option<ProjectsAction>,
    },

    /// List tasks using structured filters and FTS5 search.
    List(ListArgs),

    /// List unblocked tasks in `triage` or `pending` semantic groups sorted by priority descending.
    Ready {
        /// Maximum number of tasks to return.
        #[arg(long)]
        limit: Option<u32>,

        /// Query across all tracked projects instead of just the active project.
        #[arg(long)]
        all: bool,

        /// Keep only these effort sizes (xs, s, m, l, xl, or none; repeatable or comma-separated).
        #[arg(long, value_delimiter = ',')]
        effort: Vec<String>,

        /// With `--json`, include each task's description, comments and every other field.
        #[arg(long)]
        full: bool,
    },

    /// Show full task JSON, comments, blockers, and resolved `@ID-###` links.
    Show {
        /// Task ID or historical alias (e.g. KOTO-001).
        id: String,
    },

    /// Create a new task in `.tasks/` and SQLite.
    Create(CreateArgs),

    /// Partially update an existing task without overwriting omitted fields.
    Update(UpdateArgs),

    /// Append a chronological Markdown comment to a task.
    Comment {
        /// Task ID or historical alias.
        id: String,

        /// Markdown comment body.
        body: String,

        /// Author display name. Agents: your model name, not your harness name (Gemini, not Antigravity); add the version only if your environment states it.
        #[arg(long)]
        author: Option<String>,

        /// Author category (`human` or `agent`).
        #[arg(long, value_enum, default_value_t = CliAuthorType::Human)]
        author_type: CliAuthorType,

        /// Agents: the reasoning effort you are running at (e.g. high). Defaults to CLAUDE_EFFORT when set; omit it when unknown, never guess.
        #[arg(long)]
        reasoning_effort: Option<String>,

        /// Existing project file to link to the new comment (repeatable).
        #[arg(long = "file")]
        files: Vec<String>,

        /// New file to create in `.tasks/files/<ID>/` and link to the new comment (repeatable).
        #[arg(long = "new-file")]
        new_files: Vec<String>,
    },

    /// Move a task to another registered project, allocating a fresh ID and preserving `aliases[]`.
    Move {
        /// Task ID or historical alias.
        id: String,

        /// Destination project UID, name, or prefix.
        #[arg(long, value_name = "PROJECT")]
        to: String,

        /// Rewrite `@OLD-ID` mentions across tracked tasks to the new ID.
        #[arg(long)]
        rewrite_mentions: bool,
    },

    /// Delete a task file from `.tasks/` and record a tombstone in SQLite.
    Delete {
        /// Task ID or historical alias.
        id: String,

        /// Also delete the task's own `.tasks/files/<ID>/` folder.
        #[arg(long)]
        delete_files: bool,
    },

    /// List suspected duplicate pairs among the project's open tasks.
    Duplicates {
        /// Maximum number of pairs, most alike first (0 for all). Defaults to 20 with `--json`, and
        /// to all of them otherwise.
        #[arg(long)]
        limit: Option<usize>,
    },

    /// Manage the project's manual checks library (`.tasks/checks/`).
    Check {
        #[command(subcommand)]
        action: CheckAction,
    },

    /// Show the user-facing changelog or uncollapsed dev ledger for tasks in range.
    Changelog {
        /// Only tasks done in a later version.
        #[arg(long)]
        since_version: Option<String>,
        /// Only tasks done on or after this date (YYYY-MM-DD).
        #[arg(long, conflicts_with = "since_version")]
        since_date: Option<String>,
        /// View to display: user-facing changelog (default) or full dev ledger.
        #[arg(long, value_enum, default_value_t = CliChangelogView::Changelog)]
        view: CliChangelogView,
        /// Ignore the last publish timestamp and show all matching history.
        #[arg(long)]
        all: bool,
        /// Filter to one subproject ID (or `none`).
        #[arg(long)]
        subproject: Option<String>,
        /// Include tasks currently in Review (changelog preview only).
        #[arg(long)]
        include_review: bool,
        /// Write the section into the project's changelog file and record the publish.
        #[arg(long)]
        write: bool,
    },

    /// Manage persistent release drafts, rollups, and published release records (.tasks/releases/).
    Release {
        #[command(subcommand)]
        action: ReleaseAction,
    },

    /// Link, create, unlink, or list files attached to a task.
    File {
        #[command(subcommand)]
        action: FileAction,
    },

    /// Report three-way repo/SQLite sync divergences without modifying files.
    SyncStatus {
        /// Inspect all tracked projects rather than only the active project.
        #[arg(long)]
        all: bool,
    },

    /// Resolve repo/SQLite divergences at project or task granularity.
    Sync {
        /// Whole-project sync direction (`push`, `pull`, or `latest`: the newest side of each task).
        #[arg(long, value_enum)]
        direction: Option<CliSyncDirection>,

        /// Resolve only a single task by ID or alias (requires `--keep`).
        #[arg(long, value_name = "ID")]
        task: Option<String>,

        /// Side to keep when resolving `--task` (`app` or `repo`).
        #[arg(long, value_enum)]
        keep: Option<CliTaskKeep>,
    },

    /// Inspect global and project-specific task templates.
    Templates {
        #[command(subcommand)]
        action: Option<TemplatesAction>,
    },

    /// Output compact project state, valid types/statuses, and workflow rules for AI agents.
    Prime {
        /// With `--json`, also list the other tracked projects while a project is active.
        #[arg(long)]
        include_projects: bool,
    },

    /// Check Koma's section in the current project's AGENTS.md, or refresh it with `--write`.
    AgentsMd {
        /// Add or refresh the section. Lines in it that aren't Koma's own move into the
        /// project's agent notes; Koma backs the file up first.
        #[arg(long)]
        write: bool,
    },

    /// Inspect or install Koma's bundled agent skills (`koma-grill`, `koma-work`, `koma-cycle`).
    Skill {
        #[command(subcommand)]
        action: SkillAction,
    },

    /// Manage subprojects for the current or named project.
    Subproject {
        #[command(subcommand)]
        action: SubprojectAction,
    },

    /// Start the stdio JSON-RPC 2.0 MCP server.
    Mcp {
        /// Omit destructive tools (`koma_delete_task`, `koma_move_task`) and reject calls to them.
        #[arg(long)]
        no_destructive: bool,
    },

    /// Queue an ephemeral work-cycle completion signal for Koma without touching `.tasks/`.
    Notify(NotifyArgs),

    /// Inspect backup status or trigger an immediate SQLite hot backup (`status` by default).
    Backup {
        #[command(subcommand)]
        action: Option<BackupAction>,
    },
}

#[derive(Debug, Clone, Copy, Subcommand)]
enum BackupAction {
    /// Show configured backup folder, dirty state, snapshot count, and last backup result.
    Status,
    /// Run an online hot backup into the configured backup folder right away.
    Run,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliNotifyKind {
    #[value(name = "work_complete", alias = "work-complete")]
    WorkComplete,
}

impl From<CliNotifyKind> for NotifyKind {
    fn from(value: CliNotifyKind) -> Self {
        match value {
            CliNotifyKind::WorkComplete => NotifyKind::WorkComplete,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliWorkStopReason {
    #[value(name = "queue_empty", alias = "queue-empty")]
    QueueEmpty,
    #[value(name = "limit_reached", alias = "limit-reached")]
    LimitReached,
    Stopped,
    Blocked,
}

impl From<CliWorkStopReason> for WorkStopReason {
    fn from(value: CliWorkStopReason) -> Self {
        match value {
            CliWorkStopReason::QueueEmpty => WorkStopReason::QueueEmpty,
            CliWorkStopReason::LimitReached => WorkStopReason::LimitReached,
            CliWorkStopReason::Stopped => WorkStopReason::Stopped,
            CliWorkStopReason::Blocked => WorkStopReason::Blocked,
        }
    }
}

#[derive(Debug, Args)]
struct NotifyArgs {
    /// Optional subproject ID or name.
    #[arg(long)]
    subproject: Option<String>,

    /// Notification kind.
    #[arg(long, value_enum, default_value_t = CliNotifyKind::WorkComplete)]
    kind: CliNotifyKind,

    /// Tasks moved to Done during the run.
    #[arg(long, alias = "done-count", default_value_t = 0)]
    done: u32,

    /// Tasks moved to Review during the run.
    #[arg(long, alias = "review-count", default_value_t = 0)]
    review: u32,

    /// Tasks deferred back to Pending.
    #[arg(long, alias = "deferred-count", default_value_t = 0)]
    deferred: u32,

    /// Eligible agent-ready tasks still remaining.
    #[arg(long, alias = "remaining-count", default_value_t = 0)]
    remaining: u32,

    /// Reason the work cycle ended.
    #[arg(long, value_enum)]
    stop_reason: Option<CliWorkStopReason>,

    /// Optional one-line summary.
    #[arg(long)]
    summary: Option<String>,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliChangelogView {
    Changelog,
    Ledger,
}

impl From<CliChangelogView> for koma_core::changelog::ChangelogViewKind {
    fn from(value: CliChangelogView) -> Self {
        match value {
            CliChangelogView::Changelog => Self::Changelog,
            CliChangelogView::Ledger => Self::Ledger,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliReleaseKind {
    Patch,
    Minor,
    Major,
}

impl From<CliReleaseKind> for koma_core::releases::ReleaseKind {
    fn from(value: CliReleaseKind) -> Self {
        match value {
            CliReleaseKind::Patch => Self::Patch,
            CliReleaseKind::Minor => Self::Minor,
            CliReleaseKind::Major => Self::Major,
        }
    }
}

#[derive(Debug, Subcommand)]
enum ReleaseAction {
    /// Inspect unreleased tasks, merge clusters, draft, collapsible patches, and published releases.
    Status {
        #[arg(long)]
        version: Option<String>,
        #[arg(long, value_enum)]
        kind: Option<CliReleaseKind>,
    },
    /// Save a curated section-body draft to `.tasks/releases/draft.json`.
    Draft {
        #[arg(long)]
        version: String,
        #[arg(long, value_enum)]
        kind: Option<CliReleaseKind>,
        #[arg(long, conflicts_with_all = ["markdown_file", "stdin"])]
        markdown: Option<String>,
        #[arg(long, conflicts_with_all = ["markdown", "stdin"])]
        markdown_file: Option<PathBuf>,
        #[arg(long, conflicts_with_all = ["markdown", "markdown_file"])]
        stdin: bool,
        #[arg(long = "task", value_delimiter = ',')]
        tasks: Option<Vec<String>>,
    },
    /// Discard `.tasks/releases/draft.json`.
    Discard,
    /// Publish a Patch, Minor, or Major release record and update the changelog file.
    Publish {
        #[arg(long)]
        version: Option<String>,
        #[arg(long, value_enum)]
        kind: Option<CliReleaseKind>,
        #[arg(long, conflicts_with = "markdown_file")]
        markdown: Option<String>,
        #[arg(long, conflicts_with = "markdown")]
        markdown_file: Option<PathBuf>,
    },
    /// Edit an already-published release record and optionally rewrite its section in CHANGELOG.md.
    Update {
        version: String,
        #[arg(long, conflicts_with_all = ["markdown_file", "stdin"])]
        markdown: Option<String>,
        #[arg(long, conflicts_with_all = ["markdown", "stdin"])]
        markdown_file: Option<PathBuf>,
        #[arg(long, conflicts_with_all = ["markdown", "markdown_file"])]
        stdin: bool,
        #[arg(long)]
        write_changelog: bool,
    },
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliSkillTarget {
    Agents,
    Claude,
    Cursor,
}

impl From<CliSkillTarget> for SkillTargetId {
    fn from(value: CliSkillTarget) -> Self {
        match value {
            CliSkillTarget::Agents => SkillTargetId::Agents,
            CliSkillTarget::Claude => SkillTargetId::Claude,
            CliSkillTarget::Cursor => SkillTargetId::Cursor,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliBundledSkill {
    #[value(name = "koma-grill")]
    Grill,
    #[value(name = "koma-work")]
    Work,
    #[value(name = "koma-cycle")]
    Cycle,
}

impl From<CliBundledSkill> for BundledSkillId {
    fn from(value: CliBundledSkill) -> Self {
        match value {
            CliBundledSkill::Grill => BundledSkillId::KomaGrill,
            CliBundledSkill::Work => BundledSkillId::KomaWork,
            CliBundledSkill::Cycle => BundledSkillId::KomaCycle,
        }
    }
}

#[derive(Debug, Subcommand)]
enum SkillAction {
    /// Show bundled agent skill status across managed user directories.
    Status {
        /// Restrict status output to one bundled skill (defaults to all).
        #[arg(long, value_enum)]
        skill: Option<CliBundledSkill>,
    },
    /// Install or update Koma's bundled agent skills.
    Install {
        /// Restrict install/update to one bundled skill (defaults to all).
        #[arg(long, value_enum)]
        skill: Option<CliBundledSkill>,
        /// Target directory to install or update (defaults to `agents`).
        #[arg(long, value_enum)]
        target: Option<CliSkillTarget>,
        /// Update only already-installed outdated copies (never auto-install missing skills or targets).
        #[arg(long)]
        update_only: bool,
        /// Install into `agents` plus all detected client folders.
        #[arg(long)]
        all_detected: bool,
    },
}

#[derive(Debug, Subcommand)]
enum SubprojectAction {
    /// List configured subprojects for the project (active only unless --include-archived is passed).
    List {
        /// Include archived subprojects.
        #[arg(long)]
        include_archived: bool,
    },
    /// Add a subproject (ID is slugified uniquely from name when omitted).
    Add {
        name: String,
        #[arg(long)]
        id: Option<String>,
        #[arg(long)]
        folder: Option<String>,
        #[arg(long)]
        description: Option<String>,
        #[arg(long)]
        icon: Option<String>,
    },
    /// Update a subproject's name, folder, description, or icon (ID stays immutable).
    Update {
        /// Existing subproject ID or name.
        target: String,
        #[arg(long)]
        name: Option<String>,
        #[arg(long)]
        folder: Option<String>,
        #[arg(long, conflicts_with = "folder")]
        clear_folder: bool,
        #[arg(long)]
        description: Option<String>,
        #[arg(long, conflicts_with = "description")]
        clear_description: bool,
        /// PascalCase Lucide icon name or project-relative file icon (`file:<path>`).
        #[arg(long)]
        icon: Option<String>,
        #[arg(long, conflicts_with = "icon")]
        clear_icon: bool,
        /// Archive (true) or unarchive (false) the subproject.
        #[arg(long)]
        archived: Option<bool>,
    },
    /// Archive a subproject (hides it from sidebar, pickers, and prime while keeping task tags).
    Archive {
        /// Existing subproject ID or name.
        target: String,
    },
    /// Unarchive an archived subproject.
    Unarchive {
        /// Existing subproject ID or name.
        target: String,
    },
    /// Remove a subproject (refuses if tasks remain unless --clear-tasks, --move-to, or --delete-tasks is passed).
    Remove {
        /// Existing subproject ID or name.
        target: String,
        #[arg(long, conflicts_with_all = ["move_to", "delete_tasks"])]
        clear_tasks: bool,
        #[arg(long, conflicts_with_all = ["clear_tasks", "delete_tasks"])]
        move_to: Option<String>,
        /// Delete open and parked tasks in the subproject (Done tasks move to no subproject unless --include-done is passed).
        #[arg(long, conflicts_with_all = ["clear_tasks", "move_to"])]
        delete_tasks: bool,
        /// Also delete Done tasks when --delete-tasks is passed.
        #[arg(long, requires = "delete_tasks")]
        include_done: bool,
        /// Also delete `.tasks/files/<ID>/` folders for deleted tasks when --delete-tasks is passed.
        #[arg(long, requires = "delete_tasks")]
        delete_files: bool,
    },
    /// Apply a JSON batch patch (`{ add?, update?, remove? }`) from a file or stdin.
    Apply {
        #[arg(long, conflicts_with = "stdin")]
        file: Option<PathBuf>,
        #[arg(long)]
        stdin: bool,
    },
}

#[derive(Debug, Subcommand)]
enum ProjectsAction {
    /// List registered projects with task and divergence counts.
    List {
        /// Include archived projects, which are hidden by default.
        #[arg(long)]
        archived: bool,
        /// With `--json`, include each project's whole configuration.
        #[arg(long)]
        full: bool,
    },
    /// Hide a project from the app and from "all projects" listings (its files are untouched).
    Archive { selector: String },
    /// Bring an archived project back.
    Restore { selector: String },
    /// Pin an existing `.tasks/` project directory.
    Add { path: PathBuf },
    /// Watch a parent folder recursively for `.tasks/` projects.
    Watch { path: PathBuf },
    /// Unregister a project from SQLite (keeps on-disk `.tasks/` files intact).
    Remove { selector: String },
}

#[derive(Debug, Subcommand)]
enum CheckAction {
    /// List checks with their last run and the tasks still waiting on them.
    List {
        /// Only checks linked to this task (ID or historical alias).
        #[arg(long)]
        task: Option<String>,
        /// Only this check.
        #[arg(long)]
        check: Option<String>,
        /// Only checks still waiting for a person: with `--task`, those that task still needs;
        /// otherwise, those with linked tasks in Review.
        #[arg(long)]
        outstanding: bool,
        /// With `--json`, include each check's sections and every run with its evidence.
        #[arg(long)]
        full: bool,
    },
    /// Add a check.
    Add {
        /// Short Title Case name.
        title: String,
        /// Legacy freeform Markdown steps.
        #[arg(long)]
        steps: Option<String>,
        /// Legacy or shared expected outcome.
        #[arg(long)]
        expected: Option<String>,
        /// Structured Main/Sub sections JSON (`{"main":[...],"sub":[...]}`).
        #[arg(long = "sections-json")]
        sections_json: Option<String>,
        /// Add a Main item (repeatable).
        #[arg(long = "main")]
        main: Vec<String>,
        /// Add a Sub item (repeatable).
        #[arg(long = "sub")]
        sub: Vec<String>,
        /// Task IDs that need this check (repeatable or comma-separated).
        #[arg(long = "task", value_delimiter = ',')]
        tasks: Vec<String>,
    },
    /// Update an existing check's title, structure, or legacy fields.
    Update {
        /// Check ID.
        check: String,
        /// Updated Title Case name.
        #[arg(long)]
        title: Option<String>,
        /// Updated legacy freeform Markdown steps.
        #[arg(long)]
        steps: Option<String>,
        /// Updated legacy or shared expected outcome.
        #[arg(long)]
        expected: Option<String>,
        /// Updated structured Main/Sub sections JSON (`{"main":[...],"sub":[...]}`).
        #[arg(long = "sections-json")]
        sections_json: Option<String>,
        /// Replace Main items (repeatable).
        #[arg(long = "main")]
        main: Vec<String>,
        /// Replace Sub items (repeatable).
        #[arg(long = "sub")]
        sub: Vec<String>,
    },
    /// Link a task to a check.
    Link { check: String, task: String },
    /// Unlink a task from a check.
    Unlink { check: String, task: String },
    /// Record a run (agent runs from the CLI are evidence only; humans verify in the app).
    Run {
        check: String,
        /// passed, failed, or partial.
        #[arg(long)]
        result: String,
        /// What was run and what it showed.
        #[arg(long, default_value = "")]
        evidence: String,
        /// Your model name, not your harness name (Gemini, not Antigravity); add the version only if your environment states it.
        #[arg(long)]
        author: Option<String>,
    },
    /// Import the project's TESTING.md table as checks (one time).
    Import,
}

#[derive(Debug, Subcommand)]
enum FileAction {
    /// Link an existing project file to a task.
    Add {
        /// Task ID or historical alias.
        id: String,
        /// File path, relative to the project folder or absolute inside it.
        path: String,
        /// Optional display title.
        #[arg(long)]
        title: Option<String>,
        /// Optional comment ID to link this file to.
        #[arg(long)]
        comment: Option<String>,
    },
    /// Create a new file in `.tasks/files/<ID>/` and link it (`.md` is added without an extension).
    New {
        /// Task ID or historical alias.
        id: String,
        /// New file name.
        name: String,
        /// Optional display title.
        #[arg(long)]
        title: Option<String>,
        /// Optional comment ID to link this file to.
        #[arg(long)]
        comment: Option<String>,
    },
    /// Unlink a file from a task or comment (the file stays on disk).
    Remove {
        /// Task ID or historical alias.
        id: String,
        /// The linked path as `koma file list` shows it.
        path: String,
        /// Optional comment ID whose link should be removed.
        #[arg(long)]
        comment: Option<String>,
    },
    /// List a task's files with their absolute paths.
    List {
        /// Task ID or historical alias.
        id: String,
    },
}

#[derive(Debug, Subcommand)]
enum TemplatesAction {
    /// List available templates (global plus active project overrides).
    List,
    /// Show a single template definition.
    Show { id: String },
}

#[derive(Debug, Args)]
struct ListArgs {
    #[arg(long)]
    status: Option<String>,
    #[arg(long, value_enum)]
    group: Option<CliStatusGroup>,
    #[arg(long, rename_all = "kebab-case")]
    r#type: Option<String>,
    #[arg(long)]
    label: Option<String>,
    #[arg(long)]
    quick_win: bool,
    #[arg(long, value_name = "1-10")]
    min_priority: Option<u8>,
    #[arg(long)]
    search: Option<String>,
    #[arg(long)]
    include_archived: bool,
    #[arg(long)]
    limit: Option<u32>,
    /// Keep only these effort sizes (xs, s, m, l, xl, or none; repeatable or comma-separated).
    #[arg(long, value_delimiter = ',')]
    effort: Vec<String>,
    /// Keep only tasks in this subproject (ID, or none for tasks without one).
    #[arg(long)]
    subproject: Option<String>,
    /// Span all tracked projects instead of scoping to the active CWD project.
    #[arg(long)]
    all: bool,
    /// With `--json`, include each task's description, comments and every other field.
    #[arg(long)]
    full: bool,
}

#[derive(Debug, Args)]
struct CreateArgs {
    /// Concise task title.
    title: String,

    /// Markdown description.
    #[arg(short = 'd', long)]
    description: Option<String>,

    /// Task type ID (defaults to template or project default).
    #[arg(long)]
    r#type: Option<String>,

    /// Initial status ID (defaults to template or `triage`).
    #[arg(long)]
    status: Option<String>,

    /// Priority 1..=10 (10 = Highest).
    #[arg(short = 'p', long, value_name = "1-10")]
    priority: Option<u8>,

    /// Labels to attach (repeatable or comma-separated).
    #[arg(short = 'l', long = "label", value_delimiter = ',')]
    labels: Option<Vec<String>>,

    /// Template ID override.
    #[arg(long)]
    template: Option<String>,

    /// Parent task/epic ID.
    #[arg(long)]
    parent: Option<String>,

    /// Blocker task IDs (repeatable or comma-separated).
    #[arg(long = "blocked-by", value_delimiter = ',')]
    blocked_by: Option<Vec<String>>,

    /// Related task IDs to handle together (repeatable or comma-separated).
    #[arg(long = "related", value_delimiter = ',')]
    related: Option<Vec<String>>,

    /// Effort estimate: xs, s, m, l, or xl.
    #[arg(long)]
    effort: Option<String>,

    /// Subproject ID or name (defaults to the template's).
    #[arg(long)]
    subproject: Option<String>,

    /// One user-facing changelog line.
    #[arg(long)]
    changelog_entry: Option<String>,

    /// Optional lowercase kebab-case Lucide icon name for user-facing changelogs.
    #[arg(long)]
    changelog_icon: Option<String>,

    /// Include this task's changelog entry in user-facing CHANGELOG.md (default).
    #[arg(long, conflicts_with = "exclude_from_changelog")]
    include_in_changelog: bool,

    /// Exclude this task's changelog entry from user-facing CHANGELOG.md (keeps it in dev ledger).
    #[arg(long, conflicts_with = "include_in_changelog")]
    exclude_from_changelog: bool,
}

#[derive(Debug, Args)]
struct UpdateArgs {
    /// Task ID or historical alias.
    id: String,

    #[arg(long)]
    title: Option<String>,
    #[arg(short = 'd', long)]
    description: Option<String>,
    #[arg(long)]
    r#type: Option<String>,
    #[arg(long)]
    status: Option<String>,
    #[arg(short = 'p', long, value_name = "1-10")]
    priority: Option<u8>,
    #[arg(long = "add-label", value_delimiter = ',')]
    add_labels: Vec<String>,
    #[arg(long = "remove-label", value_delimiter = ',')]
    remove_labels: Vec<String>,
    #[arg(long)]
    parent: Option<String>,
    #[arg(long, conflicts_with = "parent")]
    clear_parent: bool,
    #[arg(long = "blocked-by", value_delimiter = ',')]
    blocked_by: Option<Vec<String>>,
    /// Replace related task IDs (repeatable or comma-separated; pass "" to clear).
    #[arg(long = "related", value_delimiter = ',')]
    related: Option<Vec<String>>,
    /// Effort estimate: xs, s, m, l, or xl.
    #[arg(long)]
    effort: Option<String>,
    /// Remove the effort estimate.
    #[arg(long, conflicts_with = "effort")]
    clear_effort: bool,
    /// Subproject ID or name.
    #[arg(long)]
    subproject: Option<String>,
    /// Leave the task without a subproject.
    #[arg(long, conflicts_with = "subproject")]
    clear_subproject: bool,
    /// One user-facing changelog line (write it when moving to review).
    #[arg(long)]
    changelog_entry: Option<String>,
    /// Remove the changelog line, leaving the task out of the changelog.
    #[arg(long, conflicts_with = "changelog_entry")]
    clear_changelog_entry: bool,
    /// Optional lowercase kebab-case Lucide icon name for user-facing changelogs.
    #[arg(long)]
    changelog_icon: Option<String>,
    /// Remove the changelog icon.
    #[arg(long, conflicts_with = "changelog_icon")]
    clear_changelog_icon: bool,
    /// Include this task's changelog entry in user-facing CHANGELOG.md.
    #[arg(long, conflicts_with = "exclude_from_changelog")]
    include_in_changelog: bool,
    /// Exclude this task's changelog entry from user-facing CHANGELOG.md (keeps it in dev ledger).
    #[arg(long, conflicts_with = "include_in_changelog")]
    exclude_from_changelog: bool,
    /// When parking: why the task is deferred (saved as a Deferred comment).
    #[arg(long)]
    why_deferred: Option<String>,
    /// When parking: what evidence would justify picking the task back up.
    #[arg(long)]
    trigger: Option<String>,
    /// Author of the Deferred comment: your model name, not your harness name.
    #[arg(long, default_value = "agent")]
    author: String,
    /// Reasoning effort for the Deferred comment. Defaults to CLAUDE_EFFORT when set; omit it when unknown, never guess.
    #[arg(long)]
    reasoning_effort: Option<String>,
}

/// The environment variable Claude Code sets to its current effort level in shell commands.
const CLAUDE_EFFORT_ENV: &str = "CLAUDE_EFFORT";

/// The effort given by flag, or else the one the agent's environment states.
fn agent_reasoning_effort(flag: Option<String>) -> Option<String> {
    flag.or_else(|| {
        let stated = std::env::var(CLAUDE_EFFORT_ENV).ok();
        normalize_reasoning_effort(stated.as_deref()).ok().flatten()
    })
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliStatusGroup {
    Triage,
    Pending,
    Active,
    Review,
    Done,
    Parked,
}

impl From<CliStatusGroup> for StatusGroup {
    fn from(value: CliStatusGroup) -> Self {
        match value {
            CliStatusGroup::Triage => Self::Triage,
            CliStatusGroup::Pending => Self::Pending,
            CliStatusGroup::Active => Self::Active,
            CliStatusGroup::Review => Self::Review,
            CliStatusGroup::Done => Self::Done,
            CliStatusGroup::Parked => Self::Parked,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliAuthorType {
    Human,
    Agent,
}

impl From<CliAuthorType> for AuthorType {
    fn from(value: CliAuthorType) -> Self {
        match value {
            CliAuthorType::Human => Self::Human,
            CliAuthorType::Agent => Self::Agent,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliSyncDirection {
    Push,
    Pull,
    Latest,
}

impl From<CliSyncDirection> for ProjectSyncDirection {
    fn from(value: CliSyncDirection) -> Self {
        match value {
            CliSyncDirection::Push => Self::PushAppToRepo,
            CliSyncDirection::Pull => Self::PullRepoToApp,
            CliSyncDirection::Latest => Self::Latest,
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliTaskKeep {
    App,
    Repo,
}

impl From<CliTaskKeep> for TaskSyncResolution {
    fn from(value: CliTaskKeep) -> Self {
        match value {
            CliTaskKeep::App => Self::KeepApp,
            CliTaskKeep::Repo => Self::KeepRepo,
        }
    }
}

#[derive(Serialize)]
struct JsonSuccessEnvelope<T: Serialize> {
    ok: bool,
    data: T,
}

#[derive(Serialize)]
struct JsonErrorEnvelope<'a> {
    ok: bool,
    error: JsonErrorBody<'a>,
}

#[derive(Serialize)]
struct JsonErrorBody<'a> {
    code: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct RemoveProjectResult {
    removed: bool,
    uid: String,
    name: String,
}

#[derive(Serialize)]
struct DeleteTaskResult {
    deleted: bool,
    id: String,
}

enum RenderedOutput {
    Nothing,
    Output {
        json: serde_json::Value,
        human: String,
    },
}

impl RenderedOutput {
    fn from_data<T: Serialize>(data: T, human: String) -> KomaResult<Self> {
        Ok(Self::Output {
            json: serde_json::to_value(data)?,
            human,
        })
    }
}

fn format_json_success(data: &serde_json::Value) -> KomaResult<String> {
    let envelope = JsonSuccessEnvelope { ok: true, data };
    Ok(serde_json::to_string(&envelope)?)
}

fn format_json_error(code: &str, message: &str) -> String {
    let envelope = JsonErrorEnvelope {
        ok: false,
        error: JsonErrorBody { code, message },
    };
    serde_json::to_string(&envelope).unwrap_or_else(|_| {
        r#"{"ok":false,"error":{"code":"JSON_ERROR","message":"Error"}}"#.into()
    })
}

fn default_project_name(cwd: &Path) -> String {
    cwd.file_name()
        .and_then(|n| n.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Project")
        .to_string()
}

fn derive_default_prefix(name: &str) -> String {
    let initials: String = name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .filter_map(|word| word.chars().next())
        .map(|c| c.to_ascii_uppercase())
        .take(5)
        .collect();
    if initials.len() >= 2 {
        return initials;
    }

    let leading: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_uppercase())
        .take(4)
        .collect();
    if leading.is_empty() {
        "TASK".to_string()
    } else {
        leading
    }
}

fn open_engine() -> KomaResult<(Engine, PathBuf)> {
    let data_dir = resolve_data_dir(BuildKind::current())?;
    let db_path = data_dir.join(DB_FILE_NAME);
    let engine = Engine::open_for_this_build(&db_path)?;
    let cwd = std::env::current_dir()?;
    Ok((engine, cwd))
}

fn resolve_task_record(
    engine: &Engine,
    cwd: &Path,
    project_flag: Option<&str>,
    id_or_alias: &str,
) -> KomaResult<TaskRecord> {
    if let Some(selector) = project_flag {
        let proj = engine.resolve_project_for_cwd(cwd, Some(selector))?;
        return engine.get_task(id_or_alias, Some(&proj.uid));
    }
    if let Ok(local) = engine.resolve_project_for_cwd(cwd, None)
        && let Ok(record) = engine.get_task(id_or_alias, Some(&local.uid))
    {
        return Ok(record);
    }
    engine.get_task(id_or_alias, None)
}

fn resolve_task_detail(
    engine: &Engine,
    cwd: &Path,
    project_flag: Option<&str>,
    id_or_alias: &str,
) -> KomaResult<TaskDetail> {
    if let Some(selector) = project_flag {
        let proj = engine.resolve_project_for_cwd(cwd, Some(selector))?;
        return engine.get_task_detail(id_or_alias, Some(&proj.uid));
    }
    if let Ok(local) = engine.resolve_project_for_cwd(cwd, None)
        && let Ok(detail) = engine.get_task_detail(id_or_alias, Some(&local.uid))
    {
        return Ok(detail);
    }
    engine.get_task_detail(id_or_alias, None)
}

fn resolve_optional_project(
    engine: &Engine,
    cwd: &Path,
    project_flag: Option<&str>,
) -> KomaResult<Option<StoredProject>> {
    if let Some(selector) = project_flag {
        return engine
            .resolve_project_for_cwd(cwd, Some(selector))
            .map(Some);
    }
    Ok(engine.resolve_project_for_cwd(cwd, None).ok())
}

fn clean_list(items: Vec<String>) -> Vec<String> {
    items
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn parse_cli_check_sections(
    sections_json: Option<&str>,
    main: Vec<String>,
    sub: Vec<String>,
) -> KomaResult<Option<CheckSections>> {
    if let Some(raw) = sections_json {
        let parsed: CheckSections = serde_json::from_str(raw)
            .map_err(|e| KomaError::Validation(format!("Invalid --sections-json: {e}")))?;
        return Ok(Some(parsed));
    }
    let main_items: Vec<CheckItem> = clean_list(main)
        .into_iter()
        .map(|text| CheckItem {
            id: String::new(),
            text,
            expected: None,
        })
        .collect();
    let sub_items: Vec<CheckItem> = clean_list(sub)
        .into_iter()
        .map(|text| CheckItem {
            id: String::new(),
            text,
            expected: None,
        })
        .collect();
    if main_items.is_empty() && sub_items.is_empty() {
        return Ok(None);
    }
    Ok(Some(CheckSections {
        main: if main_items.is_empty() {
            Vec::new()
        } else {
            vec![CheckGroup {
                header: None,
                items: main_items,
            }]
        },
        sub: if sub_items.is_empty() {
            Vec::new()
        } else {
            vec![CheckGroup {
                header: None,
                items: sub_items,
            }]
        },
    }))
}

fn format_projects_human(projects: &[ProjectSummary]) -> String {
    if projects.is_empty() {
        return "No tracked projects. Run `koma init` inside a project or `koma projects add <path>`.".to_string();
    }
    let mut lines = Vec::with_capacity(projects.len());
    for proj in projects {
        lines.push(format!(
            "{}{} [{}] — {} open, {} review, {} triage, {} diverged ({})",
            proj.name,
            if proj.is_archived { " (archived)" } else { "" },
            proj.prefix,
            proj.open_count,
            proj.review_count,
            proj.triage_count,
            proj.divergence_count,
            proj.path
        ));
    }
    lines.join("\n")
}

/// Renders a task list: compact summaries in JSON, as the MCP tools return, unless `full`.
fn render_tasks(tasks: Vec<TaskRecord>, full: bool) -> KomaResult<RenderedOutput> {
    let human = format_tasks_human(&tasks);
    if full {
        return RenderedOutput::from_data(tasks, human);
    }
    let summaries: Vec<McpTaskSummary> = tasks.into_iter().map(McpTaskSummary::from).collect();
    RenderedOutput::from_data(summaries, human)
}

fn format_tasks_human(tasks: &[TaskRecord]) -> String {
    if tasks.is_empty() {
        return "No matching tasks.".to_string();
    }
    let mut lines = Vec::with_capacity(tasks.len());
    for rec in tasks {
        let labels = if rec.task.labels.is_empty() {
            String::new()
        } else {
            format!(" [{}]", rec.task.labels.join(", "))
        };
        let blocked = if rec.task.blocked_by.is_empty() {
            String::new()
        } else {
            format!(" (blocked by {})", rec.task.blocked_by.join(", "))
        };
        let effort = rec.task.effort.map(Effort::label).unwrap_or("-");
        lines.push(format!(
            "{:<10} [P{:>2}] {:<2} {:<12} {:<10} {}{}{}",
            rec.task.id,
            rec.task.priority,
            effort,
            rec.task.status,
            rec.task.task_type,
            rec.task.title,
            labels,
            blocked
        ));
    }
    lines.join("\n")
}

fn format_task_detail_human(detail: &TaskDetail) -> String {
    let task = &detail.record.task;
    let mut lines = vec![
        format!("{} — {}", task.id, task.title),
        format!(
            "Project: {} ({}) | Status: {} | Type: {} | Priority: {}/10",
            detail.record.project_name,
            detail.record.project_prefix,
            task.status,
            task.task_type,
            task.priority
        ),
    ];
    if !task.aliases.is_empty() {
        lines.push(format!("Aliases: {}", task.aliases.join(", ")));
    }
    if !task.labels.is_empty() {
        lines.push(format!("Labels: {}", task.labels.join(", ")));
    }
    if let Some(effort) = task.effort {
        lines.push(format!("Effort: {}", effort.label()));
    }
    if task.created_version.is_some() || task.done_version.is_some() {
        lines.push(format!(
            "Versions: created {} | done {}",
            task.created_version.as_deref().unwrap_or("-"),
            task.done_version.as_deref().unwrap_or("-")
        ));
    }
    if let Some(entry) = &task.changelog_entry {
        lines.push(format!("Changelog Entry: {entry}"));
    }
    if let Some(icon) = &task.changelog_icon {
        lines.push(format!("Changelog Icon: {icon}"));
    }
    if let Some(link) = &task.github {
        lines.push(format!("GitHub: #{} {}", link.number, link.url));
    }
    for check in &detail.checks {
        let state = if check.outstanding {
            "needs testing"
        } else {
            "verified"
        };
        lines.push(format!("Check: {} ({state})", check.title));
    }
    for file in &detail.files {
        let missing = if file.exists { "" } else { " (missing)" };
        lines.push(format!("File: {}{missing}", file.absolute_path));
    }
    if let Some(sub) = &detail.subproject {
        let mut line = format!("Subproject: {} ({})", sub.name, sub.id);
        if let Some(folder) = &sub.folder {
            line.push_str(&format!(" | Folder: {folder}"));
        }
        if let Some(description) = &sub.description {
            line.push_str(&format!(" | {description}"));
        }
        lines.push(line);
    }
    if let Some(parent) = &task.parent {
        lines.push(format!("Parent: {parent}"));
    }
    if !detail.blockers.is_empty() {
        let blocker_summaries: Vec<String> = detail
            .blockers
            .iter()
            .map(|b| format!("{} [{}] {}", b.id, b.status, b.title))
            .collect();
        lines.push(format!("Blocked By: {}", blocker_summaries.join("; ")));
    } else if !task.blocked_by.is_empty() {
        lines.push(format!("Blocked By: {}", task.blocked_by.join(", ")));
    }
    if !task.related.is_empty() {
        lines.push(format!("Related: {}", task.related.join(", ")));
    }
    if !task.description.trim().is_empty() {
        lines.push(String::new());
        lines.push(task.description.clone());
    }
    if !detail.mentions.is_empty() {
        lines.push(String::new());
        lines.push("Mentioned Tasks:".to_string());
        for mention in &detail.mentions {
            lines.push(format!(
                "  - {} ({}) [{}]: {}",
                mention.id, mention.project_name, mention.status, mention.title
            ));
        }
    }
    if !task.comments.is_empty() {
        lines.push(String::new());
        lines.push(format!("Comments ({}):", task.comments.len()));
        for comment in &task.comments {
            let effort = comment
                .reasoning_effort
                .as_deref()
                .map(|effort| format!(", {effort} effort"))
                .unwrap_or_default();
            lines.push(format!(
                "  - [{}] {} ({:?}{effort}): {}",
                comment.created_at, comment.author, comment.author_type, comment.body
            ));
        }
    }
    lines.join("\n")
}

fn format_sync_status_human(statuses: &[ProjectSyncStatus]) -> String {
    if statuses.is_empty() {
        return "No tracked projects to check.".to_string();
    }
    let mut lines = Vec::new();
    for status in statuses {
        let branch = status.current_branch.as_deref().unwrap_or("none");
        let last = status.last_synced_branch.as_deref().unwrap_or("none");
        lines.push(format!(
            "{}: {} divergence(s), {} parse warning(s) (branch: {}, last synced: {})",
            status.project_name,
            status.divergences.len(),
            status.parse_warnings.len(),
            branch,
            last
        ));
        for div in &status.divergences {
            lines.push(format!("  - {}: {:?}", div.task_id, div.sync_state));
        }
        for warn in &status.parse_warnings {
            lines.push(format!("  ! {warn}"));
        }
    }
    lines.join("\n")
}

fn format_sync_resolution_human(summary: &SyncResolutionSummary) -> String {
    format!(
        "Synced project {}: {} pushed, {} pulled, {} files removed, {} DB rows removed ({} remaining divergences).",
        summary.project_uid,
        summary.pushed_count,
        summary.pulled_count,
        summary.deleted_files_count,
        summary.removed_db_count,
        summary.remaining_divergences
    )
}

fn format_move_human(result: &MoveTaskResult) -> String {
    let mut msg = format!(
        "Moved {} -> {} ({})",
        result.old_id, result.new_id, result.task.status
    );
    if !result.rewritten_task_ids.is_empty() {
        msg.push_str(&format!(
            "; rewrote mentions in {}",
            result.rewritten_task_ids.join(", ")
        ));
    }
    if !result.warnings.is_empty() {
        msg.push('\n');
        msg.push_str(&result.warnings.join("\n"));
    }
    msg
}

fn format_templates_human(templates: &[Template]) -> String {
    if templates.is_empty() {
        return "No templates configured.".to_string();
    }
    let mut lines = Vec::with_capacity(templates.len());
    for tmpl in templates {
        lines.push(format!(
            "{} — {} (type: {}, status: {}, priority: {})",
            tmpl.id,
            tmpl.name,
            tmpl.default_type.as_deref().unwrap_or("-"),
            tmpl.default_status.as_deref().unwrap_or("-"),
            tmpl.default_priority
                .map(|p| p.to_string())
                .unwrap_or_else(|| "-".to_string())
        ));
    }
    lines.join("\n")
}

fn execute_command(cli: Cli) -> KomaResult<RenderedOutput> {
    let project_flag = cli.project.as_deref();

    match cli.command {
        Command::Version => {
            let meta = koma_core::app_meta();
            let human = format!("{} {}", meta.name, meta.version);
            RenderedOutput::from_data(meta, human)
        }
        Command::Init { prefix, name } => {
            let (engine, cwd) = open_engine()?;
            let resolved_name = name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| default_project_name(&cwd));
            let resolved_prefix = prefix
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| derive_default_prefix(&resolved_name));
            let summary = engine.init_project(&cwd, &resolved_name, &resolved_prefix)?;
            let human = format!(
                "Initialized {} [{}] at {}",
                summary.name, summary.prefix, summary.path
            );
            RenderedOutput::from_data(summary, human)
        }
        Command::Projects { action } => {
            let (engine, cwd) = open_engine()?;
            match action.unwrap_or(ProjectsAction::List {
                archived: false,
                full: false,
            }) {
                ProjectsAction::List { archived, full } => {
                    let mut projects = engine.list_projects_summary()?;
                    if !archived {
                        projects.retain(|proj| !proj.is_archived);
                    }
                    let human = format_projects_human(&projects);
                    if full {
                        RenderedOutput::from_data(projects, human)
                    } else {
                        let compact: Vec<CompactProjectEntry> =
                            projects.iter().map(CompactProjectEntry::from).collect();
                        RenderedOutput::from_data(compact, human)
                    }
                }
                ProjectsAction::Archive { selector } => {
                    let proj = engine.resolve_project_for_cwd(&cwd, Some(&selector))?;
                    let summary = engine.set_project_archived(&proj.uid, true)?;
                    let human = format!("Archived {} [{}]", summary.name, summary.prefix);
                    RenderedOutput::from_data(summary, human)
                }
                ProjectsAction::Restore { selector } => {
                    let proj = engine.resolve_project_for_cwd(&cwd, Some(&selector))?;
                    let summary = engine.set_project_archived(&proj.uid, false)?;
                    let human = format!("Restored {} [{}]", summary.name, summary.prefix);
                    RenderedOutput::from_data(summary, human)
                }
                ProjectsAction::Add { path } => {
                    let abs = if path.is_absolute() {
                        path
                    } else {
                        cwd.join(path)
                    };
                    let summary = engine.pin_project(&abs)?;
                    let human = format!(
                        "Pinned project {} [{}] ({})",
                        summary.name, summary.prefix, summary.path
                    );
                    RenderedOutput::from_data(summary, human)
                }
                ProjectsAction::Watch { path } => {
                    let abs = if path.is_absolute() {
                        path
                    } else {
                        cwd.join(path)
                    };
                    let projects = engine.add_watched_root(&abs)?;
                    let human = format!(
                        "Added watched root {}. {} tracked project(s).",
                        abs.display(),
                        projects.len()
                    );
                    RenderedOutput::from_data(projects, human)
                }
                ProjectsAction::Remove { selector } => {
                    let proj = engine.resolve_project_for_cwd(&cwd, Some(&selector))?;
                    let removed = engine.remove_project(&proj.uid)?;
                    let human = format!("Unregistered {} ({})", proj.name, proj.path);
                    RenderedOutput::from_data(
                        RemoveProjectResult {
                            removed,
                            uid: proj.uid,
                            name: proj.name,
                        },
                        human,
                    )
                }
            }
        }
        Command::List(args) => {
            let (engine, cwd) = open_engine()?;
            let project_uid = if args.all {
                None
            } else {
                Some(engine.resolve_project_for_cwd(&cwd, project_flag)?.uid)
            };
            let filter = TaskFilter {
                project_uid,
                status: args.status,
                group: args.group.map(Into::into),
                task_type: args.r#type,
                label: args.label,
                quick_win_only: args.quick_win.then_some(true),
                min_priority: args.min_priority,
                search: args.search,
                include_archived: args.include_archived.then_some(true),
                limit: args.limit,
                effort: (!args.effort.is_empty()).then_some(args.effort),
                subproject: args.subproject,
            };
            render_tasks(engine.list_tasks(filter)?, args.full)
        }
        Command::Ready {
            limit,
            all,
            effort,
            full,
        } => {
            let (engine, cwd) = open_engine()?;
            let project_uid = if all {
                None
            } else {
                Some(engine.resolve_project_for_cwd(&cwd, project_flag)?.uid)
            };
            let effort = (!effort.is_empty()).then_some(effort);
            render_tasks(
                engine.ready_tasks_with_effort(project_uid.as_deref(), effort, limit)?,
                full,
            )
        }
        Command::Show { id } => {
            let (engine, cwd) = open_engine()?;
            let detail = resolve_task_detail(&engine, &cwd, project_flag, &id)?;
            let human = format_task_detail_human(&detail);
            RenderedOutput::from_data(detail, human)
        }
        Command::Create(args) => {
            let (engine, cwd) = open_engine()?;
            let proj = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let record = engine.create_task(CreateTaskInput {
                project_uid: proj.uid,
                title: args.title,
                description: args.description,
                task_type: args.r#type,
                status: args.status,
                priority: args.priority,
                labels: args.labels.map(clean_list),
                template_id: args.template,
                parent: args.parent,
                blocked_by: args.blocked_by.map(clean_list),
                related: args.related.map(clean_list),
                effort: args.effort.as_deref().map(Effort::parse).transpose()?,
                subproject: args.subproject,
                changelog_entry: args.changelog_entry,
                changelog_icon: args.changelog_icon,
                include_in_changelog: if args.exclude_from_changelog {
                    Some(false)
                } else if args.include_in_changelog {
                    Some(true)
                } else {
                    None
                },
            })?;
            print_structure_warnings(&engine, &record)?;
            for similar in engine.similar_tasks(SimilarTasksQuery {
                title: record.task.title.clone(),
                project_uid: Some(record.project_uid.clone()),
                exclude_id: Some(record.task.id.clone()),
                ..Default::default()
            })? {
                eprintln!(
                    "similar: {} [{}] {}",
                    similar.task.id, similar.task.status, similar.task.title
                );
            }
            let human = format!(
                "Created {} — {} ({}, P{})",
                record.task.id, record.task.title, record.task.status, record.task.priority
            );
            RenderedOutput::from_data(record, human)
        }
        Command::Update(args) => {
            let (engine, cwd) = open_engine()?;
            let existing = resolve_task_record(&engine, &cwd, project_flag, &args.id)?;
            let add_labels = (!args.add_labels.is_empty()).then(|| clean_list(args.add_labels));
            let remove_labels =
                (!args.remove_labels.is_empty()).then(|| clean_list(args.remove_labels));
            let effort = if args.clear_effort {
                Some(None)
            } else {
                args.effort
                    .as_deref()
                    .map(Effort::parse)
                    .transpose()?
                    .map(Some)
            };
            let parent = if args.clear_parent {
                Some(None)
            } else {
                args.parent.map(Some)
            };
            let updated = engine.update_task(
                &existing.task.id,
                Some(&existing.project_uid),
                UpdateTaskInput {
                    title: args.title,
                    description: args.description,
                    task_type: args.r#type,
                    status: args.status,
                    priority: args.priority,
                    parent,
                    blocked_by: args.blocked_by.map(clean_list),
                    related: args.related.map(clean_list),
                    add_labels,
                    remove_labels,
                    effort,
                    subproject: if args.clear_subproject {
                        Some(None)
                    } else {
                        args.subproject.map(Some)
                    },
                    changelog_entry: if args.clear_changelog_entry {
                        Some(None)
                    } else {
                        args.changelog_entry.map(Some)
                    },
                    changelog_icon: if args.clear_changelog_icon {
                        Some(None)
                    } else {
                        args.changelog_icon.map(Some)
                    },
                    include_in_changelog: if args.exclude_from_changelog {
                        Some(false)
                    } else if args.include_in_changelog {
                        Some(true)
                    } else {
                        None
                    },
                    ..Default::default()
                },
            )?;
            let updated = if args.why_deferred.is_some() || args.trigger.is_some() {
                engine.add_deferral_note(
                    &updated.task.id,
                    Some(&updated.project_uid),
                    DeferralNoteInput {
                        why_deferred: args.why_deferred,
                        trigger: args.trigger,
                        author: args.author,
                        author_type: AuthorType::Agent,
                        reasoning_effort: agent_reasoning_effort(args.reasoning_effort),
                    },
                )?
            } else {
                updated
            };
            print_structure_warnings(&engine, &updated)?;
            let human = format!(
                "Updated {} — {} ({}, P{})",
                updated.task.id, updated.task.title, updated.task.status, updated.task.priority
            );
            RenderedOutput::from_data(updated, human)
        }
        Command::Comment {
            id,
            body,
            author,
            author_type,
            reasoning_effort,
            files,
            new_files,
        } => {
            let (engine, cwd) = open_engine()?;
            let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
            let kind: AuthorType = author_type.into();
            let resolved_author = author
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| match kind {
                    AuthorType::Human => std::env::var("USERNAME")
                        .or_else(|_| std::env::var("USER"))
                        .unwrap_or_else(|_| "human".to_string()),
                    AuthorType::Agent => "agent".to_string(),
                });
            let mut comment_files: Vec<AddTaskFileInput> = files
                .into_iter()
                .map(|path| AddTaskFileInput {
                    path: Some(path),
                    ..Default::default()
                })
                .collect();
            comment_files.extend(new_files.into_iter().map(|name| AddTaskFileInput {
                new_file: Some(name),
                ..Default::default()
            }));
            let updated = engine.add_comment(
                &existing.task.id,
                Some(&existing.project_uid),
                AddCommentInput {
                    author: resolved_author,
                    author_type: kind,
                    body,
                    files: comment_files,
                    reasoning_effort: agent_reasoning_effort(reasoning_effort),
                },
            )?;
            let human = format!(
                "Added comment to {} ({} comment(s))",
                updated.task.id,
                updated.task.comments.len()
            );
            RenderedOutput::from_data(updated, human)
        }
        Command::Move {
            id,
            to,
            rewrite_mentions,
        } => {
            let (engine, cwd) = open_engine()?;
            let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
            let target = engine.resolve_project_for_cwd(&cwd, Some(&to))?;
            let result = engine.move_task(MoveTaskInput {
                task_id: existing.task.id,
                target_project_uid: target.uid,
                rewrite_mentions,
            })?;
            let human = format_move_human(&result);
            RenderedOutput::from_data(result, human)
        }
        Command::Changelog {
            since_version,
            since_date,
            view,
            all,
            subproject,
            include_review,
            write,
        } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let range = ChangelogRange {
                since_version,
                since_date,
                view: Some(view.into()),
                all_history: all.then_some(true),
                subproject,
                include_review: include_review.then_some(true),
            };
            let preview = if write {
                engine.publish_changelog(&project.uid, range)?
            } else {
                engine.changelog_preview(&project.uid, range)?
            };
            let human = if preview.items.is_empty() {
                "No matching tasks in this range.".to_string()
            } else if write {
                format!(
                    "Wrote {} entries to changelog.\n\n{}",
                    preview.items.len(),
                    preview.markdown
                )
            } else {
                preview.markdown.clone()
            };
            RenderedOutput::from_data(preview, human)
        }
        Command::Release { action } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let read_markdown_arg = |text: Option<String>,
                                     file: Option<PathBuf>,
                                     use_stdin: bool|
             -> koma_core::error::KomaResult<String> {
                if let Some(inline) = text {
                    return Ok(inline);
                }
                if let Some(path) = file {
                    return Ok(std::fs::read_to_string(path)?);
                }
                if use_stdin {
                    let mut buf = String::new();
                    std::io::Read::read_to_string(&mut std::io::stdin(), &mut buf)?;
                    return Ok(buf);
                }
                Ok(String::new())
            };
            match action {
                ReleaseAction::Status { version, kind } => {
                    let ws = engine.release_workspace(
                        &project.uid,
                        version.as_deref(),
                        kind.map(Into::into),
                    )?;
                    let human = format!(
                        "Release {} ({:?}) -> {}\nUnreleased tasks: {}\nClusters: {}\nCollapsible patch sections: {}\nPublished records: {}",
                        ws.target_version,
                        ws.kind,
                        ws.changelog_path,
                        ws.unreleased_tasks.len(),
                        ws.clusters.len(),
                        ws.collapsible_patch_sections.len(),
                        ws.published.len()
                    );
                    RenderedOutput::from_data(ws, human)
                }
                ReleaseAction::Draft {
                    version,
                    kind,
                    markdown,
                    markdown_file,
                    stdin,
                    tasks,
                } => {
                    let body = read_markdown_arg(markdown, markdown_file, stdin)?;
                    let record = engine.save_release_draft(
                        &project.uid,
                        koma_core::releases::SaveReleaseDraftInput {
                            version,
                            kind: kind.map(Into::into),
                            markdown: body,
                            source_task_ids: tasks.map(clean_list),
                        },
                    )?;
                    let human = format!(
                        "Saved draft for {} ({:?}, {} source task(s)).",
                        record.version,
                        record.kind,
                        record.source_task_ids.len()
                    );
                    RenderedOutput::from_data(record, human)
                }
                ReleaseAction::Discard => {
                    engine.discard_release_draft(&project.uid)?;
                    RenderedOutput::from_data(
                        serde_json::json!({ "discarded": true }),
                        "Discarded release draft.".to_string(),
                    )
                }
                ReleaseAction::Publish {
                    version,
                    kind,
                    markdown,
                    markdown_file,
                } => {
                    let body = if markdown.is_some() || markdown_file.is_some() {
                        Some(read_markdown_arg(markdown, markdown_file, false)?)
                    } else {
                        None
                    };
                    let result = engine.publish_release(
                        &project.uid,
                        koma_core::releases::PublishReleaseInput {
                            version,
                            kind: kind.map(Into::into),
                            markdown: body,
                            source_task_ids: None,
                        },
                    )?;
                    let human = if result.wrote_changelog {
                        format!(
                            "Published {} to {} (collapsed: {}).",
                            result.release.version,
                            result.changelog_path,
                            result.collapsed_sections.len()
                        )
                    } else {
                        format!(
                            "Published internal release {} ({} left unchanged).",
                            result.release.version, result.changelog_path
                        )
                    };
                    RenderedOutput::from_data(result, human)
                }
                ReleaseAction::Update {
                    version,
                    markdown,
                    markdown_file,
                    stdin,
                    write_changelog,
                } => {
                    let body = read_markdown_arg(markdown, markdown_file, stdin)?;
                    let result = engine.update_published_release(
                        &project.uid,
                        koma_core::releases::UpdatePublishedReleaseInput {
                            version,
                            markdown: body,
                            update_changelog_file: write_changelog,
                        },
                    )?;
                    let human = if result.wrote_changelog {
                        format!(
                            "Updated {} and wrote {}.",
                            result.release.version, result.changelog_path
                        )
                    } else {
                        format!("Updated release record {}.", result.release.version)
                    };
                    RenderedOutput::from_data(result, human)
                }
            }
        }
        Command::Check { action } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?.uid;
            match action {
                CheckAction::List {
                    task,
                    check,
                    outstanding,
                    full,
                } => {
                    let is_filtered = task.is_some() || outstanding;
                    let checks = engine.find_checks(
                        &project,
                        &CheckFilter {
                            task,
                            check,
                            outstanding_only: outstanding,
                        },
                    )?;
                    let human = if checks.is_empty() && is_filtered {
                        "No matching checks.".to_string()
                    } else if checks.is_empty() {
                        "No checks yet.".to_string()
                    } else {
                        checks
                            .iter()
                            .map(|c| {
                                let last = c
                                    .last_run
                                    .as_ref()
                                    .map(|r| format!("{:?} by {}", r.result, r.author))
                                    .unwrap_or_else(|| "never run".to_string());
                                let waiting = if c.outstanding_for.is_empty() {
                                    String::new()
                                } else {
                                    format!("  needs testing: {}", c.outstanding_for.join(", "))
                                };
                                format!("{}  {} ({last}){waiting}", c.check.id, c.check.title)
                            })
                            .collect::<Vec<_>>()
                            .join("\n")
                    };
                    let listed: Vec<McpCheckSummary> = checks
                        .into_iter()
                        .map(|summary| McpCheckSummary::new(summary, full))
                        .collect();
                    RenderedOutput::from_data(listed, human)
                }
                CheckAction::Add {
                    title,
                    steps,
                    expected,
                    sections_json,
                    main,
                    sub,
                    tasks,
                } => {
                    let sections = parse_cli_check_sections(sections_json.as_deref(), main, sub)?;
                    let check = engine.create_check(
                        &project,
                        CreateCheckInput {
                            title,
                            sections,
                            steps,
                            expected,
                            tasks: Some(clean_list(tasks)),
                        },
                    )?;
                    let human = format!("Added check {} — {}", check.id, check.title);
                    RenderedOutput::from_data(check, human)
                }
                CheckAction::Update {
                    check,
                    title,
                    steps,
                    expected,
                    sections_json,
                    main,
                    sub,
                } => {
                    let sections = parse_cli_check_sections(sections_json.as_deref(), main, sub)?;
                    let check = engine.update_check(
                        &project,
                        &check,
                        UpdateCheckInput {
                            title,
                            sections,
                            steps,
                            expected,
                        },
                    )?;
                    let human = format!("Updated check {} — {}", check.id, check.title);
                    RenderedOutput::from_data(check, human)
                }
                CheckAction::Link { check, task } => {
                    let check = engine.link_check(&project, &check, &task, true)?;
                    let human = format!("Linked {task} to {}", check.id);
                    RenderedOutput::from_data(check, human)
                }
                CheckAction::Unlink { check, task } => {
                    let check = engine.link_check(&project, &check, &task, false)?;
                    let human = format!("Unlinked {task} from {}", check.id);
                    RenderedOutput::from_data(check, human)
                }
                CheckAction::Run {
                    check,
                    result,
                    evidence,
                    author,
                } => {
                    let result = match result.trim().to_ascii_lowercase().as_str() {
                        "passed" => CheckResult::Passed,
                        "failed" => CheckResult::Failed,
                        "partial" => CheckResult::Partial,
                        other => {
                            return Err(KomaError::Validation(format!(
                                "Result must be passed, failed or partial, got '{other}'"
                            )));
                        }
                    };
                    let check = engine.record_check_run(
                        &project,
                        &check,
                        RecordRunInput {
                            result,
                            evidence,
                            author: author.unwrap_or_default(),
                            author_type: AuthorType::Agent,
                            item_results: None,
                            quick_validated: None,
                            send_back_tasks: None,
                        },
                    )?;
                    let human = format!("Recorded a run of {}", check.id);
                    RenderedOutput::from_data(check, human)
                }
                CheckAction::Import => {
                    let imported = engine.import_testing_md(&project)?;
                    let human = format!(
                        "Imported {} checks ({} skipped).",
                        imported.created.len(),
                        imported.skipped.len()
                    );
                    RenderedOutput::from_data(imported, human)
                }
            }
        }
        Command::Duplicates { limit } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let found = engine.find_duplicates(&project.uid)?;
            let shown = McpDuplicatePairs::new(found.clone(), limit.unwrap_or(0));
            let mut human = if found.is_empty() {
                "No suspected duplicates.".to_string()
            } else {
                shown
                    .pairs
                    .iter()
                    .map(|p| {
                        format!(
                            "{:.0}%  {} {}  <->  {} {}",
                            p.score * 100.0,
                            p.first.id,
                            p.first.title,
                            p.second.id,
                            p.second.title
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            if shown.pairs.len() < shown.total {
                human.push_str(&format!(
                    "\nShowing {} of {} pairs.",
                    shown.pairs.len(),
                    shown.total
                ));
            }
            RenderedOutput::from_data(
                McpDuplicatePairs::new(found, limit.unwrap_or(DEFAULT_DUPLICATE_LIMIT)),
                human,
            )
        }
        Command::File { action } => {
            let (engine, cwd) = open_engine()?;
            let record = match action {
                FileAction::Add {
                    id,
                    path,
                    title,
                    comment,
                } => {
                    let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
                    engine.add_task_file(
                        &existing.task.id,
                        Some(&existing.project_uid),
                        AddTaskFileInput {
                            path: Some(path),
                            title,
                            comment_id: comment,
                            ..Default::default()
                        },
                    )?
                }
                FileAction::New {
                    id,
                    name,
                    title,
                    comment,
                } => {
                    let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
                    engine.add_task_file(
                        &existing.task.id,
                        Some(&existing.project_uid),
                        AddTaskFileInput {
                            new_file: Some(name),
                            content_base64: None,
                            title,
                            comment_id: comment,
                            ..Default::default()
                        },
                    )?
                }
                FileAction::Remove { id, path, comment } => {
                    let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
                    engine.remove_task_file(
                        &existing.task.id,
                        Some(&existing.project_uid),
                        &path,
                        comment.as_deref(),
                    )?
                }
                FileAction::List { id } => resolve_task_record(&engine, &cwd, project_flag, &id)?,
            };
            let files = engine.resolve_task_files(&record)?;
            let human = if files.is_empty() {
                format!("{} has no linked files.", record.task.id)
            } else {
                files
                    .iter()
                    .map(|f| {
                        let missing = if f.exists { "" } else { " (missing)" };
                        let comment_note = f
                            .comment_id
                            .as_deref()
                            .map(|cid| format!(" (comment {cid})"))
                            .unwrap_or_default();
                        match &f.title {
                            Some(title) => {
                                format!("{title}: {}{comment_note}{missing}", f.absolute_path)
                            }
                            None => format!("{}{comment_note}{missing}", f.absolute_path),
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            RenderedOutput::from_data(files, human)
        }
        Command::Delete { id, delete_files } => {
            let (engine, cwd) = open_engine()?;
            let existing = resolve_task_record(&engine, &cwd, project_flag, &id)?;
            engine.delete_task_with_files(
                &existing.task.id,
                Some(&existing.project_uid),
                delete_files,
            )?;
            let human = format!("Deleted {}", existing.task.id);
            RenderedOutput::from_data(
                DeleteTaskResult {
                    deleted: true,
                    id: existing.task.id,
                },
                human,
            )
        }
        Command::SyncStatus { all } => {
            let (engine, cwd) = open_engine()?;
            if all {
                let statuses = engine.sync_status_all()?;
                let human = format_sync_status_human(&statuses);
                RenderedOutput::from_data(statuses, human)
            } else {
                let proj = engine.resolve_project_for_cwd(&cwd, project_flag)?;
                let status = engine.scan_project_sync(&proj.uid)?;
                let human = format_sync_status_human(std::slice::from_ref(&status));
                RenderedOutput::from_data(status, human)
            }
        }
        Command::Sync {
            direction,
            task,
            keep,
        } => {
            let (engine, cwd) = open_engine()?;
            let proj = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            if let Some(task_id) = task {
                let resolution = keep.ok_or_else(|| {
                    KomaError::Validation(
                        "--keep <app|repo> is required when resolving a single --task".to_string(),
                    )
                })?;
                let status = engine.resolve_task_sync(&proj.uid, &task_id, resolution.into())?;
                let human = format_sync_status_human(std::slice::from_ref(&status));
                RenderedOutput::from_data(status, human)
            } else {
                let dir = direction.ok_or_else(|| {
                    KomaError::Validation(
                        "Specify --direction <push|pull|latest> or --task <ID> --keep <app|repo>"
                            .to_string(),
                    )
                })?;
                let summary = engine.resolve_project_sync(&proj.uid, dir.into())?;
                let human = format_sync_resolution_human(&summary);
                RenderedOutput::from_data(summary, human)
            }
        }
        Command::Templates { action } => {
            let (engine, cwd) = open_engine()?;
            let active = resolve_optional_project(&engine, &cwd, project_flag)?;
            let templates = engine.list_templates(active.as_ref().map(|p| p.uid.as_str()))?;
            match action.unwrap_or(TemplatesAction::List) {
                TemplatesAction::List => {
                    let human = format_templates_human(&templates);
                    RenderedOutput::from_data(templates, human)
                }
                TemplatesAction::Show { id } => {
                    let found = templates
                        .into_iter()
                        .find(|t| t.id.eq_ignore_ascii_case(id.trim()))
                        .ok_or_else(|| KomaError::NotFound(format!("Template '{id}' not found")))?;
                    let human = format!(
                        "{} — {}\nType: {:?} | Status: {:?} | Priority: {:?}\nLabels: {}\n\n{}",
                        found.id,
                        found.name,
                        found.default_type,
                        found.default_status,
                        found.default_priority,
                        found.default_labels.join(", "),
                        found.body
                    );
                    RenderedOutput::from_data(found, human)
                }
            }
        }
        Command::AgentsMd { write } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let preview = if write {
                engine.refresh_agents_md(&project.uid)?
            } else {
                engine.preview_agents_md(&project.uid)?
            };
            let human = format!(
                "{}: {}",
                preview.path,
                agents_md_action_label(preview.action, write)
            );
            RenderedOutput::from_data(preview, human)
        }
        Command::Prime { include_projects } => {
            let (engine, cwd) = open_engine()?;
            let (payload, human) =
                koma_core::prime::build_prime(&engine, &cwd, project_flag, include_projects)?;
            RenderedOutput::from_data(payload, human)
        }
        Command::Skill { action } => {
            let (engine, _cwd) = open_engine()?;
            let state_label = |state: SkillInstallState| match state {
                SkillInstallState::NotInstalled => "not installed",
                SkillInstallState::UpToDate => "up to date",
                SkillInstallState::Outdated => "outdated",
            };
            let format_target = |t: &koma_core::skills::SkillTargetStatus| {
                let detected = if t.detected { " [detected]" } else { "" };
                let header = format!(
                    "{}{}: {}/{} up to date ({} installed, {} outdated) — {}",
                    t.label,
                    detected,
                    t.up_to_date_count,
                    t.total_count,
                    t.installed_count,
                    t.outdated_count,
                    t.skills_dir
                );
                let lines = t.skills.iter().map(|entry| {
                    format!(
                        "  - {}: {} ({})",
                        entry.skill_id.id(),
                        state_label(entry.state),
                        entry.path
                    )
                });
                std::iter::once(header)
                    .chain(lines)
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            match action {
                SkillAction::Status { skill } => {
                    let skill_filter = skill.map(Into::into);
                    let overview = engine.bundled_skill_status(skill_filter)?;
                    let human = overview
                        .targets
                        .iter()
                        .map(format_target)
                        .collect::<Vec<_>>()
                        .join("\n");
                    RenderedOutput::from_data(overview, human)
                }
                SkillAction::Install {
                    skill,
                    target,
                    update_only,
                    all_detected,
                } => {
                    let skill_filter = skill.map(Into::into);
                    if update_only {
                        let overview = engine.update_outdated_skills(skill_filter)?;
                        let human = overview
                            .targets
                            .iter()
                            .map(format_target)
                            .collect::<Vec<_>>()
                            .join("\n");
                        RenderedOutput::from_data(overview, human)
                    } else if all_detected {
                        let initial = engine.bundled_skill_status(skill_filter)?;
                        let mut results = Vec::new();
                        for entry in initial.targets {
                            if entry.target == SkillTargetId::Agents || entry.detected {
                                results.push(
                                    engine.install_bundled_skill(entry.target, skill_filter)?,
                                );
                            }
                        }
                        let human = results
                            .iter()
                            .map(format_target)
                            .collect::<Vec<_>>()
                            .join("\n");
                        RenderedOutput::from_data(results, human)
                    } else {
                        let selected = target.map(Into::into).unwrap_or(SkillTargetId::Agents);
                        let status = engine.install_bundled_skill(selected, skill_filter)?;
                        let human = format_target(&status);
                        RenderedOutput::from_data(status, human)
                    }
                }
            }
        }
        Command::Subproject { action } => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            match action {
                SubprojectAction::List { include_archived } => {
                    let all_subs = project.config.subprojects;
                    let has_archived = all_subs.iter().any(|sub| sub.archived);
                    let subs: Vec<_> = if include_archived {
                        all_subs
                    } else {
                        all_subs.into_iter().filter(|sub| !sub.archived).collect()
                    };
                    let human = if subs.is_empty() {
                        if has_archived {
                            "No active subprojects configured.".to_string()
                        } else {
                            "No subprojects configured.".to_string()
                        }
                    } else {
                        subs.iter()
                            .map(|sub| {
                                let folder = sub
                                    .folder
                                    .as_deref()
                                    .map(|f| format!(" ({f})"))
                                    .unwrap_or_default();
                                let archived_tag = if sub.archived { " [archived]" } else { "" };
                                format!("{} — {}{}{}", sub.id, sub.name, folder, archived_tag)
                            })
                            .collect::<Vec<_>>()
                            .join("\n")
                    };
                    RenderedOutput::from_data(subs, human)
                }
                SubprojectAction::Add {
                    name,
                    id,
                    folder,
                    description,
                    icon,
                } => {
                    let result = engine.update_project(
                        &project.uid,
                        UpdateProjectInput {
                            subprojects: Some(SubprojectsPatch {
                                add: vec![AddSubprojectInput {
                                    id,
                                    name,
                                    folder,
                                    description,
                                    icon,
                                }],
                                ..Default::default()
                            }),
                        },
                    )?;
                    let human = format!(
                        "Added subproject {} ({})",
                        result.added.join(", "),
                        result.project_prefix
                    );
                    RenderedOutput::from_data(result, human)
                }
                SubprojectAction::Update {
                    target,
                    name,
                    folder,
                    clear_folder,
                    description,
                    clear_description,
                    icon,
                    clear_icon,
                    archived,
                } => {
                    let folder_patch = if clear_folder {
                        Some(None)
                    } else {
                        folder.map(Some)
                    };
                    let description_patch = if clear_description {
                        Some(None)
                    } else {
                        description.map(Some)
                    };
                    let icon_patch = if clear_icon {
                        Some(None)
                    } else {
                        icon.map(Some)
                    };
                    let result = engine.update_project(
                        &project.uid,
                        UpdateProjectInput {
                            subprojects: Some(SubprojectsPatch {
                                update: vec![UpdateSubprojectInput {
                                    id: target,
                                    name,
                                    folder: folder_patch,
                                    description: description_patch,
                                    icon: icon_patch,
                                    archived,
                                }],
                                ..Default::default()
                            }),
                        },
                    )?;
                    let human = format!(
                        "Updated subproject {} ({})",
                        result.updated.join(", "),
                        result.project_prefix
                    );
                    RenderedOutput::from_data(result, human)
                }
                SubprojectAction::Archive { target } => {
                    let result = engine.update_project(
                        &project.uid,
                        UpdateProjectInput {
                            subprojects: Some(SubprojectsPatch {
                                update: vec![UpdateSubprojectInput {
                                    id: target,
                                    archived: Some(true),
                                    ..Default::default()
                                }],
                                ..Default::default()
                            }),
                        },
                    )?;
                    let human = format!(
                        "Archived subproject {} ({})",
                        result.updated.join(", "),
                        result.project_prefix
                    );
                    RenderedOutput::from_data(result, human)
                }
                SubprojectAction::Unarchive { target } => {
                    let result = engine.update_project(
                        &project.uid,
                        UpdateProjectInput {
                            subprojects: Some(SubprojectsPatch {
                                update: vec![UpdateSubprojectInput {
                                    id: target,
                                    archived: Some(false),
                                    ..Default::default()
                                }],
                                ..Default::default()
                            }),
                        },
                    )?;
                    let human = format!(
                        "Unarchived subproject {} ({})",
                        result.updated.join(", "),
                        result.project_prefix
                    );
                    RenderedOutput::from_data(result, human)
                }
                SubprojectAction::Remove {
                    target,
                    clear_tasks,
                    move_to,
                    delete_tasks,
                    include_done,
                    delete_files,
                } => {
                    if delete_tasks {
                        let result = engine.delete_subproject(
                            &project.uid,
                            DeleteSubprojectInput {
                                subproject_id: target,
                                tasks: DeleteSubprojectTasks::Delete {
                                    include_done,
                                    delete_files,
                                },
                            },
                        )?;
                        let human = format!(
                            "Removed subproject {} ({} deleted, {} reassigned, {} files folder(s) deleted, {} template(s) updated)",
                            result.removed_subproject_id,
                            result.tasks_deleted,
                            result.tasks_reassigned,
                            result.task_files_deleted,
                            result.templates_updated
                        );
                        RenderedOutput::from_data(result, human)
                    } else {
                        let result = engine.update_project(
                            &project.uid,
                            UpdateProjectInput {
                                subprojects: Some(SubprojectsPatch {
                                    remove: vec![RemoveSubprojectInput {
                                        id: target,
                                        on_tasks: clear_tasks
                                            .then_some(SubprojectTaskHandling::Clear),
                                        move_to,
                                    }],
                                    ..Default::default()
                                }),
                            },
                        )?;
                        let human = format!(
                            "Removed subproject {} ({} task(s) updated, {} template(s) updated)",
                            result.removed.join(", "),
                            result.tasks_updated,
                            result.templates_updated
                        );
                        RenderedOutput::from_data(result, human)
                    }
                }
                SubprojectAction::Apply { file, stdin } => {
                    let raw = if stdin {
                        use std::io::Read;
                        let mut buf = String::new();
                        std::io::stdin().read_to_string(&mut buf)?;
                        buf
                    } else if let Some(path) = file {
                        std::fs::read_to_string(&path)?
                    } else {
                        return Err(KomaError::Validation(
                            "Pass either --file <path> or --stdin".to_string(),
                        ));
                    };
                    let patch: SubprojectsPatch = serde_json::from_str(&raw)?;
                    let result = engine.update_project(
                        &project.uid,
                        UpdateProjectInput {
                            subprojects: Some(patch),
                        },
                    )?;
                    let human = format!(
                        "Applied subproject batch (+{} / ~{} / -{}; {} task(s), {} template(s) updated)",
                        result.added.len(),
                        result.updated.len(),
                        result.removed.len(),
                        result.tasks_updated,
                        result.templates_updated
                    );
                    RenderedOutput::from_data(result, human)
                }
            }
        }
        Command::Mcp { no_destructive } => {
            let (engine, cwd) = open_engine()?;
            mcp_stdio::run_with_options(
                &engine,
                &cwd,
                koma_core::mcp_core::McpOptions { no_destructive },
            )?;
            Ok(RenderedOutput::Nothing)
        }
        Command::Notify(args) => {
            let (engine, cwd) = open_engine()?;
            let project = engine.resolve_project_for_cwd(&cwd, project_flag)?;
            let signal = engine.emit_notify_signal(
                &project.uid,
                NotifyInput {
                    kind: args.kind.into(),
                    subproject: args.subproject,
                    done_count: args.done,
                    review_count: args.review,
                    deferred_count: args.deferred,
                    remaining_count: args.remaining,
                    stop_reason: args.stop_reason.map(Into::into),
                    summary: args.summary,
                },
            )?;
            let human = format!(
                "Queued {} signal for {} (done: {}, review: {}, deferred: {}, left: {})",
                koma_core::signals::signal_status_badge(&signal),
                koma_core::signals::signal_title(&signal),
                signal.done_count,
                signal.review_count,
                signal.deferred_count,
                signal.remaining_count
            );
            engine.maybe_run_headless_backup(true);
            RenderedOutput::from_data(signal, human)
        }
        Command::Backup { action } => {
            let (engine, _cwd) = open_engine()?;
            match action.unwrap_or(BackupAction::Status) {
                BackupAction::Status => {
                    let status = engine.backup_status()?;
                    let human = format_backup_status_human(&status);
                    RenderedOutput::from_data(status, human)
                }
                BackupAction::Run => {
                    let report = engine.run_backup(BackupTrigger::Manual)?;
                    let human = format!(
                        "Backup completed at {} ({} copied, {} unchanged, {} rolling snapshot(s)) -> {}",
                        report.created_at,
                        report.copied.len(),
                        report.skipped.len(),
                        report.status.snapshot_count,
                        report.status.backup_dir
                    );
                    RenderedOutput::from_data(report, human)
                }
            }
        }
    }
}

fn format_backup_status_human(status: &BackupStatus) -> String {
    if status.backup_dir.is_empty() {
        return "Backup: disabled (no backup folder configured in Settings -> About).".to_string();
    }
    let mut lines = vec![format!("Backup Folder: {}", status.backup_dir)];
    if let Some(provider) = &status.cloud_sync_provider {
        lines.push(format!("Cloud Sync: detected ({provider})"));
    } else if status.cloud_sync_warning {
        lines.push("Cloud Sync: not detected (local folder only)".to_string());
    }
    lines.push(format!(
        "Schedule: every {} min | on close: {} | load on open: {} | pending changes: {} | snapshots: {}",
        status.interval_minutes,
        if status.backup_on_close { "on" } else { "off" },
        if status.load_backup_on_open { "on" } else { "off" },
        if status.is_dirty { "yes" } else { "no" },
        status.snapshot_count
    ));
    match (&status.last_at, status.last_result) {
        (Some(at), Some(BackupResultKind::Success)) => {
            lines.push(format!("Last Backup: {at} (success)"));
        }
        (Some(at), Some(BackupResultKind::Failed)) => {
            let err = status.last_error.as_deref().unwrap_or("unknown error");
            lines.push(format!("Last Backup: {at} (failed — {err})"));
        }
        _ => lines.push("Last Backup: none recorded yet".to_string()),
    }
    if let Some(conflict) = &status.pending_conflict {
        lines.push(format!(
            "Conflict: backup folder has unmerged changes from {} ({}) while this PC also has unsynced edits.",
            conflict.backup_source_machine, conflict.backup_created_at
        ));
    }
    lines.join("\n")
}

/// What `koma agents-md` reports for a section's state.
fn agents_md_action_label(action: AgentsMdAction, written: bool) -> &'static str {
    match (action, written) {
        (AgentsMdAction::Unchanged, true) => "written, up to date",
        (AgentsMdAction::Unchanged, false) => "up to date",
        (AgentsMdAction::Create, _) => "no AGENTS.md yet (`koma agents-md --write` creates it)",
        (AgentsMdAction::Append, _) => "no Koma section yet (`koma agents-md --write` adds it)",
        (AgentsMdAction::Update | AgentsMdAction::Replace, _) => {
            "out of date (`koma agents-md --write` refreshes it)"
        }
    }
}

/// Warns on stderr when a description strays from its structured template; the task is saved either way.
fn print_structure_warnings(engine: &Engine, record: &TaskRecord) -> KomaResult<()> {
    for warning in engine.structure_warnings(record)? {
        eprintln!("warning: {warning}");
    }
    Ok(())
}

fn is_mutating_cli_command(cmd: &Command) -> bool {
    matches!(
        cmd,
        Command::Init { .. }
            | Command::Projects {
                action: Some(
                    ProjectsAction::Archive { .. }
                        | ProjectsAction::Restore { .. }
                        | ProjectsAction::Add { .. }
                        | ProjectsAction::Watch { .. }
                        | ProjectsAction::Remove { .. }
                )
            }
            | Command::Create(_)
            | Command::Update(_)
            | Command::Comment { .. }
            | Command::Move { .. }
            | Command::Delete { .. }
            | Command::Check { .. }
            | Command::Changelog { write: true, .. }
            | Command::Release { .. }
            | Command::File { .. }
            | Command::Sync { .. }
            | Command::Templates { action: Some(_) }
            | Command::Subproject { .. }
    )
}

fn maybe_run_cli_post_write_backup() {
    let Ok(data_dir) = resolve_data_dir(BuildKind::current()) else {
        return;
    };
    let machine = koma_core::backup::load_machine_config(&data_dir);
    if machine
        .backup_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none()
    {
        return;
    }
    if let Ok((engine, _)) = open_engine() {
        engine.maybe_run_headless_backup(false);
    }
}

fn main() {
    let cli = Cli::parse();
    let json_mode = cli.json;
    let should_check_backup = is_mutating_cli_command(&cli.command);

    match execute_command(cli) {
        Ok(RenderedOutput::Nothing) => {}
        Ok(RenderedOutput::Output { json, human }) => {
            if should_check_backup {
                maybe_run_cli_post_write_backup();
            }
            if json_mode {
                match format_json_success(&json) {
                    Ok(line) => println!("{line}"),
                    Err(err) => {
                        println!("{}", format_json_error(err.code(), &err.to_string()));
                        process::exit(1);
                    }
                }
            } else {
                println!("{human}");
            }
        }
        Err(error) => {
            if json_mode {
                println!("{}", format_json_error(error.code(), &error.to_string()));
            } else {
                eprintln!("Error [{}]: {error}", error.code());
            }
            process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_success_envelope_serializes_cleanly() {
        let meta = koma_core::app_meta();
        let val = serde_json::to_value(meta).expect("serialize meta");
        let line = format_json_success(&val).expect("envelope serializes");
        let parsed: serde_json::Value = serde_json::from_str(&line).expect("valid json");
        assert_eq!(parsed["ok"], true);
        assert_eq!(parsed["data"]["name"], "Koma");
    }

    #[test]
    fn derives_clean_default_prefixes() {
        assert_eq!(derive_default_prefix("Enshrouded Mods"), "EM");
        assert_eq!(derive_default_prefix("Kotodama"), "KOTO");
        assert_eq!(derive_default_prefix("---"), "TASK");
    }

    #[test]
    fn notify_command_parses_aliases_and_queues_signal() {
        let dir = tempfile::TempDir::new().expect("tempdir");
        let data_dir = dir.path().join("data");
        let proj = dir.path().join("KomaTest");
        let engine = Engine::open(&data_dir.join(DB_FILE_NAME)).expect("open engine");
        let project = engine.init_project(&proj, "KomaTest", "KT").expect("init");

        let cli = Cli::try_parse_from([
            "koma",
            "notify",
            "--done-count",
            "3",
            "--review-count",
            "1",
            "--deferred",
            "2",
            "--remaining",
            "4",
            "--stop-reason",
            "limit_reached",
            "--summary",
            "Paused at limit.",
        ])
        .expect("parse notify cli");
        let Command::Notify(args) = cli.command else {
            panic!("expected Notify command");
        };
        let signal = engine
            .emit_notify_signal(
                &project.uid,
                NotifyInput {
                    kind: args.kind.into(),
                    subproject: args.subproject,
                    done_count: args.done,
                    review_count: args.review,
                    deferred_count: args.deferred,
                    remaining_count: args.remaining,
                    stop_reason: args.stop_reason.map(Into::into),
                    summary: args.summary,
                },
            )
            .expect("emit signal");
        assert_eq!(signal.done_count, 3);
        assert_eq!(signal.review_count, 1);
        assert_eq!(signal.deferred_count, 2);
        assert_eq!(signal.remaining_count, 4);
        assert_eq!(signal.stop_reason, Some(WorkStopReason::LimitReached));

        let drained = engine.drain_notify_signals().expect("drain");
        assert_eq!(drained.len(), 1);
        assert_eq!(drained[0].id, signal.id);
    }

    #[test]
    fn backup_cli_commands_parse_cleanly() {
        let status_default = Cli::try_parse_from(["koma", "backup"]).expect("parse default backup");
        assert!(matches!(
            status_default.command,
            Command::Backup { action: None }
        ));
        let run_cmd =
            Cli::try_parse_from(["koma", "--json", "backup", "run"]).expect("parse backup run");
        assert!(run_cmd.json);
        assert!(matches!(
            run_cmd.command,
            Command::Backup {
                action: Some(BackupAction::Run)
            }
        ));
    }
}

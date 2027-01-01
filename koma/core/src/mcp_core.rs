//! Framework-agnostic MCP (Model Context Protocol) JSON-RPC 2.0 handler backed by `Engine`.

use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::changelog::{ChangelogRange, ChangelogViewKind};
use crate::checks::{
    CheckFilter, CheckResult, CheckSections, CreateCheckInput, RecordRunInput, RecordRunItemInput,
    UpdateCheckInput,
};
use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::mcp_replies::{
    DEFAULT_DUPLICATE_LIMIT, McpCheckConfirmation, McpCheckSummary, McpDuplicatePairs,
    McpSimilarTask, McpTaskConfirmation, changed_task_fields, created_task_fields, passed_fields,
    release_workspace_reply, task_detail_reply,
};
use crate::model::{
    AddCommentInput, AddTaskFileInput, AuthorType, CreateTaskInput, DeferralNoteInput, Effort,
    MoveTaskInput, StatusGroup, TaskFilter, TaskRecord, UpdateProjectInput, UpdateTaskInput,
    normalize_reasoning_effort,
};
use crate::prime::CompactProjectEntry;
use crate::releases::{PublishReleaseInput, ReleaseKind, SaveReleaseDraftInput};
use crate::signals::{NotifyInput, NotifyKind, WorkStopReason};
use crate::similar::SimilarTasksQuery;
use crate::template_structure;

const DEFAULT_PROTOCOL_VERSION: &str = "2024-11-05";
const PARSE_ERROR_CODE: i64 = -32700;
const INVALID_PARAMS_CODE: i64 = -32602;
const METHOD_NOT_FOUND_CODE: i64 = -32601;

/// Canonical ordered list of every MCP tool advertised by `koma mcp`.
pub const MCP_TOOL_NAMES: &[&str] = &[
    "koma_prime",
    "koma_list_projects",
    "koma_update_project",
    "koma_list_tasks",
    "koma_ready_tasks",
    "koma_get_task",
    "koma_create_task",
    "koma_update_task",
    "koma_add_comment",
    "koma_move_task",
    "koma_delete_task",
    "koma_list_checks",
    "koma_create_check",
    "koma_update_check",
    "koma_link_check",
    "koma_record_check_run",
    "koma_changelog",
    "koma_release_workspace",
    "koma_save_release_draft",
    "koma_publish_release",
    "koma_find_duplicates",
    "koma_attach_file",
    "koma_detach_file",
    "koma_list_templates",
    "koma_notify",
];

/// Destructive MCP tools disabled when running `koma mcp --no-destructive`.
pub const MCP_DESTRUCTIVE_TOOL_NAMES: &[&str] = &["koma_move_task", "koma_delete_task"];

/// Runtime options controlling `koma mcp` tool exposure and dispatch.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct McpOptions {
    /// When true, omits destructive tools from discovery and rejects calls to them.
    pub no_destructive: bool,
}

/// Returns true when an MCP tool performs destructive deletions or cross-project moves.
pub fn is_destructive_tool(name: &str) -> bool {
    MCP_DESTRUCTIVE_TOOL_NAMES.contains(&name)
}

/// Incoming JSON-RPC 2.0 request or notification.
#[derive(Debug, Clone, Deserialize)]
pub struct JsonRpcRequest {
    #[serde(default)]
    pub jsonrpc: String,
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

/// Outgoing JSON-RPC 2.0 error body.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct JsonRpcError {
    pub code: i64,
    pub message: String,
}

/// Outgoing JSON-RPC 2.0 response.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct JsonRpcResponse {
    pub jsonrpc: &'static str,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

impl JsonRpcResponse {
    fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: Some(result),
            error: None,
        }
    }

    fn err(id: Value, code: i64, message: impl Into<String>) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(JsonRpcError {
                code,
                message: message.into(),
            }),
        }
    }
}

/// Compact low-token task representation returned by `koma_list_tasks` and `koma_ready_tasks`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpTaskSummary {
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
    pub order: f64,
    pub parent: Option<String>,
    pub blocked_by: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub related: Vec<String>,
    pub comment_count: usize,
    /// Attached files; their paths need `koma_get_task`.
    pub file_count: usize,
    pub updated_at: String,
    /// Markdown description, present only when the caller asked for `include_descriptions`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<Effort>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subproject: Option<String>,
}

impl From<TaskRecord> for McpTaskSummary {
    fn from(record: TaskRecord) -> Self {
        Self {
            id: record.task.id,
            project_uid: record.project_uid,
            project_name: record.project_name,
            title: record.task.title,
            task_type: record.task.task_type,
            status: record.task.status,
            status_group: record.status_group,
            priority: record.task.priority,
            labels: record.task.labels,
            order: record.task.order,
            parent: record.task.parent,
            blocked_by: record.task.blocked_by,
            related: record.task.related,
            comment_count: record.task.comments.len(),
            file_count: record.task.files.len(),
            updated_at: record.task.updated_at,
            description: None,
            effort: record.task.effort,
            subproject: record.task.subproject,
        }
    }
}

/// Parses a single JSON-RPC line, dispatches against `Engine`, and serializes the response if expected.
pub fn handle_json_line(engine: &Engine, default_cwd: &Path, raw_line: &str) -> Option<String> {
    handle_json_line_with_options(engine, default_cwd, raw_line, McpOptions::default())
}

/// Parses a single JSON-RPC line with explicit [`McpOptions`] and serializes the response if expected.
pub fn handle_json_line_with_options(
    engine: &Engine,
    default_cwd: &Path,
    raw_line: &str,
    options: McpOptions,
) -> Option<String> {
    let parsed: Result<JsonRpcRequest, _> = serde_json::from_str(raw_line);
    let response = match parsed {
        Ok(request) => handle_request_with_options(engine, default_cwd, request, options)?,
        Err(error) => JsonRpcResponse::err(
            Value::Null,
            PARSE_ERROR_CODE,
            format!("Invalid JSON: {error}"),
        ),
    };
    serde_json::to_string(&response).ok()
}

/// Processes a parsed JSON-RPC 2.0 request. Returns `None` for notifications (requests without `id`).
pub fn handle_request(
    engine: &Engine,
    default_cwd: &Path,
    request: JsonRpcRequest,
) -> Option<JsonRpcResponse> {
    handle_request_with_options(engine, default_cwd, request, McpOptions::default())
}

/// Processes a parsed JSON-RPC 2.0 request with explicit [`McpOptions`]. Returns `None` for notifications.
pub fn handle_request_with_options(
    engine: &Engine,
    default_cwd: &Path,
    request: JsonRpcRequest,
    options: McpOptions,
) -> Option<JsonRpcResponse> {
    // JSON-RPC notifications omit `id` and must never produce a response line on stdout.
    let id = request.id?;

    let response = match request.method.as_str() {
        "initialize" => {
            let requested_version = request
                .params
                .as_ref()
                .and_then(|p| p.get("protocolVersion"))
                .and_then(Value::as_str)
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(DEFAULT_PROTOCOL_VERSION);

            JsonRpcResponse::ok(
                id,
                json!({
                    "protocolVersion": requested_version,
                    "capabilities": {
                        "tools": {
                            "listChanged": false
                        }
                    },
                    "serverInfo": {
                        "name": "koma",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            )
        }
        "ping" => JsonRpcResponse::ok(id, json!({})),
        "tools/list" => JsonRpcResponse::ok(id, json!({ "tools": tool_definitions_for(options) })),
        "tools/call" => handle_tools_call(engine, default_cwd, id, request.params, options),
        method => JsonRpcResponse::err(
            id,
            METHOD_NOT_FOUND_CODE,
            format!("Method not found: {method}"),
        ),
    };

    Some(response)
}

fn handle_tools_call(
    engine: &Engine,
    default_cwd: &Path,
    id: Value,
    params: Option<Value>,
    options: McpOptions,
) -> JsonRpcResponse {
    let Some(params_val) = params else {
        return JsonRpcResponse::err(id, INVALID_PARAMS_CODE, "Missing params for tools/call");
    };
    let Some(name) = params_val.get("name").and_then(Value::as_str) else {
        return JsonRpcResponse::err(
            id,
            INVALID_PARAMS_CODE,
            "Missing string tool name in params.name",
        );
    };
    let arguments = params_val
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    if !arguments.is_object() {
        return JsonRpcResponse::err(
            id,
            INVALID_PARAMS_CODE,
            "params.arguments must be a JSON object",
        );
    }

    if options.no_destructive && is_destructive_tool(name) {
        return tool_error_response(
            id,
            "TOOL_DISABLED",
            format!(
                "Tool '{name}' is disabled because the Koma MCP server is running with --no-destructive."
            ),
        );
    }

    if options.no_destructive
        && name == "koma_update_project"
        && arguments
            .get("subprojects")
            .and_then(|s| s.get("remove"))
            .and_then(Value::as_array)
            .is_some_and(|arr| !arr.is_empty())
    {
        return tool_error_response(
            id,
            "TOOL_DISABLED",
            "Removing subprojects via 'koma_update_project' is disabled because the Koma MCP server is running with --no-destructive."
                .to_string(),
        );
    }

    match dispatch_tool(engine, default_cwd, name, arguments, options) {
        Ok(payload) => {
            if is_mutating_or_notify_tool(name) {
                engine.maybe_run_headless_backup(name == "koma_notify");
            }
            match serde_json::to_string(&payload) {
                Ok(text) => JsonRpcResponse::ok(
                    id,
                    json!({
                        "content": [{ "type": "text", "text": text }],
                        "isError": false
                    }),
                ),
                Err(err) => tool_error_response(
                    id,
                    "JSON_ERROR",
                    format!("Failed to serialize tool output: {err}"),
                ),
            }
        }
        Err(error) => tool_error_response(id, error.code(), error.to_string()),
    }
}

fn is_mutating_or_notify_tool(name: &str) -> bool {
    matches!(
        name,
        "koma_update_project"
            | "koma_create_task"
            | "koma_update_task"
            | "koma_add_comment"
            | "koma_move_task"
            | "koma_delete_task"
            | "koma_create_check"
            | "koma_update_check"
            | "koma_link_check"
            | "koma_record_check_run"
            | "koma_changelog"
            | "koma_save_release_draft"
            | "koma_publish_release"
            | "koma_attach_file"
            | "koma_detach_file"
            | "koma_notify"
    )
}

fn tool_error_response(id: Value, code: &str, message: String) -> JsonRpcResponse {
    let body = json!({
        "code": code,
        "message": message,
    })
    .to_string();
    JsonRpcResponse::ok(
        id,
        json!({
            "content": [{ "type": "text", "text": body }],
            "isError": true
        }),
    )
}

#[derive(Debug, Default, Deserialize)]
struct ListProjectsArgs {
    #[serde(default)]
    include_archived: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct ListTasksArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    group: Option<StatusGroup>,
    #[serde(default, rename = "type")]
    task_type: Option<String>,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    quick_win: Option<bool>,
    #[serde(default)]
    search: Option<String>,
    #[serde(default)]
    limit: Option<u32>,
    #[serde(default)]
    include_descriptions: bool,
    #[serde(default)]
    effort: Option<Vec<String>>,
    #[serde(default)]
    subproject: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ReadyTasksArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    limit: Option<u32>,
    #[serde(default)]
    effort: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct GetTaskArgs {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    ids: Option<Vec<String>>,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    full: bool,
}

#[derive(Debug, Deserialize)]
struct CreateTaskArgs {
    title: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default, rename = "type")]
    task_type: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    priority: Option<u8>,
    #[serde(default)]
    labels: Option<Vec<String>>,
    #[serde(default)]
    template: Option<String>,
    #[serde(default)]
    parent: Option<String>,
    #[serde(default)]
    blocked_by: Option<Vec<String>>,
    #[serde(default)]
    related: Option<Vec<String>>,
    #[serde(default)]
    effort: Option<Effort>,
    #[serde(default)]
    subproject: Option<String>,
    #[serde(default)]
    changelog_entry: Option<String>,
    #[serde(default)]
    changelog_icon: Option<String>,
    #[serde(default)]
    include_in_changelog: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct UpdateTaskArgs {
    id: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default, rename = "type")]
    task_type: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    priority: Option<u8>,
    #[serde(default)]
    labels: Option<Vec<String>>,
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
    #[serde(default, deserialize_with = "deserialize_double_option")]
    parent: Option<Option<String>>,
    #[serde(default)]
    blocked_by: Option<Vec<String>>,
    #[serde(default)]
    related: Option<Vec<String>>,
    #[serde(default)]
    why_deferred: Option<String>,
    #[serde(default)]
    trigger: Option<String>,
    #[serde(default)]
    comment: Option<String>,
    #[serde(default)]
    comment_author: Option<String>,
    #[serde(default)]
    comment_author_type: Option<AuthorType>,
    #[serde(default)]
    comment_reasoning_effort: Option<String>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize)]
struct CommentFileArg {
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    new_file: Option<String>,
    #[serde(default)]
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AddCommentArgs {
    id: String,
    body: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    author_type: Option<AuthorType>,
    #[serde(default)]
    reasoning_effort: Option<String>,
    #[serde(default)]
    files: Vec<CommentFileArg>,
}

#[derive(Debug, Deserialize)]
struct MoveTaskArgs {
    id: String,
    target_project: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    rewrite_mentions: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct DeleteTaskArgs {
    id: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    delete_files: bool,
}

#[derive(Debug, Deserialize)]
struct InitialCheckRunArgs {
    result: CheckResult,
    #[serde(default)]
    evidence: String,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    item_results: Option<Vec<RecordRunItemInput>>,
}

#[derive(Debug, Deserialize)]
struct CreateCheckArgs {
    #[serde(default)]
    title: String,
    #[serde(default)]
    template: Option<String>,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    sections: Option<CheckSections>,
    #[serde(default)]
    steps: Option<String>,
    #[serde(default)]
    expected: Option<String>,
    #[serde(default)]
    tasks: Option<Vec<String>>,
    #[serde(default)]
    run: Option<InitialCheckRunArgs>,
}

#[derive(Debug, Deserialize)]
struct UpdateCheckArgs {
    check: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    sections: Option<CheckSections>,
    #[serde(default)]
    steps: Option<String>,
    #[serde(default)]
    expected: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LinkCheckArgs {
    check: String,
    task: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    unlink: bool,
}

#[derive(Debug, Deserialize)]
struct RecordRunArgs {
    check: String,
    result: CheckResult,
    #[serde(default)]
    evidence: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    item_results: Option<Vec<RecordRunItemInput>>,
}

/// Resolves a project for project-scoped tools: the named one, or the CWD project.
fn resolve_cwd_project(
    engine: &Engine,
    default_cwd: &Path,
    project_arg: Option<&str>,
) -> KomaResult<String> {
    Ok(engine
        .resolve_project_for_cwd(
            default_cwd,
            project_arg.map(str::trim).filter(|s| !s.is_empty()),
        )?
        .uid)
}

#[derive(Debug, Deserialize)]
struct ChangelogArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    since_version: Option<String>,
    #[serde(default)]
    since_date: Option<String>,
    #[serde(default)]
    view: Option<ChangelogViewKind>,
    #[serde(default)]
    all_history: Option<bool>,
    #[serde(default)]
    subproject: Option<String>,
    #[serde(default)]
    include_review: Option<bool>,
    #[serde(default)]
    write: bool,
}

#[derive(Debug, Deserialize)]
struct ReleaseWorkspaceArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    kind: Option<ReleaseKind>,
    #[serde(default)]
    include_published_markdown: bool,
}

#[derive(Debug, Deserialize)]
struct SaveReleaseDraftArgs {
    #[serde(default)]
    project: Option<String>,
    version: String,
    #[serde(default)]
    kind: Option<ReleaseKind>,
    markdown: String,
    #[serde(default)]
    source_task_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct PublishReleaseArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    kind: Option<ReleaseKind>,
    #[serde(default)]
    markdown: Option<String>,
    #[serde(default)]
    source_task_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct AttachFileArgs {
    id: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    new_file: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    comment_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DetachFileArgs {
    id: String,
    path: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    comment_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PrimeArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    include_projects: bool,
}

#[derive(Debug, Deserialize)]
struct ListChecksArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    task: Option<String>,
    #[serde(default)]
    check: Option<String>,
    #[serde(default)]
    outstanding_only: bool,
    #[serde(default)]
    include_details: bool,
}

#[derive(Debug, Deserialize)]
struct FindDuplicatesArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
enum TemplateKind {
    #[default]
    Task,
    Check,
}

#[derive(Debug, Deserialize)]
struct ListTemplatesArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    kind: TemplateKind,
}

#[derive(Debug, Deserialize)]
struct NotifyArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    subproject: Option<String>,
    #[serde(default)]
    kind: Option<NotifyKind>,
    #[serde(default)]
    done_count: Option<u32>,
    #[serde(default)]
    review_count: Option<u32>,
    #[serde(default)]
    deferred_count: Option<u32>,
    #[serde(default)]
    remaining_count: Option<u32>,
    #[serde(default)]
    stop_reason: Option<WorkStopReason>,
    #[serde(default)]
    summary: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UpdateProjectArgs {
    #[serde(default)]
    project: Option<String>,
    #[serde(flatten)]
    input: UpdateProjectInput,
}

fn parse_tool_args<T: for<'de> Deserialize<'de>>(arguments: Value) -> KomaResult<T> {
    serde_json::from_value(arguments)
        .map_err(|err| KomaError::Validation(format!("Invalid tool arguments: {err}")))
}

fn is_all_selector(selector: &str) -> bool {
    let trimmed = selector.trim();
    trimmed.eq_ignore_ascii_case("all") || trimmed == "*"
}

/// Resolves project scope for read/query tools (`"all"`/`"*"` -> `None`, explicit -> required, omitted -> CWD best-effort).
fn resolve_query_project_uid(
    engine: &Engine,
    default_cwd: &Path,
    project_arg: Option<&str>,
) -> KomaResult<Option<String>> {
    match project_arg.map(str::trim).filter(|s| !s.is_empty()) {
        Some(sel) if is_all_selector(sel) => Ok(None),
        Some(sel) => engine
            .resolve_project_for_cwd(default_cwd, Some(sel))
            .map(|p| Some(p.uid)),
        None => Ok(engine
            .resolve_project_for_cwd(default_cwd, None)
            .ok()
            .map(|p| p.uid)),
    }
}

/// Resolves project scope for task lists. Outside a project, every project's tasks come back only
/// when asked for with `"all"`: they fill an agent's context without it noticing.
fn resolve_task_list_project_uid(
    engine: &Engine,
    default_cwd: &Path,
    project_arg: Option<&str>,
) -> KomaResult<Option<String>> {
    match project_arg.map(str::trim).filter(|s| !s.is_empty()) {
        Some(selector) => resolve_query_project_uid(engine, default_cwd, Some(selector)),
        None => match engine.resolve_project_for_cwd(default_cwd, None) {
            Ok(project) => Ok(Some(project.uid)),
            Err(KomaError::ProjectNotFound(message)) => Err(KomaError::ProjectNotFound(format!(
                "{message}. Pass project (UID, name, or prefix; see koma_list_projects), or project: \"all\" for every project's tasks"
            ))),
            Err(error) => Err(error),
        },
    }
}

/// Resolves explicit `project` selector for ID-based tools (`None` leaves lookup global across projects and aliases).
fn resolve_explicit_project_uid(
    engine: &Engine,
    default_cwd: &Path,
    project_arg: Option<&str>,
) -> KomaResult<Option<String>> {
    match project_arg.map(str::trim).filter(|s| !s.is_empty()) {
        Some(sel) if is_all_selector(sel) => Ok(None),
        Some(sel) => engine
            .resolve_project_for_cwd(default_cwd, Some(sel))
            .map(|p| Some(p.uid)),
        None => Ok(None),
    }
}

/// How agents should name themselves, shared by every tool that records an author.
const AGENT_AUTHOR_HINT: &str = "Your model name, not your harness's (Gemini, not Antigravity); version only if your environment states it.";

/// How agents should report their reasoning effort. The server can't read it for them: its own
/// environment is fixed when it starts, while the effort can change during a session.
const REASONING_EFFORT_HINT: &str = "The effort level you run at, only if your environment states it (Claude Code: `echo $CLAUDE_EFFORT` in Bash); never guess. Not the task's size.";

/// Shared guidance keeping agent-written comments easy to scan in Koma's Task Drawer.
const COMMENT_STRUCTURE_HINT: &str = "Agent comments: a plain-English `> [!abstract] TL;DR`, short bullets, a collapsed `> [!note]- Technical Details` for paths and symbols, then a `> [!tip] **Now:**` status line (`[!info]` in review, `[!warning]` if blocked).";

fn resolve_comment_author(author: Option<&str>, author_type: AuthorType) -> String {
    let default_author = match author_type {
        AuthorType::Human => "human",
        AuthorType::Agent => "agent",
    };
    author
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_author)
        .to_string()
}

fn dispatch_tool(
    engine: &Engine,
    default_cwd: &Path,
    name: &str,
    arguments: Value,
    options: McpOptions,
) -> KomaResult<Value> {
    match name {
        "koma_prime" => {
            let args: PrimeArgs = parse_tool_args(arguments)?;
            let project = args
                .project
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let (mut payload, _) =
                crate::prime::build_prime(engine, default_cwd, project, args.include_projects)?;
            if options.no_destructive {
                payload.mcp_tools.retain(|tool| !is_destructive_tool(tool));
            }
            Ok(serde_json::to_value(payload)?)
        }
        "koma_list_projects" => {
            let args: ListProjectsArgs = parse_tool_args(arguments)?;
            let include_archived = args.include_archived.unwrap_or(false);
            let projects: Vec<CompactProjectEntry> = engine
                .list_projects_summary()?
                .iter()
                .filter(|project| include_archived || !project.is_archived)
                .map(CompactProjectEntry::from)
                .collect();
            Ok(serde_json::to_value(projects)?)
        }
        "koma_update_project" => {
            let args: UpdateProjectArgs = parse_tool_args(arguments)?;
            let project_uid = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let result = engine.update_project(&project_uid, args.input)?;
            Ok(serde_json::to_value(result)?)
        }
        "koma_list_tasks" => {
            let args: ListTasksArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_task_list_project_uid(engine, default_cwd, args.project.as_deref())?;
            let filter = TaskFilter {
                project_uid,
                status: args.status,
                group: args.group,
                task_type: args.task_type,
                label: args.label,
                quick_win_only: args.quick_win,
                search: args.search,
                limit: args.limit,
                effort: args.effort,
                subproject: args.subproject,
                ..Default::default()
            };
            let tasks: Vec<McpTaskSummary> = engine
                .list_tasks(filter)?
                .into_iter()
                .map(|record| {
                    let description = args
                        .include_descriptions
                        .then(|| record.task.description.clone());
                    McpTaskSummary {
                        description,
                        ..McpTaskSummary::from(record)
                    }
                })
                .collect();
            Ok(serde_json::to_value(tasks)?)
        }
        "koma_ready_tasks" => {
            let args: ReadyTasksArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_task_list_project_uid(engine, default_cwd, args.project.as_deref())?;
            let tasks: Vec<McpTaskSummary> = engine
                .ready_tasks_with_effort(project_uid.as_deref(), args.effort, args.limit)?
                .into_iter()
                .map(McpTaskSummary::from)
                .collect();
            Ok(serde_json::to_value(tasks)?)
        }
        "koma_get_task" => {
            let args: GetTaskArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            match (args.id, args.ids) {
                (Some(id), None) => {
                    let detail = engine.get_task_detail(&id, project_uid.as_deref())?;
                    task_detail_reply(&detail, args.full)
                }
                (None, Some(ids)) => {
                    let details = ids
                        .iter()
                        .map(|id| {
                            let detail = engine.get_task_detail(id, project_uid.as_deref())?;
                            task_detail_reply(&detail, args.full)
                        })
                        .collect::<KomaResult<Vec<_>>>()?;
                    Ok(Value::Array(details))
                }
                _ => Err(KomaError::Validation(
                    "Pass exactly one of id or ids".to_string(),
                )),
            }
        }
        "koma_create_task" => {
            let args: CreateTaskArgs = parse_tool_args(arguments.clone())?;
            let project_selector = args
                .project
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let project = engine.resolve_project_for_cwd(default_cwd, project_selector)?;
            let created = engine.create_task(CreateTaskInput {
                project_uid: project.uid,
                title: args.title,
                description: args.description,
                task_type: args.task_type,
                status: args.status,
                priority: args.priority,
                labels: args.labels,
                template_id: args.template,
                parent: args.parent,
                blocked_by: args.blocked_by,
                related: args.related,
                effort: args.effort,
                subproject: args.subproject,
                changelog_entry: args.changelog_entry,
                changelog_icon: args.changelog_icon,
                include_in_changelog: args.include_in_changelog,
            })?;
            let similar_tasks: Vec<McpSimilarTask> = engine
                .similar_tasks(SimilarTasksQuery {
                    title: created.task.title.clone(),
                    project_uid: Some(created.project_uid.clone()),
                    exclude_id: Some(created.task.id.clone()),
                    ..Default::default()
                })?
                .into_iter()
                .map(McpSimilarTask::from)
                .collect();
            Ok(serde_json::to_value(McpTaskConfirmation {
                changed: created_task_fields(&arguments, &created.task),
                structure_warnings: engine.structure_warnings(&created)?,
                similar_tasks,
                ..McpTaskConfirmation::new(&created)
            })?)
        }
        "koma_update_task" => {
            let args: UpdateTaskArgs = parse_tool_args(arguments.clone())?;
            if let Some(ref body) = args.comment
                && body.trim().is_empty()
            {
                return Err(KomaError::Validation(
                    "Comment body cannot be empty".to_string(),
                ));
            }
            let reasoning_effort =
                normalize_reasoning_effort(args.comment_reasoning_effort.as_deref())?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let before = engine.get_task(&args.id, project_uid.as_deref())?;
            let pending_checks: Vec<String> = engine
                .task_checks(&before)?
                .into_iter()
                .filter(|c| c.outstanding)
                .map(|c| c.title)
                .collect();
            let updated = engine.update_task(
                &args.id,
                project_uid.as_deref(),
                UpdateTaskInput {
                    title: args.title,
                    description: args.description,
                    task_type: args.task_type,
                    status: args.status,
                    priority: args.priority,
                    labels: args.labels,
                    parent: args.parent,
                    blocked_by: args.blocked_by,
                    related: args.related,
                    add_labels: args.add_labels,
                    remove_labels: args.remove_labels,
                    effort: args.effort,
                    subproject: args.subproject,
                    changelog_entry: args.changelog_entry,
                    changelog_icon: args.changelog_icon,
                    include_in_changelog: args.include_in_changelog,
                    notes: args.notes,
                },
            )?;
            let has_deferral = [&args.why_deferred, &args.trigger]
                .iter()
                .any(|value| value.as_deref().is_some_and(|text| !text.trim().is_empty()));
            let adds_comment = has_deferral || args.comment.is_some();
            let updated = if has_deferral {
                engine.add_deferral_note(
                    &updated.task.id,
                    Some(&updated.project_uid),
                    DeferralNoteInput {
                        why_deferred: args.why_deferred,
                        trigger: args.trigger,
                        author: resolve_comment_author(
                            args.comment_author.as_deref(),
                            AuthorType::Agent,
                        ),
                        author_type: AuthorType::Agent,
                        reasoning_effort: reasoning_effort.clone(),
                    },
                )?
            } else {
                updated
            };
            let updated = if let Some(body) = args.comment {
                let author_type = args.comment_author_type.unwrap_or(AuthorType::Agent);
                let author = resolve_comment_author(args.comment_author.as_deref(), author_type);
                engine.add_comment(
                    &updated.task.id,
                    Some(&updated.project_uid),
                    AddCommentInput {
                        author,
                        author_type,
                        body,
                        files: Vec::new(),
                        reasoning_effort,
                    },
                )?
            } else {
                updated
            };
            let mut confirmation = McpTaskConfirmation {
                changed: changed_task_fields(&arguments, &updated.task),
                structure_warnings: engine.structure_warnings(&updated)?,
                ..McpTaskConfirmation::new(&updated)
            };
            if adds_comment {
                confirmation = confirmation.with_new_comment(&updated);
            }
            if updated.status_group == StatusGroup::Done && before.status_group != StatusGroup::Done
            {
                confirmation.outstanding_checks = pending_checks;
            }
            Ok(serde_json::to_value(confirmation)?)
        }
        "koma_add_comment" => {
            let args: AddCommentArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let author_type = args.author_type.unwrap_or(AuthorType::Agent);
            let author = resolve_comment_author(args.author.as_deref(), author_type);
            let links_files = !args.files.is_empty();
            let files = args
                .files
                .into_iter()
                .map(|file| AddTaskFileInput {
                    path: file.path,
                    new_file: file.new_file,
                    content_base64: None,
                    title: file.title,
                    comment_id: None,
                })
                .collect();
            let updated = engine.add_comment(
                &args.id,
                project_uid.as_deref(),
                AddCommentInput {
                    author,
                    author_type,
                    body: args.body,
                    files,
                    reasoning_effort: args.reasoning_effort,
                },
            )?;
            let mut confirmation = McpTaskConfirmation::new(&updated).with_new_comment(&updated);
            if links_files {
                confirmation.files = engine
                    .resolve_task_files(&updated)?
                    .into_iter()
                    .filter(|file| file.comment_id == confirmation.comment_id)
                    .collect();
            }
            Ok(serde_json::to_value(confirmation)?)
        }
        "koma_move_task" => {
            let args: MoveTaskArgs = parse_tool_args(arguments)?;
            let source_project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let existing = engine.get_task(&args.id, source_project_uid.as_deref())?;
            let target_project =
                engine.resolve_project_for_cwd(default_cwd, Some(args.target_project.trim()))?;
            let result = engine.move_task(MoveTaskInput {
                task_id: existing.task.id,
                target_project_uid: target_project.uid,
                rewrite_mentions: args.rewrite_mentions.unwrap_or(false),
            })?;
            Ok(serde_json::to_value(result)?)
        }
        "koma_delete_task" => {
            let args: DeleteTaskArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let record = engine.get_task(&args.id, project_uid.as_deref())?;
            engine.delete_task_with_files(
                &record.task.id,
                Some(&record.project_uid),
                args.delete_files,
            )?;
            Ok(json!({
                "deleted": true,
                "id": record.task.id
            }))
        }
        "koma_list_checks" => {
            let args: ListChecksArgs = parse_tool_args(arguments)?;
            let named_project =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            // A task names its own project, wherever the server was started.
            let project = match (&args.task, named_project) {
                (_, Some(project_uid)) => project_uid,
                (Some(task_id), None) => engine.get_task(task_id, None)?.project_uid,
                (None, None) => resolve_cwd_project(engine, default_cwd, args.project.as_deref())?,
            };
            let checks: Vec<McpCheckSummary> = engine
                .find_checks(
                    &project,
                    &CheckFilter {
                        task: args.task,
                        check: args.check,
                        outstanding_only: args.outstanding_only,
                    },
                )?
                .into_iter()
                .map(|summary| McpCheckSummary::new(summary, args.include_details))
                .collect();
            Ok(serde_json::to_value(checks)?)
        }
        "koma_create_check" => {
            let args: CreateCheckArgs = parse_tool_args(arguments.clone())?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let check = engine.create_check(
                &project,
                CreateCheckInput {
                    title: args.title,
                    template: args.template,
                    sections: args.sections,
                    steps: args.steps,
                    expected: args.expected,
                    tasks: args.tasks,
                },
            )?;
            let check = if let Some(run) = args.run {
                engine.record_check_run(
                    &project,
                    &check.id,
                    RecordRunInput {
                        result: run.result,
                        evidence: run.evidence,
                        author: run.author.unwrap_or_default(),
                        author_type: AuthorType::Agent,
                        item_results: run.item_results,
                        quick_validated: None,
                        send_back_tasks: None,
                    },
                )?
            } else {
                check
            };
            let changed = passed_fields(
                &arguments,
                &[
                    "title", "template", "sections", "steps", "expected", "tasks",
                ],
            );
            Ok(serde_json::to_value(
                McpCheckConfirmation::new(&check, &changed)
                    .with_item_ids(&check)
                    .with_recorded_run(&check),
            )?)
        }
        "koma_update_check" => {
            let args: UpdateCheckArgs = parse_tool_args(arguments.clone())?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let check = engine.update_check(
                &project,
                &args.check,
                UpdateCheckInput {
                    title: args.title,
                    sections: args.sections,
                    steps: args.steps,
                    expected: args.expected,
                    unlink_template: None,
                },
            )?;
            let changed = passed_fields(&arguments, &["title", "sections", "steps", "expected"]);
            Ok(serde_json::to_value(
                McpCheckConfirmation::new(&check, &changed).with_item_ids(&check),
            )?)
        }
        "koma_link_check" => {
            let args: LinkCheckArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let check = engine.link_check(&project, &args.check, &args.task, !args.unlink)?;
            Ok(serde_json::to_value(McpCheckConfirmation::new(
                &check,
                &["tasks"],
            ))?)
        }
        "koma_record_check_run" => {
            let args: RecordRunArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let check = engine.record_check_run(
                &project,
                &args.check,
                RecordRunInput {
                    result: args.result,
                    evidence: args.evidence,
                    author: args.author.unwrap_or_default(),
                    author_type: AuthorType::Agent,
                    item_results: args.item_results,
                    quick_validated: None,
                    send_back_tasks: None,
                },
            )?;
            Ok(serde_json::to_value(
                McpCheckConfirmation::new(&check, &[]).with_recorded_run(&check),
            )?)
        }
        "koma_changelog" => {
            let args: ChangelogArgs = parse_tool_args(arguments)?;
            let project = engine.resolve_project_for_cwd(
                default_cwd,
                args.project
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty()),
            )?;
            let range = ChangelogRange {
                since_version: args.since_version,
                since_date: args.since_date,
                view: args.view,
                all_history: args.all_history,
                subproject: args.subproject,
                include_review: args.include_review,
            };
            let preview = if args.write {
                engine.publish_changelog(&project.uid, range)?
            } else {
                engine.changelog_preview(&project.uid, range)?
            };
            Ok(serde_json::to_value(preview)?)
        }
        "koma_release_workspace" => {
            let args: ReleaseWorkspaceArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let workspace =
                engine.release_workspace(&project, args.version.as_deref(), args.kind)?;
            release_workspace_reply(&workspace, args.include_published_markdown)
        }
        "koma_save_release_draft" => {
            let args: SaveReleaseDraftArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            Ok(serde_json::to_value(engine.save_release_draft(
                &project,
                SaveReleaseDraftInput {
                    version: args.version,
                    kind: args.kind,
                    markdown: args.markdown,
                    source_task_ids: args.source_task_ids,
                },
            )?)?)
        }
        "koma_publish_release" => {
            let args: PublishReleaseArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            Ok(serde_json::to_value(engine.publish_release(
                &project,
                PublishReleaseInput {
                    version: args.version,
                    kind: args.kind,
                    markdown: args.markdown,
                    source_task_ids: args.source_task_ids,
                },
            )?)?)
        }
        "koma_find_duplicates" => {
            let args: FindDuplicatesArgs = parse_tool_args(arguments)?;
            let project = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            Ok(serde_json::to_value(McpDuplicatePairs::new(
                engine.find_duplicates(&project)?,
                args.limit.unwrap_or(DEFAULT_DUPLICATE_LIMIT),
            ))?)
        }
        "koma_attach_file" => {
            let args: AttachFileArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let record = engine.add_task_file(
                &args.id,
                project_uid.as_deref(),
                AddTaskFileInput {
                    path: args.path,
                    new_file: args.new_file,
                    content_base64: None,
                    title: args.title,
                    comment_id: args.comment_id,
                },
            )?;
            let files = engine.resolve_task_files(&record)?;
            Ok(json!({ "id": record.task.id, "files": files }))
        }
        "koma_detach_file" => {
            let args: DetachFileArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_explicit_project_uid(engine, default_cwd, args.project.as_deref())?;
            let record = engine.remove_task_file(
                &args.id,
                project_uid.as_deref(),
                &args.path,
                args.comment_id.as_deref(),
            )?;
            let files = engine.resolve_task_files(&record)?;
            Ok(json!({ "id": record.task.id, "files": files }))
        }
        "koma_list_templates" => {
            let args: ListTemplatesArgs = parse_tool_args(arguments)?;
            let project_uid =
                resolve_query_project_uid(engine, default_cwd, args.project.as_deref())?;
            if matches!(args.kind, TemplateKind::Check) {
                return Ok(serde_json::to_value(
                    engine.list_check_templates(project_uid.as_deref())?,
                )?);
            }
            let templates: Vec<Value> = engine
                .list_templates(project_uid.as_deref())?
                .into_iter()
                .map(|template| {
                    let sections = template_structure::is_structured(&template)
                        .then(|| template_structure::template_sections(&template));
                    let mut value = serde_json::to_value(&template)?;
                    if let Some(sections) = sections {
                        value["sections"] = serde_json::to_value(sections)?;
                    }
                    Ok(value)
                })
                .collect::<KomaResult<_>>()?;
            Ok(Value::Array(templates))
        }
        "koma_notify" => {
            let args: NotifyArgs = parse_tool_args(arguments)?;
            let project_uid = resolve_cwd_project(engine, default_cwd, args.project.as_deref())?;
            let signal = engine.emit_notify_signal(
                &project_uid,
                NotifyInput {
                    kind: args.kind.unwrap_or_default(),
                    subproject: args.subproject,
                    done_count: args.done_count.unwrap_or(0),
                    review_count: args.review_count.unwrap_or(0),
                    deferred_count: args.deferred_count.unwrap_or(0),
                    remaining_count: args.remaining_count.unwrap_or(0),
                    stop_reason: args.stop_reason,
                    summary: args.summary,
                },
            )?;
            Ok(serde_json::to_value(signal)?)
        }
        other => Err(KomaError::Validation(format!("Unknown MCP tool '{other}'"))),
    }
}

fn read_only_annotations() -> Value {
    json!({
        "readOnlyHint": true,
        "destructiveHint": false,
        "idempotentHint": true,
        "openWorldHint": false
    })
}

fn local_write_annotations(idempotent: bool) -> Value {
    json!({
        "readOnlyHint": false,
        "destructiveHint": false,
        "idempotentHint": idempotent,
        "openWorldHint": false
    })
}

fn destructive_annotations(idempotent: bool) -> Value {
    json!({
        "readOnlyHint": false,
        "destructiveHint": true,
        "idempotentHint": idempotent,
        "openWorldHint": false
    })
}

/// Field descriptions shared by several tools.
const CWD_PROJECT_HINT: &str = "UID, name, or prefix (default: CWD project).";
const TASK_LIST_PROJECT_HINT: &str =
    "UID, name, or prefix, or 'all' (default: CWD project; required outside one).";
const TASK_ID_HINT: &str = "Task ID or alias.";
const TASK_DESCRIPTION_HINT: &str = "Markdown. Types with a structured template use its headings (template_headings in koma_prime) plus an optional ## Notes; other headings return structure_warnings.";
const INCLUDE_IN_CHANGELOG_HINT: &str =
    "false keeps the entry in the dev ledger only, out of CHANGELOG.md.";
const EXISTING_FILE_HINT: &str = "Existing project file, relative or absolute.";

/// Returns JSON Schema tool definitions advertised by `tools/list` for the given [`McpOptions`].
pub fn tool_definitions_for(options: McpOptions) -> Vec<Value> {
    let mut defs = tool_definitions();
    if options.no_destructive {
        defs.retain(|tool| {
            tool.get("name")
                .and_then(Value::as_str)
                .is_none_or(|name| !is_destructive_tool(name))
        });
    }
    defs
}

/// Returns JSON Schema tool definitions advertised by `tools/list`.
pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "koma_prime",
            "description": "Get project context for agents: folder path, statuses, task types, labels, template headings, subprojects, version_source, agent_notes, task counts, whether AGENTS.md is outdated, and workflow rules. For the CWD or named project; when none is active, active_project is null and projects lists the tracked ones.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "include_projects": { "type": "boolean", "description": "Also list the other tracked projects." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_list_projects",
            "description": "List tracked projects: uid, name, prefix, folder path, path_exists, task counts, pinned/archived flags, subprojects {id, name}. For one project's statuses, types, labels and notes, use koma_prime with project. Archived projects need include_archived, but still work when named.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "include_archived": { "type": "boolean", "description": "Also list archived projects." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_update_project",
            "description": "Update a project's settings in one atomic patch: add, update, archive or remove subprojects. IDs never change once created (omit id on add to derive it from name). archived: true/false archives or restores one, keeping its task tags. Removing one that has tasks needs on_tasks: 'clear' or move_to, and is rejected under --no-destructive (TOOL_DISABLED).",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "subprojects": {
                        "type": "object",
                        "properties": {
                            "add": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "id": { "type": "string", "description": "Unique ID ('none' is reserved)." },
                                        "name": { "type": "string" },
                                        "folder": { "type": "string" },
                                        "description": { "type": "string" },
                                        "icon": { "type": "string", "description": "PascalCase Lucide icon name or project file ('file:<path>')." }
                                    },
                                    "required": ["name"],
                                    "additionalProperties": false
                                }
                            },
                            "update": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "id": { "type": "string", "description": "Subproject ID or name." },
                                        "name": { "type": "string" },
                                        "folder": { "type": ["string", "null"], "description": "Pass null to clear." },
                                        "description": { "type": ["string", "null"], "description": "Pass null to clear." },
                                        "icon": { "type": ["string", "null"], "description": "PascalCase Lucide icon name or 'file:<path>'; null clears." },
                                        "archived": { "type": "boolean", "description": "true archives, false restores." }
                                    },
                                    "required": ["id"],
                                    "additionalProperties": false
                                }
                            },
                            "remove": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "id": { "type": "string", "description": "Subproject ID or name." },
                                        "on_tasks": { "type": "string", "enum": ["clear"], "description": "Clear the subproject on its tasks." },
                                        "move_to": { "type": "string", "description": "Reassign its tasks to this subproject (ID or name)." }
                                    },
                                    "required": ["id"],
                                    "additionalProperties": false
                                }
                            }
                        },
                        "additionalProperties": false
                    }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_list_tasks",
            "description": "List or search tasks as short summaries, filtered by project, status, group, type, label, effort, subproject or full text. Returns an array of {id, project_name, title, type, status, status_group, priority, labels, parent, blocked_by, comment_count, file_count, updated_at, effort?, subproject?, ...}. include_descriptions saves one koma_get_task per task; comments and attached files (comment_count, file_count above 0) still need it.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": TASK_LIST_PROJECT_HINT },
                    "status": { "type": "string", "description": "Status ID or label (e.g. current or In Progress)." },
                    "group": { "type": "string", "enum": ["triage", "pending", "active", "review", "done", "parked"] },
                    "type": { "type": "string", "description": "Type ID or label." },
                    "label": { "type": "string", "description": "Label ID." },
                    "quick_win": { "type": "boolean", "description": "Only tasks labeled quick-win." },
                    "search": { "type": "string", "description": "FTS5 query over ID, title, description, labels and comments." },
                    "limit": { "type": "integer", "minimum": 1 },
                    "include_descriptions": { "type": "boolean", "description": "Add each task's Markdown description." },
                    "effort": { "type": "array", "items": { "type": "string", "enum": ["xs", "s", "m", "l", "xl", "none"] }, "description": "Only these sizes; none matches tasks without an estimate." },
                    "subproject": { "type": "string", "description": "Subproject ID, or none for tasks without one." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_ready_tasks",
            "description": "List tasks ready to work on (unblocked, triage or pending), highest priority first, as koma_list_tasks summaries. Leaves out concerns (observations, not work; see koma_list_tasks type=concern) and tasks labeled 'ongoing' (never finished; work on one only when it is named).",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": TASK_LIST_PROJECT_HINT },
                    "limit": { "type": "integer", "minimum": 1 },
                    "effort": { "type": "array", "items": { "type": "string", "enum": ["xs", "s", "m", "l", "xl", "none"] }, "description": "Only these sizes; none matches tasks without an estimate." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_get_task",
            "description": "Get one task (id) or several (ids): description, comments, blockers, linked checks, files and @ID-### previews. Returns {record: {project_uid, project_name, status_group, task: {id, title, description, type, status, priority, labels, comments, github?, github_comments?, ...}}, mentions, blockers, subproject?: {id, name, folder?, description?}, checks?: [{check_id, title, last_run, outstanding}], files?: [{path, title, comment_id?, absolute_path, exists}]}, or an array of them for ids. The task fields are under record.task; empty fields are left out. In Review and Done, agent comments but the newest are cut to a summary (shortened: true). checks are the manual checks linked to the task, outstanding while the task isn't Done and no person has passed the check since it entered Review.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Task ID or alias (an old ID), in any case." },
                    "ids": { "type": "array", "items": { "type": "string" }, "description": "Several task IDs or aliases, instead of id. Fails if any is not found." },
                    "full": { "type": "boolean", "description": "Return every comment whole, and check evidence." },
                    "project": { "type": "string" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_create_task",
            "description": "Create a task; omitted fields take the template's defaults. Returns a confirmation, not the task: {id, status, labels, comment_count, changed, structure_warnings?, similar_tasks?, ...}. changed holds the fields set, defaults included. similar_tasks are look-alikes: check them, then delete or link the new task instead of keeping a duplicate.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "title": { "type": "string", "description": "Concise task title." },
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "description": { "type": "string", "description": TASK_DESCRIPTION_HINT },
                    "type": { "type": "string", "description": "Type ID or label (e.g. feature, bug)." },
                    "status": { "type": "string", "description": "Initial status ID or label." },
                    "priority": { "type": "integer", "minimum": 1, "maximum": 10, "description": "1 to 10 (10 = highest)." },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "template": { "type": "string", "description": "Template ID override." },
                    "parent": { "type": "string", "description": "Parent epic/task ID." },
                    "blocked_by": { "type": "array", "items": { "type": "string" } },
                    "related": { "type": "array", "items": { "type": "string" }, "description": "Task IDs to handle together with this one." },
                    "effort": { "type": "string", "enum": ["xs", "s", "m", "l", "xl"], "description": "Your size estimate after analysing the task; explain it in a comment." },
                    "subproject": { "type": "string", "description": "Subproject ID or name (default: the template's)." },
                    "changelog_entry": { "type": "string", "description": "One user-facing changelog line, usually written when moving to Review." },
                    "changelog_icon": { "type": "string", "description": "kebab-case Lucide icon (e.g. app-window)." },
                    "include_in_changelog": { "type": "boolean", "description": INCLUDE_IN_CHANGELOG_HINT }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_update_task",
            "description": "Update a task's fields (status, labels, priority, description, changelog entry...) and optionally append a comment, in one atomic call; omitted fields stay unchanged. Returns a confirmation, not the task: {id, status, labels, comment_count, comment_id?, changed, structure_warnings?, outstanding_checks?, ...}. changed holds the new value of each field passed (a description only as true). A comment_count higher than you expect means someone else commented: read it with koma_get_task. outstanding_checks lists linked manual checks without a human Passed run when a task moves to Done (it is not blocked).",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "project": { "type": "string" },
                    "title": { "type": "string" },
                    "description": { "type": "string", "description": TASK_DESCRIPTION_HINT },
                    "type": { "type": "string", "description": "Type ID or label." },
                    "status": { "type": "string", "description": "Status ID or label (e.g. current or In Progress)." },
                    "priority": { "type": "integer", "minimum": 1, "maximum": 10 },
                    "labels": { "type": "array", "items": { "type": "string" }, "description": "Replaces the whole list; not with add_labels/remove_labels." },
                    "add_labels": { "type": "array", "items": { "type": "string" }, "description": "Labels to add to the others." },
                    "remove_labels": { "type": "array", "items": { "type": "string" }, "description": "Labels to remove from the others." },
                    "parent": { "type": ["string", "null"], "description": "Parent ID; null clears it." },
                    "blocked_by": { "type": "array", "items": { "type": "string" } },
                    "related": { "type": "array", "items": { "type": "string" }, "description": "Replaces the related task IDs; [] clears them." },
                    "effort": { "type": ["string", "null"], "enum": ["xs", "s", "m", "l", "xl", null], "description": "Your size estimate (explain it in a comment); null clears it." },
                    "subproject": { "type": ["string", "null"], "description": "Subproject ID or name; null clears it." },
                    "changelog_entry": { "type": ["string", "null"], "description": "One user-facing changelog line, written when moving to Review; leave it empty for chores and internal work. null clears it." },
                    "changelog_icon": { "type": ["string", "null"], "description": "kebab-case Lucide icon (e.g. app-window); null clears it." },
                    "include_in_changelog": { "type": "boolean", "description": INCLUDE_IN_CHANGELOG_HINT },
                    "notes": { "type": ["string", "null"], "description": "Synced tasks only: what concerns this one." },
                    "why_deferred": { "type": "string", "description": "When parking a task (Parked status, with a Later, Maybe or Conditional label): why. Saved as a Deferred comment." },
                    "trigger": { "type": "string", "description": "When parking a task: what would justify picking it back up. Saved with why_deferred." },
                    "comment": { "type": "string", "description": format!("Markdown comment to append. {COMMENT_STRUCTURE_HINT}") },
                    "comment_author": { "type": "string", "description": AGENT_AUTHOR_HINT },
                    "comment_author_type": { "type": "string", "enum": ["human", "agent"], "description": "Defaults to agent." },
                    "comment_reasoning_effort": { "type": "string", "description": REASONING_EFFORT_HINT }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_add_comment",
            "description": "Append a Markdown comment to a task, optionally with files linked to it. To log a pass on a task labeled 'ongoing', start the body with a line holding only **Pass**, then a blank line and what was done; leave the task open. Returns {id, status, comment_count, comment_id, files?, ...}; files gives the absolute_path of each file linked to the comment.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id", "body"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "body": { "type": "string", "description": format!("Markdown. {COMMENT_STRUCTURE_HINT}") },
                    "project": { "type": "string" },
                    "author": { "type": "string", "description": AGENT_AUTHOR_HINT },
                    "author_type": { "type": "string", "enum": ["human", "agent"], "description": "Defaults to agent." },
                    "reasoning_effort": { "type": "string", "description": REASONING_EFFORT_HINT },
                    "files": {
                        "type": "array",
                        "description": "Files to link or create with this comment.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "path": { "type": "string", "description": EXISTING_FILE_HINT },
                                "new_file": { "type": "string", "description": "Name of a file to create in the task's managed files folder." },
                                "title": { "type": "string" }
                            },
                            "additionalProperties": false
                        }
                    }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_move_task",
            "description": "Move a task to another project: it gets a new ID there, keeps its old ID as an alias, and its status is matched by meaning.",
            "annotations": destructive_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id", "target_project"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "target_project": { "type": "string", "description": "Destination project UID, name, or prefix." },
                    "project": { "type": "string", "description": "Optional source project scope." },
                    "rewrite_mentions": { "type": "boolean", "description": "Also rewrite @OLD-ID mentions in other tasks." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_delete_task",
            "description": "Delete a task from Koma's database.",
            "annotations": destructive_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "project": { "type": "string" },
                    "delete_files": { "type": "boolean", "description": "Also delete its managed task files folder (files created from the task). Ask the user first." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_list_checks",
            "description": "List the project's manual checks (things a person verifies in the real app) as {id, title, tasks, outstanding_for, last_run: {result, author_type, ran_at} or null, run_count}. Prefer filtering by task or check: a mature project has hundreds. outstanding_for without task lists the linked tasks in Review still waiting for a human Passed run, and ongoing ones without any since their last pass; with task it holds that task whenever it isn't Done and no person has passed the check since it entered Review (as outstanding in koma_get_task). include_details adds sections, steps, expected and every run with its evidence and item_results: fetch one check that way before changing its sections.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Project UID, name, or prefix (default: the task's project, else the CWD project)." },
                    "task": { "type": "string", "description": "Only checks linked to this task (ID or historical alias)." },
                    "check": { "type": "string", "description": "Only this check ID." },
                    "outstanding_only": { "type": "boolean", "description": "Only checks with something in outstanding_for." },
                    "include_details": { "type": "boolean", "description": "Add sections, steps, expected and full run history." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_create_check",
            "description": "Add a repeatable manual check (something a person verifies in the real app) to the project's library, optionally linked to the tasks that need it before Done and with a first agent run. Prefer sections (main: core flow, sub: optional edge cases), checked off item by item, over legacy steps/expected. Or pass template instead of both. Returns {id, updated_at, run_count, changed, item_ids?: {main, sub}, recorded_run?, item_results?}; item_ids keep the order given and are what item_results refer to.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Short Title Case name, e.g. Browser Drop From Firefox." },
                    "template": { "type": "string", "description": "Check template ID (koma_list_templates, kind: check); the check then follows it." },
                    "sections": {
                        "type": "object",
                        "properties": {
                            "main": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["items"],
                                    "properties": {
                                        "header": { "type": "string" },
                                        "items": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "required": ["text"],
                                                "properties": {
                                                    "id": { "type": "string" },
                                                    "text": { "type": "string" },
                                                    "expected": { "type": "string" }
                                                },
                                                "additionalProperties": false
                                            }
                                        }
                                    },
                                    "additionalProperties": false
                                }
                            },
                            "sub": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["items"],
                                    "properties": {
                                        "header": { "type": "string" },
                                        "items": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "required": ["text"],
                                                "properties": {
                                                    "id": { "type": "string" },
                                                    "text": { "type": "string" },
                                                    "expected": { "type": "string" }
                                                },
                                                "additionalProperties": false
                                            }
                                        }
                                    },
                                    "additionalProperties": false
                                }
                            }
                        },
                        "additionalProperties": false,
                        "description": "Main and Sub groups, with optional headers and per-item expected text."
                    },
                    "steps": { "type": "string", "description": "Legacy Markdown steps; not needed with sections." },
                    "expected": { "type": "string", "description": "Legacy or shared expected outcome." },
                    "tasks": { "type": "array", "items": { "type": "string" }, "description": "Task IDs that need this check." },
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "run": {
                        "type": "object",
                        "required": ["result"],
                        "properties": {
                            "result": { "type": "string", "enum": ["passed", "failed", "partial"] },
                            "evidence": { "type": "string", "description": "What was run and what it showed." },
                            "author": { "type": "string", "description": AGENT_AUTHOR_HINT },
                            "item_results": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["item_id", "status"],
                                    "properties": {
                                        "item_id": { "type": "string" },
                                        "status": { "type": "string", "enum": ["untested", "passed", "failed"] },
                                        "note": { "type": "string" }
                                    },
                                    "additionalProperties": false
                                }
                            }
                        },
                        "additionalProperties": false,
                        "description": "First agent run to record."
                    }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_update_check",
            "description": "Update a manual check's title, sections or legacy steps/expected; past runs keep their own snapshots. A check with a template follows it and can't be changed here. Omitted fields stay unchanged, but sections replaces all of them: first read the check with koma_list_checks (check, include_details: true) and send back every item you keep. Returns {id, updated_at, run_count, changed, item_ids?: {main, sub}}.",
            "annotations": local_write_annotations(true),
            "inputSchema": {
                "type": "object",
                "required": ["check"],
                "properties": {
                    "check": { "type": "string", "description": "Check ID." },
                    "title": { "type": "string" },
                    "sections": {
                        "type": "object",
                        "properties": {
                            "main": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["items"],
                                    "properties": {
                                        "header": { "type": "string" },
                                        "items": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "required": ["text"],
                                                "properties": {
                                                    "id": { "type": "string" },
                                                    "text": { "type": "string" },
                                                    "expected": { "type": "string" }
                                                },
                                                "additionalProperties": false
                                            }
                                        }
                                    },
                                    "additionalProperties": false
                                }
                            },
                            "sub": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["items"],
                                    "properties": {
                                        "header": { "type": "string" },
                                        "items": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "required": ["text"],
                                                "properties": {
                                                    "id": { "type": "string" },
                                                    "text": { "type": "string" },
                                                    "expected": { "type": "string" }
                                                },
                                                "additionalProperties": false
                                            }
                                        }
                                    },
                                    "additionalProperties": false
                                }
                            }
                        },
                        "additionalProperties": false
                    },
                    "steps": { "type": "string" },
                    "expected": { "type": "string" },
                    "project": { "type": "string" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_link_check",
            "description": "Link a task to a check (or unlink with unlink: true). Returns {id, updated_at, run_count, changed: {tasks}}.",
            "annotations": local_write_annotations(true),
            "inputSchema": {
                "type": "object",
                "required": ["check", "task"],
                "properties": {
                    "check": { "type": "string", "description": "Check ID." },
                    "task": { "type": "string", "description": "Task ID in the same project." },
                    "unlink": { "type": "boolean" },
                    "project": { "type": "string" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_record_check_run",
            "description": "Record automated evidence for a manual check (e.g. a synthetic test passed), optionally per item. These are agent runs: kept as evidence, never counted as verified; only a human Passed run in the app clears the check. Returns {id, updated_at, run_count, recorded_run, item_results?: {passed, failed, untested}}; an item_id that matches no item counts as untested.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["check", "result"],
                "properties": {
                    "check": { "type": "string", "description": "Check ID." },
                    "result": { "type": "string", "enum": ["passed", "failed", "partial"] },
                    "evidence": { "type": "string", "description": "What was run and what it showed." },
                    "author": { "type": "string", "description": AGENT_AUTHOR_HINT },
                    "item_results": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["item_id", "status"],
                            "properties": {
                                "item_id": { "type": "string" },
                                "status": { "type": "string", "enum": ["untested", "passed", "failed"] },
                                "note": { "type": "string" }
                            },
                            "additionalProperties": false
                        },
                        "description": "Status per item, with an optional note on a failure."
                    },
                    "project": { "type": "string" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_changelog",
            "description": "Build the user-facing changelog of Done tasks since the last publish (default), or the full dev ledger with task IDs (view: 'ledger'). write: true writes the section into the project's changelog file (CHANGELOG.md by default) and records the publish; ask the user first.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "since_version": { "type": "string", "description": "Only tasks done in a later version." },
                    "since_date": { "type": "string", "description": "Only tasks done on or after this date (YYYY-MM-DD)." },
                    "view": { "type": "string", "enum": ["changelog", "ledger"], "description": "changelog (default) or ledger." },
                    "all_history": { "type": "boolean", "description": "Ignore the last publish and include all history." },
                    "subproject": { "type": "string", "description": "Subproject ID, or none." },
                    "include_review": { "type": "boolean", "description": "In a preview, also include tasks in Review." },
                    "write": { "type": "boolean", "description": "Write the section and record the publish." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_release_workspace",
            "description": "Inspect the project's release preparation: current/target version, draft, seeded user-facing Markdown, unreleased tasks, probable merge clusters, patch sections a Minor/Major release would collapse, and published releases as {version, kind, status, published_at?, superseded_by?, source_task_count}.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "version": { "type": "string", "description": "Target version (e.g. 0.2.0)." },
                    "kind": { "type": "string", "enum": ["patch", "minor", "major"], "description": "Release kind (default: inferred from version)." },
                    "include_published_markdown": { "type": "boolean", "description": "Return published releases in full, with their Markdown." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_save_release_draft",
            "description": "Save a release draft for the user to review in Koma's Changelog tab. markdown is the section body only (no '## X.Y.Z' heading), in plain English per /user-docs: '**Label** - Definition' bullets under ### headings (Features, Improved, Fixed, Breaking, Upgrading, Known), keeping any trailing <!-- icon: <name> --> comments. Leave out internal work, code symbols, file paths and task IDs unless a user must act on them; leave it empty for internal patches.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["version", "markdown"],
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "version": { "type": "string", "description": "Target version (e.g. 0.2.0)." },
                    "kind": { "type": "string", "enum": ["patch", "minor", "major"] },
                    "markdown": { "type": "string", "description": "Section body only." },
                    "source_task_ids": { "type": "array", "items": { "type": "string" }, "description": "Contributing task IDs." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_publish_release",
            "description": "Publish a release: records it in Koma and updates the project's changelog file (CHANGELOG.md by default). Ask the user before calling. Empty markdown on a Patch leaves the changelog file alone; Minor/Major collapses the patch sections in between and marks them superseded.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "version": { "type": "string" },
                    "kind": { "type": "string", "enum": ["patch", "minor", "major"] },
                    "markdown": { "type": "string", "description": "Section body override (default: the draft, then the seeded body)." },
                    "source_task_ids": { "type": "array", "items": { "type": "string" } }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_find_duplicates",
            "description": "Find suspected duplicate tasks: pairs of a project's open tasks with similar titles, most alike first. Returns {total, pairs: [{first, second, score}]} with task previews; total also counts the pairs over limit. Pairs linked as Related or marked Not a Duplicate are left out.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "limit": { "type": "integer", "minimum": 0, "description": "Maximum pairs to return (default 20; 0 for all)." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_attach_file",
            "description": "Attach a file to a task, or to one comment with comment_id, so later sessions find it: path links an existing project file; new_file creates one in the task's managed files folder (.md is added without an extension), then you write into the returned absolute_path. Returns {id, files: [{path, title, comment_id?, absolute_path, exists}]}.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "project": { "type": "string" },
                    "path": { "type": "string", "description": EXISTING_FILE_HINT },
                    "new_file": { "type": "string", "description": "Name of the file to create, e.g. analysis.md." },
                    "title": { "type": "string" },
                    "comment_id": { "type": "string", "description": "Comment to link the file to." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_detach_file",
            "description": "Unlink a file from a task, or from one comment with comment_id. The file stays on disk. Returns {id, files}.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "required": ["id", "path"],
                "properties": {
                    "id": { "type": "string", "description": TASK_ID_HINT },
                    "path": { "type": "string", "description": "The linked path as koma_get_task lists it." },
                    "project": { "type": "string" },
                    "comment_id": { "type": "string", "description": "Comment whose link to remove." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_list_templates",
            "description": "List global and project task templates. One with enforce_structure lists its sections: write the description under those Markdown headings, plus an optional Notes heading; with allow_empty_headers, empty sections are dropped. kind: check lists check templates instead, {id, name, sections}; a task template's checks names those its tasks start with.",
            "annotations": read_only_annotations(),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string" },
                    "kind": { "type": "string", "enum": ["task", "check"] }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "koma_notify",
            "description": "Signal that a work cycle is complete, so Koma can notify the user as its settings allow. Returns the queued signal.",
            "annotations": local_write_annotations(false),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": CWD_PROJECT_HINT },
                    "subproject": { "type": "string", "description": "Subproject ID or name." },
                    "kind": { "type": "string", "enum": ["work_complete"] },
                    "done_count": { "type": "integer", "minimum": 0 },
                    "review_count": { "type": "integer", "minimum": 0 },
                    "deferred_count": { "type": "integer", "minimum": 0 },
                    "remaining_count": { "type": "integer", "minimum": 0, "description": "agent-ready tasks still left." },
                    "stop_reason": { "type": "string", "enum": ["queue_empty", "limit_reached", "stopped", "blocked"] },
                    "summary": { "type": "string" }
                },
                "additionalProperties": false
            }
        }),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn call_line(engine: &Engine, cwd: &Path, req: Value) -> Option<Value> {
        let line = serde_json::to_string(&req).expect("serialize request");
        handle_json_line(engine, cwd, &line)
            .map(|raw| serde_json::from_str(&raw).expect("valid json response"))
    }

    #[test]
    fn initialize_notifications_and_tools_list_follow_mcp_jsonrpc() {
        let dir = TempDir::new().expect("tempdir");
        let engine = Engine::open_in_memory().expect("in-memory engine");

        let init = call_line(
            &engine,
            dir.path(),
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-03-26" }
            }),
        )
        .expect("initialize returns response");
        assert_eq!(init["id"], 1);
        assert_eq!(init["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(init["result"]["serverInfo"]["name"], "koma");

        // Notifications omit `id` and produce zero output lines.
        assert!(
            call_line(
                &engine,
                dir.path(),
                json!({
                    "jsonrpc": "2.0",
                    "method": "notifications/initialized"
                })
            )
            .is_none()
        );

        let list = call_line(
            &engine,
            dir.path(),
            json!({
                "jsonrpc": "2.0",
                "id": "list-1",
                "method": "tools/list"
            }),
        )
        .expect("tools/list returns response");
        let tools = list["result"]["tools"].as_array().expect("tools array");
        let names: Vec<&str> = tools
            .iter()
            .filter_map(|t| t.get("name").and_then(Value::as_str))
            .collect();
        assert_eq!(names, MCP_TOOL_NAMES);

        let read_only = [
            "koma_prime",
            "koma_list_projects",
            "koma_list_tasks",
            "koma_ready_tasks",
            "koma_get_task",
            "koma_list_checks",
            "koma_release_workspace",
            "koma_find_duplicates",
            "koma_list_templates",
        ];
        for tool in tools {
            let name = tool["name"].as_str().expect("tool name");
            let annotations = tool["annotations"].as_object().expect("tool annotations");
            assert_eq!(annotations["openWorldHint"], json!(false), "{name}");
            if read_only.contains(&name) {
                assert_eq!(annotations["readOnlyHint"], json!(true), "{name}");
                assert_eq!(annotations["destructiveHint"], json!(false), "{name}");
            } else if matches!(name, "koma_delete_task" | "koma_move_task") {
                assert_eq!(annotations["readOnlyHint"], json!(false), "{name}");
                assert_eq!(annotations["destructiveHint"], json!(true), "{name}");
                assert!(
                    is_destructive_tool(name),
                    "{name} must be in MCP_DESTRUCTIVE_TOOL_NAMES"
                );
            } else {
                assert_eq!(annotations["readOnlyHint"], json!(false), "{name}");
                assert_eq!(annotations["destructiveHint"], json!(false), "{name}");
                assert!(
                    !is_destructive_tool(name),
                    "{name} must not be in MCP_DESTRUCTIVE_TOOL_NAMES"
                );
            }
        }
        let changelog = tools
            .iter()
            .find(|t| t["name"] == "koma_changelog")
            .expect("koma_changelog");
        assert_eq!(changelog["annotations"]["readOnlyHint"], json!(false));
        assert_eq!(changelog["annotations"]["destructiveHint"], json!(false));
    }

    #[test]
    fn mcp_tools_execute_full_task_workflow_and_handle_errors() {
        let dir = TempDir::new().expect("tempdir");
        let proj_a = dir.path().join("Kotodama");
        let proj_b = dir.path().join("Tsundoku");
        let engine = Engine::open_in_memory().expect("in-memory engine");
        engine
            .init_project(&proj_a, "Kotodama", "KOTO")
            .expect("init proj_a");
        engine
            .init_project(&proj_b, "Tsundoku", "TSUN")
            .expect("init proj_b");

        // Create parent epic and child task scoped automatically via CWD = proj_a.
        let epic = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": {
                    "name": "koma_create_task",
                    "arguments": {
                        "title": "Audio queue epic",
                        "priority": 9,
                        "labels": ["quick-win"]
                    }
                }
            }),
        )
        .expect("create epic");
        assert_eq!(epic["result"]["isError"], false);

        let blocked = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": {
                    "name": "koma_create_task",
                    "arguments": {
                        "title": "Implement fade out",
                        "parent": "KOTO-001",
                        "blocked_by": ["KOTO-001"],
                        "priority": 10
                    }
                }
            }),
        )
        .expect("create blocked");
        assert_eq!(blocked["result"]["isError"], false);

        // Ready queue excludes blocked task and sorts by priority descending.
        let ready = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 12,
                "method": "tools/call",
                "params": { "name": "koma_ready_tasks", "arguments": {} }
            }),
        )
        .expect("ready");
        let ready_text = ready["result"]["content"][0]["text"]
            .as_str()
            .expect("ready text");
        let ready_items: Vec<McpTaskSummary> =
            serde_json::from_str(ready_text).expect("parse ready list");
        assert_eq!(ready_items.len(), 1);
        assert_eq!(ready_items[0].id, "KOTO-001");

        // Explicit parent: null clears parent without failing.
        let cleared = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 13,
                "method": "tools/call",
                "params": {
                    "name": "koma_update_task",
                    "arguments": {
                        "id": "KOTO-002",
                        "parent": null,
                        "description": "Depends on @KOTO-001"
                    }
                }
            }),
        )
        .expect("clear parent");
        let cleared = tool_payload(&cleared["result"]);
        assert_eq!(
            cleared["changed"],
            json!({ "parent": null, "description": true })
        );
        let stored = engine.get_task("KOTO-002", None).unwrap().task;
        assert_eq!(stored.parent, None);
        assert_eq!(stored.description, "Depends on @KOTO-001");

        // Add agent comment (default author_type = agent) and fetch detail.
        let commented = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 14,
                "method": "tools/call",
                "params": {
                    "name": "koma_add_comment",
                    "arguments": {
                        "id": "KOTO-001",
                        "body": "Starting audio pipeline review."
                    }
                }
            }),
        )
        .expect("comment");
        let commented = tool_payload(&commented["result"]);
        let stored = engine.get_task("KOTO-001", None).unwrap().task;
        assert_eq!(stored.comments[0].author_type, AuthorType::Agent);
        assert_eq!(commented["comment_id"], json!(stored.comments[0].id));
        assert_eq!(commented["comment_count"], 1);

        // Move KOTO-001 to Tsundoku and look up via old alias.
        let moved = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 15,
                "method": "tools/call",
                "params": {
                    "name": "koma_move_task",
                    "arguments": {
                        "id": "KOTO-001",
                        "target_project": "TSUN",
                        "rewrite_mentions": true
                    }
                }
            }),
        )
        .expect("move");
        assert_eq!(moved["result"]["isError"], false);

        let detail = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 16,
                "method": "tools/call",
                "params": {
                    "name": "koma_get_task",
                    "arguments": { "id": "KOTO-001" }
                }
            }),
        )
        .expect("get moved via alias");
        assert!(
            detail["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains("TSUN-001")
        );

        // Invalid priority surfaces `isError: true` without crashing server.
        let invalid = call_line(
            &engine,
            &proj_a,
            json!({
                "jsonrpc": "2.0",
                "id": 17,
                "method": "tools/call",
                "params": {
                    "name": "koma_create_task",
                    "arguments": { "title": "Bad prio", "priority": 99 }
                }
            }),
        )
        .expect("invalid priority");
        assert_eq!(invalid["result"]["isError"], true);

        // Unknown JSON-RPC method returns -32601; parse error returns -32700.
        let unknown_method = call_line(
            &engine,
            &proj_a,
            json!({ "jsonrpc": "2.0", "id": 18, "method": "resources/list" }),
        )
        .expect("unknown method");
        assert_eq!(unknown_method["error"]["code"], METHOD_NOT_FOUND_CODE);

        let bad_json = handle_json_line(&engine, &proj_a, "{not valid json").expect("parse error");
        let parsed_err: Value = serde_json::from_str(&bad_json).unwrap();
        assert_eq!(parsed_err["error"]["code"], PARSE_ERROR_CODE);
    }

    fn tool_call(engine: &Engine, cwd: &Path, name: &str, arguments: Value) -> Value {
        call_line(
            engine,
            cwd,
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": { "name": name, "arguments": arguments }
            }),
        )
        .expect("tool response")["result"]
            .clone()
    }

    fn tool_payload(result: &Value) -> Value {
        assert_eq!(result["isError"], false, "tool failed: {result}");
        serde_json::from_str(result["content"][0]["text"].as_str().expect("text")).expect("json")
    }

    #[test]
    fn review_and_labeling_take_fewer_calls() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        for title in ["First", "Second"] {
            tool_call(
                &engine,
                &proj,
                "koma_create_task",
                json!({ "title": title, "description": format!("{title} body") }),
            );
        }

        // Descriptions only appear when asked for.
        let compact = tool_payload(&tool_call(&engine, &proj, "koma_list_tasks", json!({})));
        assert!(compact[0].get("description").is_none());
        let rich = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_list_tasks",
            json!({ "include_descriptions": true }),
        ));
        assert_eq!(rich.as_array().unwrap().len(), 2);
        assert!(rich[0]["description"].as_str().unwrap().ends_with("body"));

        // Several tasks in one get.
        let details = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_get_task",
            json!({ "ids": ["KOTO-001", "koto-2"] }),
        ));
        assert_eq!(details[1]["record"]["task"]["id"], "KOTO-002");
        assert_eq!(
            tool_call(&engine, &proj, "koma_get_task", json!({}))["isError"],
            true
        );

        // A label added elsewhere survives additive edits, and repeats are harmless.
        tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({ "id": "KOTO-001", "add_labels": ["concurrent"] }),
        );
        for _ in 0..2 {
            tool_call(
                &engine,
                &proj,
                "koma_update_task",
                json!({ "id": "KOTO-001", "add_labels": ["Quick-Win"] }),
            );
        }
        let updated = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({ "id": "KOTO-001", "remove_labels": ["missing"] }),
        ));
        assert_eq!(updated["labels"], json!(["concurrent", "quick-win"]));
        assert_eq!(updated["changed"]["labels"], updated["labels"]);
        let removed = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({ "id": "KOTO-001", "remove_labels": ["CONCURRENT"] }),
        ));
        assert_eq!(removed["labels"], json!(["quick-win"]));

        // Whole-array labels cannot be mixed with additive edits.
        assert_eq!(
            tool_call(
                &engine,
                &proj,
                "koma_update_task",
                json!({ "id": "KOTO-001", "labels": [], "add_labels": ["x"] }),
            )["isError"],
            true
        );
    }

    #[test]
    fn summaries_count_attached_files() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "With screenshot" }),
        );
        let before = tool_payload(&tool_call(&engine, &proj, "koma_list_tasks", json!({})));
        assert_eq!(before[0]["file_count"], 0);

        tool_call(
            &engine,
            &proj,
            "koma_attach_file",
            json!({ "id": "KOTO-001", "new_file": "notes.md" }),
        );
        let listed = tool_payload(&tool_call(&engine, &proj, "koma_list_tasks", json!({})));
        assert_eq!(listed[0]["file_count"], 1);
        let ready = tool_payload(&tool_call(&engine, &proj, "koma_ready_tasks", json!({})));
        assert_eq!(ready[0]["file_count"], 1);
    }

    #[test]
    fn effort_is_set_filtered_and_cleared_through_mcp() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Small", "effort": "xs" }),
        );
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Unsized" }),
        );
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Big", "effort": "xl" }),
        );

        let small = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_ready_tasks",
            json!({ "effort": ["xs", "s"] }),
        ));
        assert_eq!(small.as_array().unwrap().len(), 1);
        assert_eq!(small[0]["effort"], "xs");

        let unsized_tasks = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_list_tasks",
            json!({ "effort": ["none"] }),
        ));
        assert_eq!(unsized_tasks[0]["title"], "Unsized");
        assert!(unsized_tasks[0].get("effort").is_none());

        let cleared = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({ "id": "KOTO-003", "effort": null }),
        ));
        assert_eq!(cleared["changed"], json!({ "effort": null }));
        assert_eq!(engine.get_task("KOTO-003", None).unwrap().task.effort, None);
        assert_eq!(
            tool_call(
                &engine,
                &proj,
                "koma_list_tasks",
                json!({ "effort": ["huge"] })
            )["isError"],
            true
        );
    }

    #[test]
    fn prime_compound_mutations_and_forgiving_status_work_via_mcp() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");

        let prime = tool_payload(&tool_call(&engine, &proj, "koma_prime", json!({})));
        assert_eq!(prime["active_project"]["prefix"], "KOTO");
        assert!(prime["active_project"]["statuses"].is_array());
        assert!(prime["active_project"]["types"].is_array());
        let template_headings = prime["active_project"]["template_headings"]
            .as_array()
            .expect("template_headings on active_project");
        let improvement = template_headings
            .iter()
            .find(|entry| entry["template"] == "improvement")
            .expect("improvement template headings");
        assert_eq!(
            improvement["headings"],
            json!(["## Goal", "## Current", "## Proposed"])
        );
        for non_structured in ["task", "chore", "docs"] {
            assert!(
                template_headings
                    .iter()
                    .all(|entry| entry["template"] != non_structured),
                "non-structured template {non_structured} should be omitted"
            );
        }
        assert!(
            prime.get("projects").is_none(),
            "other projects are left out while one is active"
        );
        let (_, prime_text) =
            crate::prime::build_prime(&engine, &proj, None, false).expect("build_prime text");
        assert!(prime_text.contains("Structured Template Headings"));
        assert!(
            prime_text.contains(
                "- improvement: ## Goal, ## Current, ## Proposed (empty sections optional)"
            )
        );

        let defs = tool_definitions();
        for tool_name in ["koma_create_task", "koma_update_task"] {
            let def = defs
                .iter()
                .find(|d| d["name"] == tool_name)
                .expect("tool def");
            let desc_doc = def["inputSchema"]["properties"]["description"]["description"]
                .as_str()
                .expect("description schema doc");
            assert!(desc_doc.contains("template_headings"));
            assert!(desc_doc.contains("Notes"));
        }
        for (tool_name, author_path) in [
            ("koma_update_task", "/comment_author"),
            ("koma_add_comment", "/author"),
            ("koma_create_check", "/run/properties/author"),
            ("koma_record_check_run", "/author"),
        ] {
            let def = defs
                .iter()
                .find(|d| d["name"] == tool_name)
                .expect("tool def");
            assert_eq!(
                def["inputSchema"]["properties"]
                    .pointer(author_path)
                    .expect("author field")["description"],
                AGENT_AUTHOR_HINT
            );
        }
        for (tool_name, body_path) in [
            ("koma_update_task", "/comment"),
            ("koma_add_comment", "/body"),
        ] {
            let def = defs
                .iter()
                .find(|d| d["name"] == tool_name)
                .expect("tool def");
            let body_doc = def["inputSchema"]["properties"]
                .pointer(body_path)
                .expect("comment field")["description"]
                .as_str()
                .expect("comment field description");
            assert!(body_doc.contains(COMMENT_STRUCTURE_HINT));
        }
        let mcp_tools: Vec<String> =
            serde_json::from_value(prime["mcp_tools"].clone()).expect("mcp_tools");
        assert_eq!(
            mcp_tools.iter().map(String::as_str).collect::<Vec<_>>(),
            MCP_TOOL_NAMES
        );

        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Compound MCP path" }),
        );

        let updated = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({
                "id": "KOTO-001",
                "status": "in_progress",
                "comment": "Started work.",
                "comment_author": "Gemini",
                "comment_reasoning_effort": "High"
            }),
        ));
        assert_eq!(updated["status"], "current");
        assert_eq!(updated["status_group"], "active");
        assert_eq!(updated["comment_count"], 1);
        let stored_comments = || engine.get_task("KOTO-001", None).unwrap().task.comments;
        let first = &stored_comments()[0];
        assert_eq!(updated["comment_id"], json!(first.id));
        assert_eq!(first.author, "Gemini");
        assert_eq!(first.author_type, AuthorType::Agent);
        assert_eq!(first.reasoning_effort.as_deref(), Some("high"));
        assert_eq!(first.body, "Started work.");

        let rejected = tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({
                "id": "KOTO-001",
                "status": "review",
                "comment": "Finished.",
                "comment_reasoning_effort": "probably high"
            }),
        );
        assert_eq!(rejected["isError"], true);
        let unchanged = engine.get_task("KOTO-001", None).unwrap();
        assert_eq!(unchanged.task.status, "current");

        tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_add_comment",
            json!({ "id": "KOTO-001", "body": "Halfway.", "reasoning_effort": "max" }),
        ));
        assert_eq!(
            stored_comments()[1].reasoning_effort.as_deref(),
            Some("max")
        );
        tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_add_comment",
            json!({ "id": "KOTO-001", "body": "Effort unknown." }),
        ));
        assert_eq!(stored_comments()[2].reasoning_effort, None);
        let commented = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_add_comment",
            json!({
                "id": "KOTO-001",
                "body": "From a person.",
                "author_type": "human",
                "reasoning_effort": "high"
            }),
        ));
        assert_eq!(stored_comments()[3].reasoning_effort, None);
        assert_eq!(commented["comment_count"], 4);

        let parked = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Waiting for a decision" }),
        ));
        let parked = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({
                "id": parked["id"],
                "status": "parked",
                "add_labels": ["later"],
                "why_deferred": "Waiting on another task.",
                "comment_author": "Gemini"
            }),
        ));
        assert_eq!(parked["status_group"], "parked");
        let deferral = &engine.get_task("KOTO-002", None).unwrap().task.comments[0];
        assert_eq!(deferral.author, "Gemini");
        assert_eq!(parked["comment_id"], json!(deferral.id));

        let check = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_check",
            json!({
                "title": "Verify MCP Compound",
                "tasks": ["KOTO-001"],
                "sections": {
                    "main": [
                        {
                            "header": "Core",
                            "items": [
                                { "id": "m-core", "text": "Open view", "expected": "Loads cleanly" }
                            ]
                        }
                    ],
                    "sub": [
                        {
                            "items": [
                                { "text": "Check narrow viewport" }
                            ]
                        }
                    ]
                },
                "run": {
                    "result": "partial",
                    "evidence": "Unit tests passed.",
                    "author": "Gemini",
                    "item_results": [
                        { "item_id": "m-core", "status": "passed" }
                    ]
                }
            }),
        ));
        assert_eq!(
            check["changed"],
            json!({ "title": "Verify MCP Compound", "sections": true, "tasks": ["KOTO-001"] })
        );
        assert_eq!(
            check["item_ids"],
            json!({ "main": ["m-core"], "sub": ["s-1"] })
        );
        assert_eq!(check["run_count"], 1);
        assert_eq!(check["recorded_run"]["result"], "partial");
        assert_eq!(check["recorded_run"]["author_type"], "agent");
        assert_eq!(
            check["item_results"],
            json!({ "passed": 1, "failed": 0, "untested": 1 })
        );
        let project_uid = engine.get_task("KOTO-001", None).unwrap().project_uid;
        let stored_check = || engine.list_checks(&project_uid).unwrap().remove(0).check;
        assert_eq!(stored_check().runs[0].author, "Gemini");
        assert_eq!(stored_check().runs[0].evidence, "Unit tests passed.");

        let updated_check = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_check",
            json!({
                "check": check["id"].as_str().unwrap(),
                "title": "Verify MCP Compound Updated",
                "sections": {
                    "main": [
                        {
                            "items": [
                                { "id": "m-core", "text": "Open updated view" }
                            ]
                        }
                    ],
                    "sub": []
                }
            }),
        ));
        assert_eq!(
            updated_check["changed"],
            json!({ "title": "Verify MCP Compound Updated", "sections": true })
        );
        assert_eq!(
            updated_check["item_ids"],
            json!({ "main": ["m-core"], "sub": [] })
        );
        assert!(updated_check.get("recorded_run").is_none());
        assert_eq!(stored_check().runs[0].item_results[0].text, "Open view");
    }

    #[test]
    fn writes_confirm_what_changed_without_echoing_long_text() {
        const LONG_TEXT: &str = "Long text an agent wrote and should not get back.";
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        let call = |name: &str, arguments: Value| {
            let result = tool_call(&engine, &proj, name, arguments);
            let text = result["content"][0]["text"].as_str().unwrap();
            assert!(!text.contains(LONG_TEXT), "{name} echoed long text: {text}");
            tool_payload(&result)
        };

        call("koma_create_task", json!({ "title": "Sort the queue" }));
        let created = call(
            "koma_create_task",
            json!({
                "title": "Sort the queue twice",
                "type": "improvement",
                "description": format!("## Goal\n\n{LONG_TEXT}\n\n## Elsewhere\n\nText."),
                "labels": ["quick-win"]
            }),
        );
        assert_eq!(created["id"], "KOTO-002");
        assert_eq!(created["comment_count"], 0);
        assert!(created.get("comment_id").is_none());
        assert_eq!(created["changed"]["type"], "improvement");
        assert_eq!(created["changed"]["description"], true);
        assert_eq!(created["changed"]["labels"], json!(["quick-win"]));
        assert!(
            created["changed"]["priority"].is_number(),
            "defaults filled in at creation are reported"
        );
        assert_eq!(created["similar_tasks"][0]["id"], "KOTO-001");
        assert!(!created["structure_warnings"].as_array().unwrap().is_empty());

        // A comment added by someone else shows up in the next reply's count.
        engine
            .add_comment(
                "KOTO-002",
                None,
                AddCommentInput {
                    author: "Someone".to_string(),
                    author_type: AuthorType::Human,
                    body: LONG_TEXT.to_string(),
                    files: Vec::new(),
                    reasoning_effort: None,
                },
            )
            .unwrap();
        let updated = call(
            "koma_update_task",
            json!({ "id": "KOTO-002", "priority": 7, "title": null, "comment": LONG_TEXT }),
        );
        assert_eq!(updated["changed"], json!({ "priority": 7 }));
        assert_eq!(updated["comment_count"], 2);
        assert!(updated["comment_id"].is_string());

        let check = call(
            "koma_create_check",
            json!({
                "title": "Queue Order",
                "sections": { "main": [{ "items": [{ "text": LONG_TEXT }] }] },
                "tasks": ["KOTO-001"]
            }),
        );
        assert_eq!(check["item_ids"], json!({ "main": ["m-1"], "sub": [] }));
        assert_eq!(check["run_count"], 0);
        assert!(check.get("recorded_run").is_none());

        let linked = call(
            "koma_link_check",
            json!({ "check": "queue-order", "task": "KOTO-002" }),
        );
        assert_eq!(
            linked["changed"],
            json!({ "tasks": ["KOTO-001", "KOTO-002"] })
        );

        let recorded = call(
            "koma_record_check_run",
            json!({
                "check": "queue-order",
                "result": "passed",
                "evidence": LONG_TEXT,
                "item_results": [{ "item_id": "wrong-id", "status": "passed" }]
            }),
        );
        assert_eq!(recorded["run_count"], 1);
        assert_eq!(recorded["recorded_run"]["result"], "passed");
        assert_eq!(
            recorded["item_results"],
            json!({ "passed": 0, "failed": 0, "untested": 1 }),
            "a mistyped item ID stays visible"
        );

        let done = call(
            "koma_update_task",
            json!({ "id": "KOTO-002", "status": "done" }),
        );
        assert_eq!(done["outstanding_checks"], json!(["Queue Order"]));
    }

    #[test]
    fn tool_list_stays_within_its_size_budget_and_keeps_the_check_rules() {
        // Agents that load every tool up front pay for this text in each session (KOMA-206).
        const MAX_CHARS: usize = 31_600;
        let tools = tool_definitions();
        let size = json!({ "tools": tools }).to_string().chars().count();
        assert!(
            size <= MAX_CHARS,
            "tools/list is {size} characters: shorten a description before raising the budget"
        );
        assert!(!json!(tools).to_string().contains("$ref"));

        let description = |name: &str| {
            tools
                .iter()
                .find(|tool| tool["name"] == name)
                .and_then(|tool| tool["description"].as_str())
                .expect("tool description")
        };
        assert!(description("koma_get_task").contains("checks?: [{check_id"));
        assert!(description("koma_get_task").contains("no person has passed the check"));
        assert!(description("koma_list_checks").contains("in Review still waiting"));
        assert!(description("koma_list_checks").contains("isn't Done and no person has passed"));
        assert!(description("koma_update_check").contains("first read the check"));
    }

    #[test]
    fn task_lists_outside_a_project_ask_for_one_instead_of_returning_everything() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Sort the queue" }),
        );
        let outside = dir.path();
        for name in ["koma_list_tasks", "koma_ready_tasks"] {
            let error = dispatch_tool(&engine, outside, name, json!({}), McpOptions::default())
                .expect_err("no project");
            assert_eq!(error.code(), "PROJECT_NOT_FOUND");
            assert!(error.to_string().contains("project: \"all\""), "{error}");
            for (cwd, arguments) in [
                (outside, json!({ "project": "all" })),
                (outside, json!({ "project": "KOTO" })),
                (proj.as_path(), json!({})),
            ] {
                let listed = tool_payload(&tool_call(&engine, cwd, name, arguments));
                assert_eq!(listed[0]["id"], "KOTO-001");
            }
        }
        assert_eq!(
            tool_call(&engine, outside, "koma_list_templates", json!({}))["isError"],
            false,
            "koma_list_templates still covers everything"
        );
    }

    #[test]
    fn duplicate_scans_are_capped_and_give_the_total() {
        const TASK_COUNT: usize = 8;
        const PAIR_COUNT: usize = TASK_COUNT * (TASK_COUNT - 1) / 2;
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        for _ in 0..TASK_COUNT {
            tool_call(
                &engine,
                &proj,
                "koma_create_task",
                json!({ "title": "Sort the playback queue" }),
            );
        }
        let scan = |arguments: Value| {
            let reply = tool_payload(&tool_call(
                &engine,
                &proj,
                "koma_find_duplicates",
                arguments,
            ));
            assert_eq!(reply["total"], PAIR_COUNT);
            reply["pairs"].as_array().unwrap().len()
        };
        assert_eq!(scan(json!({})), DEFAULT_DUPLICATE_LIMIT);
        assert_eq!(scan(json!({ "limit": 3 })), 3);
        assert_eq!(scan(json!({ "limit": 0 })), PAIR_COUNT);
    }

    #[test]
    fn check_lists_leave_out_steps_and_evidence_unless_asked() {
        const CHECK_COUNT: usize = 20;
        const MAX_CHARS_PER_CHECK: usize = 320;
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Sort the queue" }),
        );
        let evidence = "The run showed a long log. ".repeat(80);
        for index in 0..CHECK_COUNT {
            tool_payload(&tool_call(
                &engine,
                &proj,
                "koma_create_check",
                json!({
                    "title": format!("Queue Order {index}"),
                    "sections": { "main": [{ "items": [{ "text": "Open the queue and read it." }] }] },
                    "tasks": if index == 0 { json!(["KOTO-001"]) } else { json!([]) },
                    "run": { "result": "passed", "evidence": evidence }
                }),
            ));
        }

        let listed = tool_payload(&tool_call(&engine, &proj, "koma_list_checks", json!({})));
        assert_eq!(listed.as_array().unwrap().len(), CHECK_COUNT);
        let size = listed.to_string().len();
        assert!(
            size < CHECK_COUNT * MAX_CHARS_PER_CHECK,
            "{size} characters for {CHECK_COUNT} checks"
        );

        // A task finds its checks wherever the server was started.
        let linked = tool_payload(&tool_call(
            &engine,
            dir.path(),
            "koma_list_checks",
            json!({ "task": "koto-1", "outstanding_only": true }),
        ));
        let ran_at = linked[0]["last_run"]["ran_at"].clone();
        assert_eq!(
            linked,
            json!([{
                "id": "queue-order-0",
                "title": "Queue Order 0",
                "tasks": ["KOTO-001"],
                "outstanding_for": ["KOTO-001"],
                "last_run": { "result": "passed", "author_type": "agent", "ran_at": ran_at },
                "run_count": 1
            }])
        );
        let detail = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_get_task",
            json!({ "id": "KOTO-001" }),
        ));
        assert_eq!(detail["checks"][0]["check_id"], "queue-order-0");
        assert_eq!(detail["checks"][0]["outstanding"], true);

        let full = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_list_checks",
            json!({ "check": "queue-order-0", "include_details": true }),
        ));
        assert_eq!(full.as_array().unwrap().len(), 1);
        assert_eq!(
            full[0]["sections"]["main"][0]["items"][0]["text"],
            "Open the queue and read it."
        );
        assert_eq!(full[0]["runs"][0]["evidence"], json!(evidence.trim()));
        assert_eq!(full[0]["run_count"], 1);
    }

    #[test]
    fn task_details_shorten_older_agent_comments_only_in_review_and_done() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        let call = |name: &str, args: Value| tool_payload(&tool_call(&engine, &proj, name, args));
        call("koma_create_task", json!({ "title": "Sort the queue" }));
        let long = "## Shipped\n\nIt sorts now.\n\nMany details.";
        for author_type in ["agent", "human", "agent"] {
            call(
                "koma_add_comment",
                json!({ "id": "KOTO-001", "body": long, "author_type": author_type }),
            );
        }
        call(
            "koma_create_check",
            json!({
                "title": "Queue Order",
                "tasks": ["KOTO-001"],
                "run": { "result": "passed", "evidence": "Long evidence" }
            }),
        );
        let bodies = |detail: &Value| -> Vec<String> {
            detail["record"]["task"]["comments"]
                .as_array()
                .expect("comments")
                .iter()
                .map(|comment| comment["body"].as_str().expect("body").to_string())
                .collect()
        };
        let short = "## Shipped\n\nIt sorts now.";

        // The last status is a task sent back from Done: it is complete again.
        for (status, is_shortened) in [
            ("triage", false),
            ("pending", false),
            ("current", false),
            ("parked", false),
            ("review", true),
            ("done", true),
            ("current", false),
        ] {
            call(
                "koma_update_task",
                json!({ "id": "KOTO-001", "status": status }),
            );
            let detail = call("koma_get_task", json!({ "id": "KOTO-001" }));
            let oldest = if is_shortened { short } else { long };
            assert_eq!(bodies(&detail), [oldest, long, long], "{status}");
            assert_eq!(
                detail["record"]["task"]["comments"][0]
                    .get("shortened")
                    .is_some(),
                is_shortened
            );
            assert_eq!(detail.get("shortened_comments").is_some(), is_shortened);

            assert_eq!(detail["checks"][0]["last_run"]["result"], "passed");
            assert!(detail["checks"][0]["last_run"].get("evidence").is_none());
            assert!(detail["record"].get("internal_uid").is_none());
            assert!(detail["record"]["task"].get("parent").is_none());
            assert!(detail.get("blockers").is_none());

            let full = call(
                "koma_get_task",
                json!({ "ids": ["KOTO-001"], "full": true }),
            );
            assert_eq!(bodies(&full[0]), [long, long, long]);
            assert_eq!(
                full[0]["checks"][0]["last_run"]["evidence"],
                "Long evidence"
            );
        }
    }

    #[test]
    fn release_workspace_summarizes_published_releases_unless_asked() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        let body = "### Fixed\n\n- **Queue** - Keeps its order.";
        tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_publish_release",
            json!({ "version": "0.2.0", "kind": "minor", "markdown": body }),
        ));
        tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_save_release_draft",
            json!({ "version": "0.3.0", "kind": "minor", "markdown": body }),
        ));

        let compact = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_release_workspace",
            json!({}),
        ));
        let release = compact["published"][0].as_object().unwrap();
        assert_eq!(release["version"], "0.2.0");
        assert_eq!(release["kind"], "minor");
        assert_eq!(release["source_task_count"], 0);
        assert!(release["published_at"].is_string());
        assert!(!release.contains_key("markdown"));
        assert_eq!(compact["draft"]["markdown"], body);

        let full = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_release_workspace",
            json!({ "include_published_markdown": true }),
        ));
        assert_eq!(full["published"][0]["markdown"], body);
    }

    #[test]
    fn no_destructive_mode_filters_list_prime_and_rejects_calls() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("proj");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "NoDestruct", "NDST")
            .expect("init");

        let created = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Protected task" }),
        ));
        let task_id = created["id"].as_str().unwrap().to_string();

        let safe_opts = McpOptions {
            no_destructive: true,
        };
        let list_line = handle_json_line_with_options(
            &engine,
            &proj,
            &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string(),
            safe_opts,
        )
        .unwrap();
        let list_resp: Value = serde_json::from_str(&list_line).unwrap();
        let names: Vec<&str> = list_resp["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|t| t.get("name").and_then(Value::as_str))
            .collect();
        assert_eq!(
            names.len(),
            MCP_TOOL_NAMES.len() - MCP_DESTRUCTIVE_TOOL_NAMES.len()
        );
        for destructive in MCP_DESTRUCTIVE_TOOL_NAMES {
            assert!(!names.contains(destructive));
        }

        let prime_line = handle_json_line_with_options(
            &engine,
            &proj,
            &json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": "koma_prime", "arguments": {} }
            })
            .to_string(),
            safe_opts,
        )
        .unwrap();
        let prime_resp: Value = serde_json::from_str(&prime_line).unwrap();
        let prime_payload = tool_payload(&prime_resp["result"]);
        let prime_tools: Vec<&str> = prime_payload["mcp_tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(Value::as_str)
            .collect();
        for destructive in MCP_DESTRUCTIVE_TOOL_NAMES {
            assert!(!prime_tools.contains(destructive));
        }

        for (req_id, tool_name, args) in [
            (3, "koma_delete_task", json!({ "id": task_id })),
            (
                4,
                "koma_move_task",
                json!({ "id": task_id, "target_project": "NDST" }),
            ),
        ] {
            let call_line = handle_json_line_with_options(
                &engine,
                &proj,
                &json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "method": "tools/call",
                    "params": { "name": tool_name, "arguments": args }
                })
                .to_string(),
                safe_opts,
            )
            .unwrap();
            let call_resp: Value = serde_json::from_str(&call_line).unwrap();
            assert_eq!(call_resp["result"]["isError"], json!(true), "{tool_name}");
            let body: Value =
                serde_json::from_str(call_resp["result"]["content"][0]["text"].as_str().unwrap())
                    .unwrap();
            assert_eq!(body["code"], json!("TOOL_DISABLED"), "{tool_name}");
        }

        // Safe mode allows koma_update_project add/update (including archive/unarchive) but rejects subprojects.remove.
        let allowed_req = json!({
            "jsonrpc": "2.0",
            "id": 98,
            "method": "tools/call",
            "params": {
                "name": "koma_update_project",
                "arguments": {
                    "subprojects": { "add": [{ "name": "Audio" }] }
                }
            }
        });
        let allowed_line =
            handle_json_line_with_options(&engine, &proj, &allowed_req.to_string(), safe_opts)
                .expect("response");
        let allowed_resp: Value = serde_json::from_str(&allowed_line).unwrap();
        assert_eq!(allowed_resp["result"]["isError"], json!(false));

        let archive_req = json!({
            "jsonrpc": "2.0",
            "id": 981,
            "method": "tools/call",
            "params": {
                "name": "koma_update_project",
                "arguments": {
                    "subprojects": { "update": [{ "id": "audio", "archived": true }] }
                }
            }
        });
        let archive_line =
            handle_json_line_with_options(&engine, &proj, &archive_req.to_string(), safe_opts)
                .expect("response");
        let archive_resp: Value = serde_json::from_str(&archive_line).unwrap();
        assert_eq!(archive_resp["result"]["isError"], json!(false));

        let prime_after_archive =
            dispatch_tool(&engine, &proj, "koma_prime", json!({}), safe_opts).expect("prime");
        assert!(
            prime_after_archive["active_project"]
                .get("subprojects")
                .is_none()
        );

        let blocked_remove_req = json!({
            "jsonrpc": "2.0",
            "id": 99,
            "method": "tools/call",
            "params": {
                "name": "koma_update_project",
                "arguments": {
                    "subprojects": { "remove": [{ "id": "audio" }] }
                }
            }
        });
        let blocked_remove_line = handle_json_line_with_options(
            &engine,
            &proj,
            &blocked_remove_req.to_string(),
            safe_opts,
        )
        .expect("response");
        let blocked_remove_resp: Value = serde_json::from_str(&blocked_remove_line).unwrap();
        assert_eq!(blocked_remove_resp["result"]["isError"], json!(true));
        let blocked_body: Value = serde_json::from_str(
            blocked_remove_resp["result"]["content"][0]["text"]
                .as_str()
                .unwrap(),
        )
        .unwrap();
        assert_eq!(blocked_body["code"], json!("TOOL_DISABLED"));
    }

    #[test]
    fn update_project_tool_updates_prime_and_list_projects_immediately() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("proj");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");

        let res = dispatch_tool(
            &engine,
            &proj,
            "koma_update_project",
            json!({
                "subprojects": {
                    "add": [
                        { "name": "Android App", "folder": "android" },
                        { "id": "cli", "name": "CLI" }
                    ]
                }
            }),
            McpOptions::default(),
        )
        .expect("koma_update_project");
        assert_eq!(res["added"], json!(["android-app", "cli"]));

        // Icon set, preserve across unrelated updates, and clear.
        let with_icon = dispatch_tool(
            &engine,
            &proj,
            "koma_update_project",
            json!({
                "subprojects": {
                    "update": [{ "id": "cli", "icon": "Terminal" }]
                }
            }),
            McpOptions::default(),
        )
        .expect("set icon");
        let cli_sub = with_icon["subprojects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == "cli")
            .unwrap();
        assert_eq!(cli_sub["icon"], json!("Terminal"));

        let preserved = dispatch_tool(
            &engine,
            &proj,
            "koma_update_project",
            json!({
                "subprojects": {
                    "update": [{ "id": "cli", "name": "Command Line" }]
                }
            }),
            McpOptions::default(),
        )
        .expect("preserve icon");
        let cli_sub = preserved["subprojects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == "cli")
            .unwrap();
        assert_eq!(cli_sub["name"], json!("Command Line"));
        assert_eq!(cli_sub["icon"], json!("Terminal"));

        let cleared = dispatch_tool(
            &engine,
            &proj,
            "koma_update_project",
            json!({
                "subprojects": {
                    "update": [{ "id": "cli", "icon": null }]
                }
            }),
            McpOptions::default(),
        )
        .expect("clear icon");
        let cli_sub = cleared["subprojects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == "cli")
            .unwrap();
        assert!(cli_sub.get("icon").is_none());

        let prime = dispatch_tool(
            &engine,
            &proj,
            "koma_prime",
            json!({}),
            McpOptions::default(),
        )
        .expect("koma_prime");
        assert_eq!(
            prime["active_project"]["subprojects"]
                .as_array()
                .unwrap()
                .len(),
            2
        );

        let listed = dispatch_tool(
            &engine,
            &proj,
            "koma_list_projects",
            json!({}),
            McpOptions::default(),
        )
        .expect("koma_list_projects");
        let listed_subprojects = listed[0]["subprojects"].as_array().unwrap();
        assert_eq!(listed_subprojects.len(), 2);
        assert!(listed_subprojects.contains(&json!({ "id": "cli", "name": "Command Line" })));

        // MCP koma_update_project strictly forbids mass-deleting tasks on subproject removal.
        let rejected = dispatch_tool(
            &engine,
            &proj,
            "koma_update_project",
            json!({
                "subprojects": {
                    "remove": [{ "id": "cli", "on_tasks": "delete" }]
                }
            }),
            McpOptions::default(),
        );
        assert!(rejected.is_err());
    }

    #[test]
    fn prime_and_project_lists_stay_compact_and_keep_each_project_folder() {
        let dir = TempDir::new().expect("tempdir");
        let active = dir.path().join("Kotodama");
        let other = dir.path().join("Tsundoku");
        let engine = Engine::open_in_memory().expect("engine");
        let active_summary = engine
            .init_project(&active, "Kotodama", "KOTO")
            .expect("init");
        let other_summary = engine
            .init_project(&other, "Tsundoku", "TSUN")
            .expect("init");
        let mut config = active_summary.config.clone();
        config.agent_notes = Some("- Run the checks first.".to_string());
        config.version_source = Some(crate::model::VersionSource {
            path: "package.json".to_string(),
            pattern: None,
        });
        engine
            .update_project_config(&active_summary.uid, config)
            .expect("config");
        let call = |cwd: &Path, name: &str, arguments: Value| {
            tool_payload(&tool_call(&engine, cwd, name, arguments))
        };

        let prime = call(&active, "koma_prime", json!({}));
        assert!(prime.get("projects").is_none());
        let project = &prime["active_project"];
        assert_eq!(project["path"], json!(active_summary.path));
        assert_eq!(project["agent_notes"], "- Run the checks first.");
        assert_eq!(project["version_source"], json!({ "path": "package.json" }));
        assert!(
            project["labels"]
                .as_array()
                .unwrap()
                .contains(&json!({ "id": "quick-win", "label": "Quick Win" })),
            "labels carry only what an agent needs to set them: {}",
            project["labels"]
        );

        // Moving the folder (carrying `.koma`) auto-relinks on the next prime call.
        let moved_active = dir.path().join("KotodamaMoved");
        std::fs::rename(&active, &moved_active).expect("rename active");
        let relinked = call(&moved_active, "koma_prime", json!({}));
        assert_eq!(relinked["active_project"]["prefix"], "KOTO");
        std::fs::rename(&moved_active, &active).expect("rename back");
        let _ = call(&active, "koma_prime", json!({}));

        let with_projects = call(&active, "koma_prime", json!({ "include_projects": true }));
        let outside = call(dir.path(), "koma_prime", json!({}));
        assert!(outside["active_project"].is_null());
        let listed = call(dir.path(), "koma_list_projects", json!({}));
        assert_eq!(with_projects["projects"], listed);
        assert_eq!(outside["projects"], listed);

        let entry = listed
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["prefix"] == "TSUN")
            .expect("other project");
        assert_eq!(entry["uid"], json!(other_summary.uid));
        assert_eq!(entry["path"], json!(other_summary.path));
        assert_eq!(entry["open_count"], 0);
        assert_eq!(entry["is_archived"], false);
        assert!(entry.get("config").is_none());

        engine
            .set_project_archived(&other_summary.uid, true)
            .expect("archive");
        let outside = call(dir.path(), "koma_prime", json!({}));
        assert_eq!(outside["projects"].as_array().unwrap().len(), 1);
        let all = call(
            dir.path(),
            "koma_list_projects",
            json!({ "include_archived": true }),
        );
        assert_eq!(all.as_array().unwrap().len(), 2);
    }

    #[test]
    fn comment_linked_files_round_trip_through_mcp() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        std::fs::create_dir_all(proj.join("docs")).unwrap();
        std::fs::write(proj.join("docs/spec.md"), "spec").unwrap();
        tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({ "title": "Review spec" }),
        );

        let commented = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_add_comment",
            json!({
                "id": "KOTO-001",
                "body": "Attached spec.",
                "files": [
                    { "path": "docs/spec.md", "title": "Spec" },
                    { "new_file": "notes.md" }
                ]
            }),
        ));
        let comment_id = commented["comment_id"].as_str().unwrap().to_string();
        let linked = commented["files"].as_array().unwrap();
        assert_eq!(linked.len(), 2);
        assert!(linked[1]["absolute_path"].is_string());
        assert_eq!(linked[1]["exists"], true);

        let attached = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_attach_file",
            json!({
                "id": "KOTO-001",
                "path": "docs/spec.md"
            }),
        ));
        assert_eq!(attached["files"].as_array().unwrap().len(), 3);

        let detail = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_get_task",
            json!({ "id": "KOTO-001" }),
        ));
        let detail_files = detail["files"].as_array().unwrap();
        assert_eq!(
            detail_files
                .iter()
                .filter(|f| f.get("comment_id").and_then(Value::as_str) == Some(&comment_id))
                .count(),
            2
        );

        let detached = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_detach_file",
            json!({
                "id": "KOTO-001",
                "path": "docs/spec.md",
                "comment_id": comment_id
            }),
        ));
        assert_eq!(detached["files"].as_array().unwrap().len(), 2);
        assert!(proj.join("docs/spec.md").is_file());
    }

    #[test]
    fn changelog_ledger_and_release_rollup_tools_round_trip() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("Kotodama");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "Kotodama", "KOTO")
            .expect("init");
        let created = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({
                "title": "Add release notes",
                "type": "feature",
                "status": "done",
                "changelog_entry": "**Release Notes** - Added curated rollups.",
                "include_in_changelog": true
            }),
        ));
        let task_id = created["id"].as_str().unwrap().to_string();

        tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({
                "title": "Internal tweak",
                "type": "task",
                "status": "done",
                "changelog_entry": "Tweaked helper.",
                "include_in_changelog": false
            }),
        ));

        let ledger = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_changelog",
            json!({ "view": "ledger", "all_history": true }),
        ));
        assert_eq!(ledger["items"].as_array().unwrap().len(), 2);
        assert!(
            ledger["markdown"]
                .as_str()
                .unwrap()
                .contains("*(internal)*")
        );

        let ws = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_release_workspace",
            json!({ "version": "0.2.0", "kind": "minor" }),
        ));
        assert_eq!(ws["target_version"], "0.2.0");
        assert_eq!(ws["unreleased_tasks"].as_array().unwrap().len(), 1);

        let draft = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_save_release_draft",
            json!({
                "version": "0.2.0",
                "kind": "minor",
                "markdown": "## 0.2.0 - 2026-12-20\n\n### Features\n\n- **Rollups** - Curated notes.",
                "source_task_ids": [task_id]
            }),
        ));
        assert_eq!(draft["status"], "draft");
        assert!(!draft["markdown"].as_str().unwrap().starts_with("## "));

        let published = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_publish_release",
            json!({ "version": "0.2.0", "kind": "minor" }),
        ));
        assert_eq!(published["wrote_changelog"], true);
        let written = std::fs::read_to_string(proj.join("CHANGELOG.md")).unwrap();
        assert!(written.contains("## 0.2.0"));
        assert!(written.contains("**Rollups** - Curated notes."));
        assert!(!written.contains("Tweaked helper."));
    }

    #[test]
    fn changelog_icon_mcp_round_trip() {
        let dir = TempDir::new().expect("tempdir");
        let proj = dir.path().join("IconProj");
        let engine = Engine::open_in_memory().expect("engine");
        engine
            .init_project(&proj, "IconProj", "ICON")
            .expect("init");

        let icon_created = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_create_task",
            json!({
                "title": "Icon feature",
                "type": "feature",
                "status": "done",
                "changelog_entry": "**Icons** - Added entry icons.",
                "changelog_icon": "Sparkles",
                "include_in_changelog": true
            }),
        ));
        let icon_task_id = icon_created["id"].as_str().unwrap().to_string();
        assert_eq!(icon_created["changed"]["changelog_icon"], "sparkles");

        let ws_icon = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_release_workspace",
            json!({ "version": "0.2.0", "kind": "minor" }),
        ));
        assert_eq!(ws_icon["unreleased_tasks"][0]["icon"], "sparkles");
        assert!(
            ws_icon["seeded_markdown"]
                .as_str()
                .unwrap()
                .contains("<!-- icon: sparkles -->")
        );

        let cl = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_changelog",
            json!({ "view": "changelog" }),
        ));
        assert_eq!(cl["items"][0]["icon"], "sparkles");
        assert!(
            cl["markdown"]
                .as_str()
                .unwrap()
                .contains("<!-- icon: sparkles -->")
        );

        let cleared = tool_payload(&tool_call(
            &engine,
            &proj,
            "koma_update_task",
            json!({
                "id": icon_task_id,
                "changelog_icon": null
            }),
        ));
        assert_eq!(cleared["changed"], json!({ "changelog_icon": null }));
        let stored = engine.get_task(&icon_task_id, None).unwrap().task;
        assert_eq!(stored.changelog_icon, None);
    }

    #[test]
    fn koma_notify_is_safe_and_writes_signal_file() {
        let dir = TempDir::new().expect("tempdir");
        let data_dir = dir.path().join("data");
        let proj = dir.path().join("Koma");
        let engine = Engine::open(&data_dir.join("koma.db")).expect("open persistent engine");
        let project = engine.init_project(&proj, "Koma", "KOMA").expect("init");
        let mut cfg = project.config;
        cfg.subprojects.push(crate::model::SubprojectDef {
            id: "sidebar".to_string(),
            name: "Sidebar".to_string(),
            folder: None,
            description: None,
            icon: None,
            archived: false,
        });
        engine
            .update_project_config(&project.uid, cfg)
            .expect("update config");

        let safe_tools = tool_definitions_for(McpOptions {
            no_destructive: true,
        });
        assert!(safe_tools.iter().any(|t| t["name"] == "koma_notify"));

        let res_raw = handle_json_line_with_options(
            &engine,
            &proj,
            &json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {
                    "name": "koma_notify",
                    "arguments": {
                        "subproject": "sidebar",
                        "done_count": 2,
                        "review_count": 1,
                        "deferred_count": 0,
                        "remaining_count": 0,
                        "stop_reason": "queue_empty",
                        "summary": "All sidebar tasks finished."
                    }
                }
            })
            .to_string(),
            McpOptions {
                no_destructive: true,
            },
        )
        .expect("koma_notify response");
        let res: Value = serde_json::from_str(&res_raw).expect("valid json");
        assert_eq!(res["result"]["isError"], json!(false));
        let payload = tool_payload(&res["result"]);
        assert_eq!(payload["kind"], "work_complete");
        assert_eq!(payload["subproject_id"], "sidebar");
        assert_eq!(payload["subproject_name"], "Sidebar");
        assert_eq!(payload["done_count"], 2);
        assert_eq!(payload["review_count"], 1);
        assert_eq!(payload["stop_reason"], "queue_empty");

        let drained = engine.drain_notify_signals().expect("drain signals");
        assert_eq!(drained.len(), 1);
        assert_eq!(drained[0].id, payload["id"].as_str().unwrap());

        let bad_sub = tool_call(
            &engine,
            &proj,
            "koma_notify",
            json!({ "subproject": "does-not-exist" }),
        );
        assert_eq!(bad_sub["isError"], json!(true));
    }
}

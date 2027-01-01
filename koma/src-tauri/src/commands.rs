//! Tauri v2 `#[tauri::command]` handlers exposing `koma-core` safely to the React UI.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use koma_core::AppMeta;
use koma_core::agents_md::{AgentsMdPreview, AgentsMdStatus};
use koma_core::backup::{
    BackupConflictResolution, BackupRunReport, BackupStatus, BackupTrigger, RestoreBackupInput,
    RestoreBackupReport, RestoreInspection, UpdateBackupSettingsInput,
};
use koma_core::changelog::{ChangelogPreview, ChangelogRange, DetectedVersion};
use koma_core::check_templates::CheckTemplate;
use koma_core::checks::{
    Check, CheckSummary, CreateCheckInput, ImportChecksResult, OutstandingCheck, RecordRunInput,
    UpdateCheckInput,
};
use koma_core::cli_path::CliPathStatus;
use koma_core::cli_version::CliHealth;
use koma_core::engine::Engine;
use koma_core::error::KomaError;
use koma_core::git_sync::{GitAction, GitRepository, GitStatus};
use koma_core::github::{GhStatus, GithubSyncReport, SystemGh};
use koma_core::inheritance::{GlobalTaxonomy, InheritanceDifference, ReviewChoice};
use koma_core::model::{
    AddCommentInput, AddTaskFileInput, AppSettings, CreateTaskInput, DeferralNoteInput,
    DeleteSubprojectInput, DeleteSubprojectResult, MoveTaskInput, MoveTaskResult, ProjectConfig,
    ProjectSummary, ReorderTaskInput, SubprojectDeletePreview, TaskDetail, TaskFilter, TaskRecord,
    Template, ThemeMode, UpdateTaskInput,
};
use koma_core::project_icons::{
    DiscoveredIconCandidate, ImportProjectIconResult, ResolvedFileIcon,
};
use koma_core::releases::{
    PublishReleaseInput, PublishReleaseResult, ReleaseKind, ReleaseRecord, ReleaseWorkspace,
    SaveReleaseDraftInput, UpdatePublishedReleaseInput,
};
use koma_core::signals::NotifySignal;
use koma_core::similar::{DuplicatePair, SimilarTask, SimilarTasksQuery};
use koma_core::skills::{BundledSkillId, BundledSkillOverview, SkillTargetId, SkillTargetStatus};
use koma_core::synced_tasks::{SyncedLinkPreview, SyncedTaskLink, SyncedTemplate};
use koma_core::task_files::TaskFilePreview;
use koma_core::tracker::{
    ApplySmartRelinkItem, ApplySmartRelinkResult, LegacyTasksSummary, RemoveLegacyTasksResult,
    SmartRelinkCandidate,
};
use koma_core::watcher::WorkspaceWatcher;
use serde::Serialize;
use tauri::{Emitter, Manager, State};

/// Serializable IPC error returned when any Tauri command fails.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    pub code: String,
    pub message: String,
}

impl From<KomaError> for CommandError {
    fn from(error: KomaError) -> Self {
        Self {
            code: error.code().to_string(),
            message: error.to_string(),
        }
    }
}

/// Work-cycle signals queued while Koma was closed, drained once on startup into Missed Alerts History.
pub struct PendingStartupSignals(pub Mutex<Vec<NotifySignal>>);

#[tauri::command]
pub fn take_pending_startup_signals(state: State<'_, PendingStartupSignals>) -> Vec<NotifySignal> {
    let mut guard = state.0.lock().unwrap_or_else(|error| error.into_inner());
    std::mem::take(&mut *guard)
}

/// Sets the native window theme (title bar, Mica tint and the webview's preferred color scheme);
/// Auto hands it back to Windows.
pub fn apply_theme(window: &tauri::WebviewWindow, theme: ThemeMode) {
    let _ = window.set_theme(match theme {
        ThemeMode::Auto => None,
        ThemeMode::Dark => Some(tauri::Theme::Dark),
        ThemeMode::Light => Some(tauri::Theme::Light),
    });
}

/// RAII guard tracking long-running sync/publish work so auto-updates wait until idle.
struct BusyGuard(Arc<AtomicUsize>);

impl BusyGuard {
    fn enter(counter: &Arc<AtomicUsize>) -> Self {
        counter.fetch_add(1, Ordering::SeqCst);
        Self(Arc::clone(counter))
    }
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Shared Tauri application state holding the SQLite/file `Engine` and optional filesystem watcher.
pub struct AppState {
    pub engine: Arc<Engine>,
    pub watcher: Mutex<Option<WorkspaceWatcher>>,
    pub busy_ops: Arc<AtomicUsize>,
}

impl AppState {
    fn refresh_watches(&self) {
        if let Ok(guard) = self.watcher.lock()
            && let Some(watcher) = guard.as_ref()
        {
            let _ = watcher.sync_watches(&self.engine);
        }
    }
}

const APP_CHANGELOG: &str = include_str!("../../../CHANGELOG.md");

#[tauri::command]
pub fn get_app_meta(
    data_folder: State<'_, crate::DataFolder>,
    location_meta: State<'_, crate::DataLocationMeta>,
) -> AppMeta {
    let mut meta = koma_core::app_meta();
    meta.name = crate::notifications::APP_NAME.to_string();
    let (install_status, can_use_local_data, read_only_reason) =
        if koma_core::config::BuildKind::current() == koma_core::config::BuildKind::Development {
            (
                location_meta.install_status,
                location_meta.can_use_local_data,
                Some("Every copy of Koma Dev shares this folder.".to_string()),
            )
        } else if let Some(exe_path) = std::env::current_exe().ok()
            && let Some(resolved) = koma_core::config::resolve_release_location_from_exe(&exe_path)
        {
            let writable = resolved.can_use_local_data;
            let reason = (!writable)
                .then(|| fuzen_launch::probe_writable(&resolved.app_root).err())
                .flatten();
            (resolved.install_status, writable, reason)
        } else {
            (
                location_meta.install_status,
                location_meta.can_use_local_data,
                None,
            )
        };
    meta.data_folder = data_folder.path.display().to_string();
    meta.install_status = crate::install_status_key(install_status).to_string();
    meta.data_location = crate::data_location_key(location_meta.data_location).to_string();
    meta.other_data_folder = location_meta.other_data_folder.display().to_string();
    meta.can_use_local_data = can_use_local_data;
    meta.read_only_reason = read_only_reason;
    meta
}

#[tauri::command]
pub fn save_update_mode(
    state: State<'_, AppState>,
    mode: koma_core::model::UpdateMode,
) -> Result<(), CommandError> {
    let mut settings = state.engine.get_settings()?;
    settings.update_mode = mode;
    state.engine.save_settings(&settings)?;
    Ok(())
}

#[tauri::command]
pub async fn open_data_folder(
    data_folder: State<'_, crate::DataFolder>,
) -> Result<(), CommandError> {
    tauri_plugin_opener::open_path(&data_folder.path, None::<&str>).map_err(opener_error)
}

#[tauri::command]
pub fn move_data_location(
    app: tauri::AppHandle,
    meta: State<'_, crate::DataLocationMeta>,
    to_local: bool,
) -> Result<(), CommandError> {
    if koma_core::config::BuildKind::current() == koma_core::config::BuildKind::Development {
        return Err(CommandError {
            code: "DEV_BUILD".to_string(),
            message: "Every copy of Koma Dev shares one data folder, so it can't be moved."
                .to_string(),
        });
    }
    let currently_local = meta.data_location == fuzen_launch::DataLocationKind::Local;
    if to_local == currently_local {
        return Ok(());
    }
    if to_local {
        let exe = std::env::current_exe().map_err(|error| CommandError {
            code: "IO_ERROR".to_string(),
            message: error.to_string(),
        })?;
        let exe_dir = exe.parent().ok_or_else(|| CommandError {
            code: "IO_ERROR".to_string(),
            message: "Couldn't locate Koma's application folder.".to_string(),
        })?;
        let app_root = fuzen_launch::find_app_root(exe_dir, &koma_core::config::app_root_options());
        if let Err(detail) = fuzen_launch::probe_writable(&app_root) {
            return Err(CommandError {
                code: "READ_ONLY".to_string(),
                message: format!("Application folder is not writable: {detail}"),
            });
        }
    }
    let _ = tauri_plugin_window_state::AppHandleExt::save_window_state(
        &app,
        tauri_plugin_window_state::StateFlags::SIZE
            | tauri_plugin_window_state::StateFlags::POSITION
            | tauri_plugin_window_state::StateFlags::MAXIMIZED,
    );
    crate::shutdown_runtime(&app);
    fuzen_launch::restart_to_move(to_local, &[]).map_err(|error| CommandError {
        code: "MOVE_FAILED".to_string(),
        message: error.to_string(),
    })?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn get_app_changelog() -> String {
    APP_CHANGELOG.to_string()
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, CommandError> {
    state.engine.get_settings().map_err(Into::into)
}

#[tauri::command]
pub fn is_dev_build() -> bool {
    koma_core::config::BuildKind::current() == koma_core::config::BuildKind::Development
}

#[tauri::command]
pub fn reveal_startup_window(
    runtime: State<'_, crate::tray::TrayRuntime>,
    window: tauri::WebviewWindow,
) {
    if !runtime.started_minimized
        && !runtime
            .initial_reveal_done
            .swap(true, std::sync::atomic::Ordering::SeqCst)
    {
        let _ = tauri_plugin_fuzen_updater::show_window_on_startup(&window);
    }
}

#[tauri::command]
pub fn save_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    tray_runtime: State<'_, crate::tray::TrayRuntime>,
    window: tauri::WebviewWindow,
    settings: AppSettings,
) -> Result<AppSettings, CommandError> {
    let previous = state.engine.get_settings().ok();
    state.engine.save_settings(&settings)?;
    apply_theme(&window, settings.theme);
    crate::notifications::sync_notification_config(&app, &settings);
    if let Some(overlay) = app.get_webview_window(tauri_plugin_fuzen_notifications::OVERLAY_LABEL) {
        apply_theme(&overlay, settings.theme);
        let _ = app.emit_to(
            tauri_plugin_fuzen_notifications::OVERLAY_LABEL,
            crate::notifications::THEME_CHANGED_EVENT,
            settings.theme,
        );
    }
    state.refresh_watches();
    crate::tray::sync_tray(&app, &state.engine, &tray_runtime, settings.tray_enabled).map_err(
        |message| CommandError {
            code: "TRAY_FAILED".to_string(),
            message,
        },
    )?;
    let autostart_changed = previous.as_ref().is_none_or(|prev| {
        prev.start_with_windows != settings.start_with_windows
            || prev.start_minimized_to_tray != settings.start_minimized_to_tray
    });
    if autostart_changed {
        crate::autostart::sync_autostart(
            settings.start_with_windows,
            settings.start_minimized_to_tray,
            koma_core::config::BuildKind::current(),
        )
        .map_err(|message| CommandError {
            code: "AUTOSTART_FAILED".to_string(),
            message,
        })?;
    }
    Ok(settings)
}

#[tauri::command]
pub async fn list_projects_summary(
    state: State<'_, AppState>,
) -> Result<Vec<ProjectSummary>, CommandError> {
    state.engine.list_projects_summary().map_err(Into::into)
}

#[tauri::command]
pub async fn init_project(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    root_path: String,
    name: String,
    prefix: String,
    template_uid: Option<String>,
) -> Result<ProjectSummary, CommandError> {
    let root = PathBuf::from(root_path);
    let summary = match template_uid {
        Some(uid) => state
            .engine
            .init_project_from_template(&root, &name, &prefix, &uid)?,
        None => state.engine.init_project(&root, &name, &prefix)?,
    };
    state.refresh_watches();
    crate::tray::refresh_tray_status(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn add_watched_root(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    root_path: String,
) -> Result<Vec<ProjectSummary>, CommandError> {
    let projects = state.engine.add_watched_root(&PathBuf::from(root_path))?;
    state.refresh_watches();
    crate::tray::refresh_tray_status(&app);
    Ok(projects)
}

#[tauri::command]
pub async fn pin_project(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    root_path: String,
) -> Result<ProjectSummary, CommandError> {
    let summary = state.engine.pin_project(&PathBuf::from(root_path))?;
    state.refresh_watches();
    crate::tray::refresh_tray_status(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn remove_project(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<bool, CommandError> {
    let removed = state.engine.remove_project(&project_uid)?;
    crate::tray::refresh_tray_status(&app);
    Ok(removed)
}

/// Koma's shipped statuses, types and labels, to tell built-in items from the user's own.
#[tauri::command]
pub fn builtin_taxonomy() -> GlobalTaxonomy {
    GlobalTaxonomy::default()
}

#[tauri::command]
pub async fn inheritance_review(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Vec<InheritanceDifference>, CommandError> {
    state
        .engine
        .inheritance_review(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn apply_inheritance_review(
    state: State<'_, AppState>,
    project_uid: String,
    choices: BTreeMap<String, ReviewChoice>,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .apply_inheritance_review(&project_uid, &choices)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn preview_agents_md(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<AgentsMdPreview, CommandError> {
    state
        .engine
        .preview_agents_md(&project_uid)
        .map_err(Into::into)
}

/// Checks every project's AGENTS.md; runs off the UI thread like every async command.
#[tauri::command]
pub async fn preview_all_agents_md(
    state: State<'_, AppState>,
) -> Result<Vec<AgentsMdStatus>, CommandError> {
    state.engine.preview_all_agents_md().map_err(Into::into)
}

#[tauri::command]
pub async fn update_all_agents_md(
    state: State<'_, AppState>,
) -> Result<Vec<AgentsMdStatus>, CommandError> {
    state.engine.update_all_agents_md().map_err(Into::into)
}

#[tauri::command]
pub async fn restore_agents_md_backup(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<AgentsMdPreview, CommandError> {
    state
        .engine
        .restore_agents_md_backup(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn link_claude_md(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<AgentsMdPreview, CommandError> {
    state
        .engine
        .link_claude_md(&project_uid)
        .map_err(Into::into)
}

/// Opens Koma's backup of a project's AGENTS.md in the default editor.
#[tauri::command]
pub async fn open_agents_md_backup(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<(), CommandError> {
    let path = state.engine.agents_md_backup_file(&project_uid)?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(opener_error)
}

#[tauri::command]
pub async fn bundled_skill_status(
    state: State<'_, AppState>,
) -> Result<BundledSkillOverview, CommandError> {
    state.engine.bundled_skill_status(None).map_err(Into::into)
}

#[tauri::command]
pub async fn install_bundled_skill(
    state: State<'_, AppState>,
    target: SkillTargetId,
    skill_id: Option<BundledSkillId>,
) -> Result<SkillTargetStatus, CommandError> {
    state
        .engine
        .install_bundled_skill(target, skill_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn update_outdated_skills(
    state: State<'_, AppState>,
    skill_id: Option<BundledSkillId>,
) -> Result<BundledSkillOverview, CommandError> {
    state
        .engine
        .update_outdated_skills(skill_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn restore_skill_backup(
    state: State<'_, AppState>,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> Result<SkillTargetStatus, CommandError> {
    state
        .engine
        .restore_skill_backup(target, skill_id)
        .map_err(Into::into)
}

/// Opens Koma's backup of one skill target's `SKILL.md` in the default editor.
#[tauri::command]
pub async fn open_skill_backup(
    state: State<'_, AppState>,
    target: SkillTargetId,
    skill_id: BundledSkillId,
) -> Result<(), CommandError> {
    let path = state.engine.skill_backup_file(target, skill_id)?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(opener_error)
}

#[tauri::command]
pub async fn write_agents_md(
    state: State<'_, AppState>,
    project_uid: String,
    agent_notes: Option<String>,
) -> Result<AgentsMdPreview, CommandError> {
    state
        .engine
        .write_agents_md(&project_uid, agent_notes)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn set_project_archived(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    archived: bool,
) -> Result<ProjectSummary, CommandError> {
    let summary = state.engine.set_project_archived(&project_uid, archived)?;
    crate::tray::refresh_tray_status(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn scan_watched_roots(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<ProjectSummary>, CommandError> {
    let projects = state.engine.scan_watched_roots_and_register()?;
    state.refresh_watches();
    crate::tray::refresh_tray_status(&app);
    Ok(projects)
}

#[tauri::command]
pub async fn update_project_config(
    state: State<'_, AppState>,
    project_uid: String,
    config: ProjectConfig,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .update_project_config(&project_uid, config)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn preview_delete_subproject(
    state: State<'_, AppState>,
    project_uid: String,
    subproject_id: String,
) -> Result<SubprojectDeletePreview, CommandError> {
    state
        .engine
        .preview_delete_subproject(&project_uid, &subproject_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_subproject(
    state: State<'_, AppState>,
    project_uid: String,
    input: DeleteSubprojectInput,
) -> Result<DeleteSubprojectResult, CommandError> {
    state
        .engine
        .delete_subproject(&project_uid, input)
        .map_err(Into::into)
}

/// The icon Windows shows for a project's folder, read off the UI thread.
#[tauri::command]
pub async fn project_folder_icon(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Option<String>, CommandError> {
    let engine = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        engine.project_folder_icon(&project_uid).map_err(Into::into)
    })
    .await
    .map_err(|error| CommandError {
        code: "FOLDER_ICON_FAILED".to_string(),
        message: error.to_string(),
    })?
}

#[tauri::command]
pub async fn resolve_project_file_icon(
    state: State<'_, AppState>,
    project_uid: String,
    icon: String,
) -> Result<ResolvedFileIcon, CommandError> {
    state
        .engine
        .resolve_project_file_icon(&project_uid, &icon)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn discover_project_icons(
    state: State<'_, AppState>,
    project_uid: String,
    subproject_folder: Option<String>,
) -> Result<Vec<DiscoveredIconCandidate>, CommandError> {
    state
        .engine
        .discover_project_icons(&project_uid, subproject_folder.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn import_project_icon(
    state: State<'_, AppState>,
    project_uid: String,
    subproject_id: Option<String>,
    source_path: String,
) -> Result<ImportProjectIconResult, CommandError> {
    state
        .engine
        .import_project_icon(&project_uid, subproject_id.as_deref(), &source_path)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn cleanup_unused_project_icons(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<(), CommandError> {
    state
        .engine
        .cleanup_unused_project_icons(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_tasks(
    state: State<'_, AppState>,
    filter: TaskFilter,
) -> Result<Vec<TaskRecord>, CommandError> {
    state.engine.list_tasks(filter).map_err(Into::into)
}

#[tauri::command]
pub async fn ready_tasks(
    state: State<'_, AppState>,
    project_uid: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<TaskRecord>, CommandError> {
    state
        .engine
        .ready_tasks(project_uid.as_deref(), limit)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_task(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .get_task(&id_or_alias, project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_task_detail(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
) -> Result<TaskDetail, CommandError> {
    state
        .engine
        .get_task_detail(&id_or_alias, project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn create_task(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: CreateTaskInput,
) -> Result<TaskRecord, CommandError> {
    let task = state.engine.create_task(input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(task)
}

#[tauri::command]
pub async fn update_task(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    input: UpdateTaskInput,
) -> Result<TaskRecord, CommandError> {
    let task = state
        .engine
        .update_task(&id_or_alias, project_uid.as_deref(), input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(task)
}

#[tauri::command]
pub async fn reorder_task(
    state: State<'_, AppState>,
    input: ReorderTaskInput,
) -> Result<Vec<TaskRecord>, CommandError> {
    state.engine.reorder_task(input).map_err(Into::into)
}

#[tauri::command]
pub async fn add_comment(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    input: AddCommentInput,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .add_comment(&id_or_alias, project_uid.as_deref(), input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn add_deferral_note(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    input: DeferralNoteInput,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .add_deferral_note(&id_or_alias, project_uid.as_deref(), input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_task(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    delete_files: Option<bool>,
) -> Result<(), CommandError> {
    state.engine.delete_task_with_files(
        &id_or_alias,
        project_uid.as_deref(),
        delete_files.unwrap_or(false),
    )?;
    crate::tray::refresh_tray_status(&app);
    Ok(())
}

#[tauri::command]
pub async fn gh_status(state: State<'_, AppState>) -> Result<GhStatus, CommandError> {
    Ok(state.engine.gh_status(&SystemGh))
}

fn git_task_error(error: impl std::fmt::Display) -> CommandError {
    CommandError {
        code: "GIT_FAILED".to_string(),
        message: error.to_string(),
    }
}

/// The projects' Git repositories, read off the UI thread without contacting any remote.
#[tauri::command]
pub async fn git_repositories(
    state: State<'_, AppState>,
) -> Result<Vec<GitRepository>, CommandError> {
    let engine = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || engine.git_repositories().map_err(Into::into))
        .await
        .map_err(git_task_error)?
}

#[tauri::command]
pub async fn git_action(
    state: State<'_, AppState>,
    project_uid: String,
    action: GitAction,
) -> Result<GitStatus, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let engine = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        engine.git_action(&project_uid, action).map_err(Into::into)
    })
    .await
    .map_err(git_task_error)?
}

#[tauri::command]
pub async fn detect_github_repo(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Option<String>, CommandError> {
    state
        .engine
        .detect_github_repo(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn github_sync(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<GithubSyncReport, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let report = state.engine.github_sync(&SystemGh, &project_uid)?;
    crate::tray::refresh_tray_status(&app);
    Ok(report)
}

#[tauri::command]
pub async fn github_publish(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
) -> Result<TaskRecord, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    state
        .engine
        .github_publish(&SystemGh, &id_or_alias, project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn github_post_comment(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    comment_id: String,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .github_post_comment(&SystemGh, &id_or_alias, project_uid.as_deref(), &comment_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_checks(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Vec<CheckSummary>, CommandError> {
    state.engine.list_checks(&project_uid).map_err(Into::into)
}

#[tauri::command]
pub async fn outstanding_checks(
    state: State<'_, AppState>,
) -> Result<Vec<OutstandingCheck>, CommandError> {
    state.engine.outstanding_checks().map_err(Into::into)
}

#[tauri::command]
pub async fn create_check(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    input: CreateCheckInput,
) -> Result<Check, CommandError> {
    let check = state.engine.create_check(&project_uid, input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(check)
}

#[tauri::command]
pub async fn update_check(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    check_id: String,
    input: UpdateCheckInput,
) -> Result<Check, CommandError> {
    let check = state.engine.update_check(&project_uid, &check_id, input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(check)
}

#[tauri::command]
pub async fn delete_check(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    check_id: String,
) -> Result<(), CommandError> {
    state.engine.delete_check(&project_uid, &check_id)?;
    crate::tray::refresh_tray_status(&app);
    Ok(())
}

#[tauri::command]
pub async fn link_check(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    check_id: String,
    task_id: String,
    linked: bool,
) -> Result<Check, CommandError> {
    let check = state
        .engine
        .link_check(&project_uid, &check_id, &task_id, linked)?;
    crate::tray::refresh_tray_status(&app);
    Ok(check)
}

#[tauri::command]
pub async fn record_check_run(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    check_id: String,
    input: RecordRunInput,
) -> Result<Check, CommandError> {
    let check = state
        .engine
        .record_check_run(&project_uid, &check_id, input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(check)
}

#[tauri::command]
pub async fn import_testing_md(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<ImportChecksResult, CommandError> {
    let result = state.engine.import_testing_md(&project_uid)?;
    crate::tray::refresh_tray_status(&app);
    Ok(result)
}

#[tauri::command]
pub async fn project_version(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Option<String>, CommandError> {
    state
        .engine
        .project_version(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn detect_version_source(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Option<DetectedVersion>, CommandError> {
    state
        .engine
        .detect_version_source(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn changelog_preview(
    state: State<'_, AppState>,
    project_uid: String,
    range: ChangelogRange,
) -> Result<ChangelogPreview, CommandError> {
    state
        .engine
        .changelog_preview(&project_uid, range)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn publish_changelog(
    state: State<'_, AppState>,
    project_uid: String,
    range: ChangelogRange,
) -> Result<ChangelogPreview, CommandError> {
    state
        .engine
        .publish_changelog(&project_uid, range)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn release_workspace(
    state: State<'_, AppState>,
    project_uid: String,
    target_version: Option<String>,
    kind: Option<ReleaseKind>,
) -> Result<ReleaseWorkspace, CommandError> {
    state
        .engine
        .release_workspace(&project_uid, target_version.as_deref(), kind)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_release_draft(
    state: State<'_, AppState>,
    project_uid: String,
    input: SaveReleaseDraftInput,
) -> Result<ReleaseRecord, CommandError> {
    state
        .engine
        .save_release_draft(&project_uid, input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn discard_release_draft(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<(), CommandError> {
    state
        .engine
        .discard_release_draft(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn publish_release(
    state: State<'_, AppState>,
    project_uid: String,
    input: PublishReleaseInput,
) -> Result<PublishReleaseResult, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    state
        .engine
        .publish_release(&project_uid, input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn update_published_release(
    state: State<'_, AppState>,
    project_uid: String,
    input: UpdatePublishedReleaseInput,
) -> Result<PublishReleaseResult, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    state
        .engine
        .update_published_release(&project_uid, input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn similar_tasks(
    state: State<'_, AppState>,
    query: SimilarTasksQuery,
) -> Result<Vec<SimilarTask>, CommandError> {
    state.engine.similar_tasks(query).map_err(Into::into)
}

#[tauri::command]
pub async fn find_duplicates(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<Vec<DuplicatePair>, CommandError> {
    state
        .engine
        .find_duplicates(&project_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn dismiss_duplicate(
    state: State<'_, AppState>,
    id_or_alias: String,
    other_id: String,
    project_uid: Option<String>,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .dismiss_duplicate(&id_or_alias, &other_id, project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn add_task_file(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    input: AddTaskFileInput,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .add_task_file(&id_or_alias, project_uid.as_deref(), input)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn remove_task_file(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    path: String,
    comment_id: Option<String>,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .remove_task_file(
            &id_or_alias,
            project_uid.as_deref(),
            &path,
            comment_id.as_deref(),
        )
        .map_err(Into::into)
}

#[tauri::command]
pub async fn relink_task_file(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    old_path: String,
    new_path: String,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .relink_task_file(&id_or_alias, project_uid.as_deref(), &old_path, &new_path)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn task_has_files_folder(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
) -> Result<bool, CommandError> {
    state
        .engine
        .task_has_files_folder(&id_or_alias, project_uid.as_deref())
        .map_err(Into::into)
}

fn opener_error(error: impl std::fmt::Display) -> CommandError {
    CommandError {
        code: "OPEN_FAILED".to_string(),
        message: error.to_string(),
    }
}

/// Opens one of a task's linked files with its default Windows app. Only linked files can be opened.
#[tauri::command]
pub async fn open_task_file(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    path: String,
) -> Result<(), CommandError> {
    let absolute =
        state
            .engine
            .task_file_absolute_path(&id_or_alias, project_uid.as_deref(), &path)?;
    tauri_plugin_opener::open_path(absolute, None::<&str>).map_err(opener_error)
}

/// Shows one of a task's linked files selected in File Explorer.
#[tauri::command]
pub async fn reveal_task_file(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    path: String,
) -> Result<(), CommandError> {
    let absolute =
        state
            .engine
            .task_file_absolute_path(&id_or_alias, project_uid.as_deref(), &path)?;
    tauri_plugin_opener::reveal_item_in_dir(absolute).map_err(opener_error)
}

/// Reads a bounded, read-only preview for one of a task's linked files.
#[tauri::command]
pub async fn read_task_file_preview(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
    path: String,
) -> Result<TaskFilePreview, CommandError> {
    let engine = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        engine
            .read_task_file_preview(&id_or_alias, project_uid.as_deref(), &path)
            .map_err(Into::into)
    })
    .await
    .map_err(|error| CommandError {
        code: "PREVIEW_FAILED".to_string(),
        message: error.to_string(),
    })?
}

fn cli_path_error(message: String) -> CommandError {
    CommandError {
        code: "CLI_PATH_FAILED".to_string(),
        message,
    }
}

/// What `koma` runs in a new terminal: the command-line tool, the app, another program or nothing.
#[tauri::command]
pub async fn cli_path_status() -> Result<CliPathStatus, CommandError> {
    crate::cli_path::status().map_err(cli_path_error)
}

/// Whether the installed command line and agents' open sessions are on the app's version.
#[tauri::command]
pub async fn cli_health() -> Result<CliHealth, CommandError> {
    tauri::async_runtime::spawn_blocking(crate::cli_path::health)
        .await
        .map_err(|error| cli_path_error(error.to_string()))?
        .map_err(cli_path_error)
}

/// Puts Koma's command-line tool first in the user PATH and returns the new status.
#[tauri::command]
pub async fn add_cli_to_path() -> Result<CliPathStatus, CommandError> {
    crate::cli_path::add_cli_to_path().map_err(cli_path_error)
}

/// Opens a project's root folder in File Explorer.
#[tauri::command]
pub async fn open_project_folder(
    state: State<'_, AppState>,
    project_uid: String,
) -> Result<(), CommandError> {
    let folder = state.engine.project_folder(&project_uid)?;
    tauri_plugin_opener::open_path(folder, None::<&str>).map_err(opener_error)
}

#[tauri::command]
pub async fn move_task(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: MoveTaskInput,
) -> Result<MoveTaskResult, CommandError> {
    let result = state.engine.move_task(input)?;
    crate::tray::refresh_tray_status(&app);
    Ok(result)
}

#[tauri::command]
pub async fn list_templates(
    state: State<'_, AppState>,
    project_uid: Option<String>,
) -> Result<Vec<Template>, CommandError> {
    state
        .engine
        .list_templates(project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn check_template_usage(
    state: State<'_, AppState>,
) -> Result<std::collections::BTreeMap<String, u32>, CommandError> {
    state.engine.check_template_usage().map_err(Into::into)
}

#[tauri::command]
pub async fn save_check_template(
    state: State<'_, AppState>,
    project_uid: Option<String>,
    template: CheckTemplate,
) -> Result<CheckTemplate, CommandError> {
    state
        .engine
        .save_check_template(project_uid.as_deref(), template)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_check_template(
    state: State<'_, AppState>,
    project_uid: Option<String>,
    template_id: String,
) -> Result<(), CommandError> {
    state
        .engine
        .delete_check_template(project_uid.as_deref(), &template_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_template_projects(
    state: State<'_, AppState>,
) -> Result<Vec<ProjectSummary>, CommandError> {
    state.engine.list_template_projects().map_err(Into::into)
}

#[tauri::command]
pub async fn create_template_project(
    state: State<'_, AppState>,
    name: String,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .create_template_project(&name)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_as_template_project(
    state: State<'_, AppState>,
    project_uid: String,
    name: String,
    task_ids: Vec<String>,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .save_as_template_project(&project_uid, &name, &task_ids)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn add_template_tasks(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    template_uid: String,
    project_uid: String,
    task_ids: Vec<String>,
) -> Result<Vec<String>, CommandError> {
    let added = state
        .engine
        .add_template_tasks(&template_uid, &project_uid, &task_ids)?;
    crate::tray::refresh_tray_status(&app);
    Ok(added)
}

#[tauri::command]
pub async fn delete_template_project(
    state: State<'_, AppState>,
    template_uid: String,
) -> Result<(), CommandError> {
    state
        .engine
        .delete_template_project(&template_uid)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn preview_synced_links(
    state: State<'_, AppState>,
    template: SyncedTemplate,
    links: Vec<SyncedTaskLink>,
) -> Result<Vec<SyncedLinkPreview>, CommandError> {
    state
        .engine
        .preview_synced_links(&template, &links)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_synced_template(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    template: SyncedTemplate,
    links: Vec<SyncedTaskLink>,
    unlink: Vec<String>,
) -> Result<SyncedTemplate, CommandError> {
    let saved = state.engine.save_synced_template(template, links, unlink)?;
    crate::tray::refresh_tray_status(&app);
    Ok(saved)
}

#[tauri::command]
pub async fn delete_synced_template(
    state: State<'_, AppState>,
    template_id: String,
) -> Result<(), CommandError> {
    state
        .engine
        .delete_synced_template(&template_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn unlink_synced_task(
    state: State<'_, AppState>,
    id_or_alias: String,
    project_uid: Option<String>,
) -> Result<TaskRecord, CommandError> {
    state
        .engine
        .unlink_synced_task(&id_or_alias, project_uid.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn upsert_global_template(
    state: State<'_, AppState>,
    template: Template,
) -> Result<Vec<Template>, CommandError> {
    state
        .engine
        .upsert_global_template(template)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_global_template(
    state: State<'_, AppState>,
    template_id: String,
) -> Result<bool, CommandError> {
    state
        .engine
        .delete_global_template(&template_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn upsert_project_template(
    state: State<'_, AppState>,
    project_uid: String,
    template: Template,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .upsert_project_template(&project_uid, template)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_project_template(
    state: State<'_, AppState>,
    project_uid: String,
    template_id: String,
) -> Result<ProjectSummary, CommandError> {
    state
        .engine
        .delete_project_template(&project_uid, &template_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn relink_project_path(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_uid: String,
    new_path: String,
) -> Result<ProjectSummary, CommandError> {
    let summary = state
        .engine
        .relink_project_path(&project_uid, &PathBuf::from(new_path))?;
    emit_full_workspace_refresh(&app, &state);
    Ok(summary)
}

#[tauri::command]
pub async fn preview_smart_relink(
    state: State<'_, AppState>,
    scan_root: Option<String>,
    only_missing: Option<bool>,
) -> Result<Vec<SmartRelinkCandidate>, CommandError> {
    let root_buf = scan_root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    state
        .engine
        .preview_smart_relink(root_buf.as_deref(), only_missing.unwrap_or(true))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn apply_smart_relink(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    items: Vec<ApplySmartRelinkItem>,
) -> Result<ApplySmartRelinkResult, CommandError> {
    let result = state.engine.apply_smart_relink(items)?;
    emit_full_workspace_refresh(&app, &state);
    Ok(result)
}

#[tauri::command]
pub async fn inspect_legacy_tasks_folders(
    state: State<'_, AppState>,
) -> Result<LegacyTasksSummary, CommandError> {
    state
        .engine
        .inspect_legacy_tasks_folders()
        .map_err(Into::into)
}

#[tauri::command]
pub async fn remove_legacy_tasks_folders(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<RemoveLegacyTasksResult, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let result = state.engine.remove_legacy_tasks_folders()?;
    emit_full_workspace_refresh(&app, &state);
    Ok(result)
}

fn emit_full_workspace_refresh(app: &tauri::AppHandle, state: &AppState) {
    state.refresh_watches();
    crate::tray::refresh_tray_status(app);
    let payload = koma_core::model::WatchEvent {
        project_uid: String::new(),
        task_ids: Vec::new(),
        projects_changed: true,
    };
    let _ = app.emit(crate::events::EVENT_PROJECTS_CHANGED, &payload);
    let _ = app.emit(crate::events::EVENT_TASKS_CHANGED, &payload);
    let _ = app.emit(crate::events::EVENT_BACKUP_STATUS_CHANGED, ());
}

#[tauri::command]
pub async fn get_backup_status(state: State<'_, AppState>) -> Result<BackupStatus, CommandError> {
    state.engine.backup_status().map_err(Into::into)
}

#[tauri::command]
pub async fn update_backup_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: UpdateBackupSettingsInput,
) -> Result<BackupStatus, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let status = state.engine.update_backup_settings(input)?;
    emit_full_workspace_refresh(&app, &state);
    Ok(status)
}

#[tauri::command]
pub async fn run_backup_now(state: State<'_, AppState>) -> Result<BackupRunReport, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    state
        .engine
        .run_backup(BackupTrigger::Manual)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn inspect_restore_points(
    state: State<'_, AppState>,
    source_folder: Option<String>,
) -> Result<RestoreInspection, CommandError> {
    state
        .engine
        .inspect_restore_points(source_folder.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn restore_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: RestoreBackupInput,
) -> Result<RestoreBackupReport, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let report = state.engine.restore_backup(input)?;
    emit_full_workspace_refresh(&app, &state);
    Ok(report)
}

#[tauri::command]
pub async fn resolve_backup_conflict(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    resolution: BackupConflictResolution,
) -> Result<BackupStatus, CommandError> {
    let _busy = BusyGuard::enter(&state.busy_ops);
    let status = state.engine.resolve_backup_conflict(resolution)?;
    emit_full_workspace_refresh(&app, &state);
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_error_preserves_stable_koma_error_code() {
        let err = CommandError::from(KomaError::ProjectNotFound("missing".to_string()));
        assert_eq!(err.code, "PROJECT_NOT_FOUND");
        assert_eq!(err.message, "missing");
    }
}
